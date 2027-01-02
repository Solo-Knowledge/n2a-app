// The app's main-process brain, free of Electron so tests can drive it with the fake provider.
// It opens the library, keeps the worker running while there is work, watches for changes made by other
// processes and answers renderer calls. Business rules stay in core/library.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  errorCode,
  initLibrary,
  InputError,
  type Library,
  type LibraryOptions,
  LibraryTooNew,
  LibraryTooOld,
  openLibrary,
  type QueueEvent,
  readConfiguredLibrary,
  resetInterruptedAssets,
  runAssetPrep,
  scanStale,
  runDownloads,
  type DownloadEvent,
  type WorkKind,
  WakeSignal,
  writeConfiguredLibrary,
  type TocCache,
} from "../core/library/index";
import type { TTSProvider } from "../core/providers/base";
import type { CustomImageConfig, CustomTextConfig, CustomTTSConfig } from "../core/providers/config";
import type { ImageGenerator } from "../core/providers/image-base";
import type { TextGenerator } from "../core/providers/text-base";
import { getImageGenerator, getProvider, getTextGenerator, imageGeneratorFromConfig, textGeneratorFromConfig, ttsFromConfig } from "../core/providers/index";
import { UiLog } from "./ui-log";
import { PROXY_USES, type ProxyMode, type ProxySettings, type ProxyUse, proxySettings, setProxySettings, setSourceLimit, setSourceUsesProxy, sourceEnabled, sourceLimit, sourceLimitIsDefault, sourceUsesProxy } from "../core/sources/config";
import { FaultRules, type GateEvent, HomeGate, RoutingGate, type SourceGate } from "../core/sources/gate";
import { checkProxies, homeIp } from "../core/proxy/check";
import type { BadLine } from "../core/proxy/parse";
import { ProxyPool, type ProxyRow } from "../core/proxy/pool";
import { ProxyStore } from "../core/proxy/store";
import type { openTunnel } from "../core/proxy/transport";
import { SourceHistory } from "../core/sources/history";
import { DEFAULT_LIMIT, type LimitField, type SourceLimit } from "../core/sources/limits";
import { openSuggestion } from "../core/sources/suggest";
import { PoliteClient } from "../core/sources/http";
import { configDir } from "../core/user-config";
import { guardedFetch } from "../core/sources/net-guard";
import { builtinSources } from "../core/sources/index";
import { withUses } from "../core/sources/uses";
import type { Source } from "../core/sources/types";
import type { StopKind } from "../core/library/source-stop";
import type { AppEvent, AppState, BlockView, DownloadStatus, Envelope, ProxyStateView, SourceLimitView } from "../shared/ipc";
import { suggestionText } from "../shared/source-text";
import { makeApi } from "./api";
import type { LoginItem } from "./general";
import { errorFields, eventLogEntry, gateLogEntry, type LogFields, type LogLevel, type OpLog } from "./oplog";
import { Updates } from "./updater";
import { VERSION } from "./version";

export type WorkerHandle = { stop(): void; exited: Promise<void> };
export type Dialogs = {
  pickFolder(): Promise<string | null>;
  pickTextFiles(): Promise<string[] | null>;
  pickImage(): Promise<string | null>;
  /** Source videos / background sounds to add to the asset store (null = cancelled). The renderer never passes a path. */
  pickVideoFiles(): Promise<string[] | null>;
  pickSoundFiles(): Promise<string[] | null>;
  /** The settings file to import (null = cancelled). The renderer never passes a path. */
  pickSettingsFile(): Promise<string | null>;
  /** Where to save the exported settings, offering `defaultName` (null = cancelled). */
  saveSettingsFile(defaultName: string): Promise<string | null>;
  /** Opens a folder in the system file manager: "" when it worked, else the system's error message (like `shell.openPath`). */
  openFolder(path: string): Promise<string>;
  /** Opens a web page in the system browser. */
  openUrl(url: string): Promise<void>;
  /** A .txt list of proxies to add (null = cancelled). The renderer never passes a path. */
  pickProxyFile(): Promise<string | null>;
};
export type ControllerDeps = {
  env?: Record<string, string | undefined>;
  libraryOptions: () => LibraryOptions;
  launchWorker: (libraryPath: string, onEvent: (e: QueueEvent) => void, onFail: (message: string, stack?: string) => void) => WorkerHandle;
  emit: (e: AppEvent) => void;
  dialogs: Dialogs;
  /**
   * Builds providers for the Settings screen (test connection, voice list, sample, test image). `draft` = the form as
   * typed (key already merged), not saved yet. Default: from `draft`, else from config.json; both honor N2A_PROVIDER.
   * Tests pass fakes.
   */
  providers?: {
    tts(id: string, draft?: CustomTTSConfig): TTSProvider;
    image(id: string, draft?: CustomImageConfig): ImageGenerator;
    text?(id: string, draft?: CustomTextConfig): TextGenerator;
  };
  /** Poll period for changes made by other processes (spec 3.2: 3–5 s). */
  pollMs?: number;
  /** The story sources (tests pass fakes). Default: `builtinSources(env)`. */
  sources?: () => Source[];
  /**
   * Builds the polite HTTP client of the sources with its gate and call history; `onEvent` gets the gate's events.
   * Default: `n2a/<version>` over a HomeGate, history in `source-history.json`. Tests pass one with a fake `fetch`.
   */
  net?: (onEvent: (e: GateEvent) => void) => SourceNet;
  /** What the default net (above) reaches the outside with: tests pass fakes. Default: the guarded fetch, real tunnels and checks. */
  netIo?: NetIo;
  /** A source has just stopped (once per stop, however many stories it has): `index.ts` turns it into a system notice. */
  sourceStopped?: (s: StopNotice) => void;
  /** The local operation log (oplog.ts). Without it nothing is recorded. */
  log?: OpLog;
  /** The Windows startup entry. Without it the app reports that it cannot start with the system (tests, dev, other systems). */
  loginItem?: LoginItem;
  /** The self-update state machine. Without it the app reports "unsupported" (tests, dev). */
  updates?: Updates;
};

/** What the sources go through: the client, the gate that picks the IP of each call, the call history and the proxy list. */
export type SourceNet = { http: PoliteClient; gate: SourceGate; history: SourceHistory; proxy?: ProxyNet };
/** The home fetch of the sources, and how proxies are reached and checked. */
export type NetIo = { fetch?: typeof fetch; openTunnel?: typeof openTunnel; checkProxies?: typeof checkProxies; homeIp?: typeof homeIp };
/** The proxy pool with `proxies.txt`: `bad` = the refused lines of the last read; `reload` reads the file again. */
export type ProxyNet = { pool: ProxyPool; store: ProxyStore; bad: BadLine[]; reload(): void; close(): Promise<void> };
/** `suggestion`: the open suggestion as text, "" when there is none. */
export type StopNotice = { source: string; name: string; kind: StopKind; message: string; suggestion: string };

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** A lock heartbeat older than this means the owner is gone (the worker beats every 10 s). */
const LOCK_STALE_MS = 30_000;
/** This many failed worker runs in a row pause the queue (reason "loi-worker"): no endless relaunch every poll. */
export const WORKER_FAIL_LIMIT = 3;

type Progress = Omit<DownloadStatus, "slug" | "name" | "counts">;

export class Controller {
  state: AppState = { kind: "none" };
  library: Library | null = null;
  private assetPrep: { lib: Library; ctl: AbortController; again: boolean; done: Promise<void> } | null = null;
  private textScan: { lib: Library; ctl: AbortController; again: boolean; done: Promise<void> } | null = null;
  private sweeping: { lib: Library; ctl: AbortController; done: Promise<void> } | null = null;
  private worker: WorkerHandle | null = null;
  private timer: NodeJS.Timeout | null = null;
  private dataVersion = -1;
  private busy = false;
  private workerFailures = 0;
  /** Set by the worker's `limit-wait` event while a chunk waits for the provider's rate limit. */
  limitWait: { provider: string; until: number } | null = null;
  /** True while a library is being closed or replaced: nothing may start downloads on it. */
  private closing = false;
  private downloading: { lib: Library; ctl: AbortController; done: Promise<void> } | null = null;
  /** A wake came while a run was going: run again once it ends (it may have missed the new work). */
  private wakeAgain = false;
  /** Fired by `wakeDownloads` while a run is going: the run reads its work list again and takes up what it had left. */
  private readonly downloadWake = new WakeSignal();
  /** Toc pages of the manual checks stopped part way, per library, kept across the download runs (in memory only). */
  private tocCaches = new WeakMap<Library, TocCache>();
  /** Per story, the pieces of work under way; the last one is the one that moved last. */
  private progress = new Map<string, Map<WorkKind, Progress>>();
  /** Calls that read or save for the renderer (Discover): aborted, then awaited, before the library closes. */
  private io = new AbortController();
  private ioPending = new Set<Promise<unknown>>();
  /** Made on first use by `deps.net` (or the default), again if a test swaps the factory. */
  private sourceNet: { make: NonNullable<ControllerDeps["net"]>; net: SourceNet } | null = null;
  /** The stopped sources of the open library, as last seen: one that is gone after a button press resumes early. */
  private stops: { lib: Library; set: Set<string> } | null = null;
  /** The last proxy switch read for each source, and the last proxy mode (used while config.json cannot be read). */
  private readonly proxyKnown = new Map<string, boolean>();
  // Until config.json was read once, everything counts as proxied: never from home by mistake.
  private proxyMode: ProxySettings = { mode: "perRequest", fixed: null, use: { discover: true, toc: true, chapters: true } };
  readonly env: Record<string, string | undefined>;
  readonly updates: Updates;
  readonly api = makeApi(this);
  readonly uiLog = new UiLog((level, event, fields) => this.log(level, event, fields));

  constructor(readonly deps: ControllerDeps) {
    this.env = deps.env ?? process.env;
    this.updates =
      deps.updates ??
      new Updates({ current: VERSION, backend: null, canInstall: false, emit: () => {}, beforeInstall: async () => {}, relaunch: () => {}, openUrl: (u) => deps.dialogs.openUrl(u) });
  }

  // ---- operation log ----
  private log(level: LogLevel, event: string, fields?: LogFields): void {
    this.deps.log?.write(level, event, fields);
  }

  /** A background failure that no screen shows. */
  private warn(what: string, e?: unknown): void {
    console.warn(e === undefined ? what : `${what}: ${(e as Error)?.message ?? e}`);
    this.log("warn", "background", { what, ...(e === undefined ? {} : errorFields(e)) });
  }

  private emit(e: AppEvent): void {
    if (e.type === "state") {
      const { kind, ...rest } = this.state;
      this.log(kind === "ready" || kind === "none" ? "info" : "error", "library", { state: kind, ...rest });
    } else {
      const entry = eventLogEntry(e);
      if (entry) this.log(...entry);
    }
    this.deps.emit(e);
    // New text, new rules or a changed story: chapters may need a scan. A scan that finds nothing emits nothing.
    if ((e.type === "changed" || e.type === "downloads") && this.library) this.scheduleTextScan(this.library);
  }

  // ---- lifecycle ----
  async start(): Promise<void> {
    const path = this.env.N2A_LIBRARY || readConfiguredLibrary(this.env);
    if (path) await this.tryOpen(resolve(path));
    this.timer = setInterval(() => void this.tick(), this.deps.pollMs ?? 4000);
    this.timer.unref?.();
    void this.tick();
  }

  async shutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.closing = true;
    this.uiLog.flush();
    await this.stopWorker();
    await this.stopSweep();
    await this.stopTextScan();
    await this.stopAssetPrep();
    await this.stopDownloads();
    // No call may still run through a tunnel when the library goes.
    await this.sourceNet?.net.proxy?.close();
    this.library?.close();
    this.library = null;
    await this.sourceNet?.net.history.flush();
  }

  ttsProvider(id: string, draft?: CustomTTSConfig): TTSProvider {
    if (this.deps.providers) return this.deps.providers.tts(id, draft);
    return draft ? ttsFromConfig(draft, this.env) : getProvider(id, this.env);
  }

  imageGenerator(id: string, draft?: CustomImageConfig): ImageGenerator {
    if (this.deps.providers) return this.deps.providers.image(id, draft);
    return draft ? imageGeneratorFromConfig(draft, this.env) : getImageGenerator(id, this.env);
  }

  textGenerator(id: string, draft?: CustomTextConfig): TextGenerator {
    if (this.deps.providers?.text) return this.deps.providers.text(id, draft);
    return draft ? textGeneratorFromConfig(draft, this.env) : getTextGenerator(id, this.env);
  }

  requireLibrary(): Library {
    if (!this.library) throw new InputError("Chưa mở thư viện nào.");
    return this.library;
  }

  /** Opens the folder as the current library, or records why it cannot be opened. Never throws. */
  async tryOpen(path: string): Promise<void> {
    this.closing = true;
    try {
      await this.stopWorker();
      await this.stopSweep();
      await this.stopTextScan();
      await this.stopAssetPrep();
      await this.stopDownloads();
      this.library?.close();
      this.library = null;
    } finally {
      this.closing = false;
    }
    this.dataVersion = -1;
    this.workerFailures = 0;
    try {
      if (!existsSync(join(path, "library.db"))) this.state = { kind: "missing", path };
      else {
        this.library = openLibrary(path, { ...this.deps.libraryOptions(), processName: "app", resetAssets: true });
        await this.library.retryPending();
        await this.library.cleanCoverTmp();
        this.state = { kind: "ready", path };
        this.refreshStops(this.library, false);
        this.scheduleSweep(this.library);
        this.scheduleAssetPrep(this.library);
        this.scheduleTextScan(this.library);
      }
    } catch (e) {
      // A half-opened library (retryPending failed after open) must not keep working under a "failed" screen.
      try {
        this.library?.close();
      } catch {
        // already closed
      }
      this.library = null;
      this.state =
        e instanceof LibraryTooNew
          ? { kind: "too-new", path }
          : e instanceof LibraryTooOld
            ? { kind: "too-old", path }
            : { kind: "failed", path, message: (e as Error)?.message ?? String(e) };
    }
    this.emit({ type: "state" });
    this.dailyChecks();
    this.wakeDownloads();
    void this.tick();
  }

  /** Opens (or creates) the library in `path` and makes it the current one for the app. */
  async chooseLibrary(path: string): Promise<AppState> {
    const root = resolve(path);
    const options = { ...this.deps.libraryOptions(), processName: "app" as const };
    // Open the new one first, and save the choice before switching: a failure (too new, not writable, a config file
    // that cannot be parsed) must leave the old one working.
    const { library } = await initLibrary(root, options);
    try {
      await writeConfiguredLibrary(root, this.env);
    } catch (e) {
      library.close();
      throw e;
    }
    this.closing = true;
    try {
      await this.stopWorker();
      await this.stopSweep();
      await this.stopTextScan();
      await this.stopAssetPrep();
      await this.stopDownloads();
      this.library?.close();
      this.library = library;
      // The old prep is stopped and awaited: a row it left `dang-xu-ly` goes back to `cho`.
      resetInterruptedAssets(library);
    } finally {
      this.closing = false;
    }
    // Same moment as the library: a tick during the awaits below must open the worker on this path, never the old one.
    this.state = { kind: "ready", path: root };
    this.dataVersion = -1;
    this.workerFailures = 0;
    await library.retryPending();
    await library.cleanCoverTmp();
    this.refreshStops(library, false);
    this.scheduleSweep(library);
    this.scheduleAssetPrep(library);
    this.scheduleTextScan(library);
    this.emit({ type: "state" });
    this.dailyChecks();
    this.wakeDownloads();
    void this.tick();
    return this.state;
  }

  async retryOpen(): Promise<AppState> {
    if (this.state.kind === "missing" || this.state.kind === "too-new" || this.state.kind === "too-old" || this.state.kind === "failed") await this.tryOpen(this.state.path);
    return this.state;
  }

  // ---- sources and downloads (phase 6a) ----
  sources(): Source[] {
    return (this.deps.sources ? this.deps.sources() : builtinSources(this.env)).map(withUses);
  }

  http(): PoliteClient {
    return this.net().http;
  }

  net(): SourceNet {
    const make = this.deps.net ?? this.defaultNet;
    if (this.sourceNet?.make !== make) {
      void this.sourceNet?.net.proxy?.close();
      this.sourceNet = { make, net: make((e) => this.gateEvent(e)) };
    }
    return this.sourceNet.net;
  }

  /** The user's limit of a source; a config.json that cannot be read must not fail every call: the default applies until it is fixed. */
  limitOf(id: string): SourceLimit {
    try {
      return sourceLimit(id, this.env);
    } catch {
      return DEFAULT_LIMIT;
    }
  }

  /** Whether these calls of a source go through the proxies: its own switch, then the switch of the use (Settings > Proxy). */
  private usesProxy(id: string, use: ProxyUse): boolean {
    return this.proxyOn(id) && this.proxySettings().use[use];
  }

  /** "Dùng proxy" of a source; a config.json that cannot be read keeps the last answer (on if none). */
  private proxyOn(id: string): boolean {
    try {
      const on = sourceUsesProxy(id, this.env);
      this.proxyKnown.set(id, on);
      return on;
    } catch {
      // Never fall back to home for a source that may have its proxies on.
      return this.proxyKnown.get(id) ?? true;
    }
  }

  /** The proxy mode, the fixed line and the uses; a config.json that cannot be read keeps the last one read. */
  proxySettings(): ProxySettings {
    try {
      this.proxyMode = proxySettings(this.env);
    } catch {
      // keep the last one
    }
    return this.proxyMode;
  }

  private readonly defaultNet = (onEvent: (e: GateEvent) => void): SourceNet => {
    // Every call of a source asks the gate first: the source's limit (config.json, read at each call) and its faults.
    // One history and one set of fault rules for both ways out, so an IP is counted the same whichever gate it is on.
    const io = this.deps.netIo ?? {};
    const history = SourceHistory.load(join(configDir(this.env), "source-history.json"));
    const limitOf = (id: string) => this.limitOf(id);
    const nameOf = (id: string) => this.sourceName(id);
    const rules = new FaultRules({ history, limitOf, now: Date.now, onEvent });
    const home = new HomeGate({ history, rules, limitOf, nameOf, fetch: io.fetch ?? guardedFetch(this.env) });
    // The page that tells a proxy's exit IP: a test server only in an e2e run.
    const checkUrl = this.env.N2A_E2E === "1" && this.env.N2A_PROXY_CHECK_URL ? { url: this.env.N2A_PROXY_CHECK_URL } : {};
    const check = io.checkProxies ?? checkProxies;
    const homeFn = io.homeIp ?? homeIp;
    const pool = new ProxyPool({
      history,
      rules,
      limitOf,
      nameOf,
      settings: () => this.proxySettings(),
      onEvent,
      openTunnel: io.openTunnel,
      // One log line per check run, automatic or asked for: counts only, never a line.
      checkProxies: async (lines, o) => {
        let ok = 0;
        const r = await check(lines, { ...o, ...checkUrl, onResult: (id, res) => (res.ok && ok++, o.onResult(id, res)) });
        this.log("info", "proxy.check", { total: lines.length, ok, offline: r.offline });
        return r;
      },
      homeIp: (o) => homeFn({ fetch: guardedFetch(this.env), ...o, ...checkUrl }),
    });
    const gate: SourceGate = new RoutingGate({ home, pool, usesProxy: (id, use) => this.usesProxy(id, use) });
    const proxy = this.proxyNet(pool, new ProxyStore(configDir(this.env)));
    return { http: new PoliteClient({ userAgent: `n2a/${VERSION}`, gate, nameOf }), gate, history, proxy };
  };

  /** `proxies.txt` into the pool, now and whenever the file changes; a line that is new (or has a new password) is checked. */
  private proxyNet(pool: ProxyPool, store: ProxyStore): ProxyNet {
    // The password of each line as last read, to see which lines changed: never leaves this closure.
    let seen: Map<string, string> | null = null;
    const net: ProxyNet = {
      pool,
      store,
      bad: [],
      reload: () => {
        let read: ReturnType<ProxyStore["read"]>;
        try {
          read = store.read();
        } catch (e) {
          this.warn("Không đọc được proxies.txt", e);
          return;
        }
        // At start nothing is checked: the first source that needs a proxy starts the check (the pool does).
        const fresh = seen === null ? [] : read.lines.filter((l) => seen!.get(l.id) !== l.pass).map((l) => l.id);
        seen = new Map(read.lines.map((l) => [l.id, l.pass]));
        net.bad = read.bad;
        pool.setLines(read.lines);
        if (fresh.length > 0) void pool.check(fresh).catch((e) => this.warn("Không kiểm được proxy", e));
      },
      close: async () => {
        stopWatch();
        await pool.close();
      },
    };
    net.reload();
    const stopWatch = store.watch(() => net.reload());
    return net;
  }

  sourceName(id: string): string {
    return this.sources().find((s) => s.id === id)?.name ?? id;
  }

  /** Faults and block records of the sources: logged, and told to the renderer. */
  private gateEvent(e: GateEvent): void {
    const entry = gateLogEntry(e);
    if (entry) this.log(...entry);
    if (e.type === "switched") this.emit({ type: "source-ip", source: e.source, name: this.sourceName(e.source), from: e.from, to: e.to, kind: e.kind });
    else if (e.type === "changed") this.emit({ type: "sources-changed" });
  }

  // ---- limits and suggestions (spec 2026-12-31-proxy-nguon-truyen); only these commands write a limit ----
  /** The last block of a source, with its suggestion while it is open. */
  blockView(source: string): BlockView | null {
    const b = this.net().history.blockOf(source);
    if (!b) return null;
    return { ip: b.ip, status: b.status, at: b.at, m: b.m, h: b.h, suggestion: openSuggestion(b, this.limitOf(source)) };
  }

  /** How many exit IPs a source may use now: this machine's, or the proxies that passed their check and are not out for it. */
  ipCount(source: string): number {
    const p = this.net().proxy;
    if (!p || !PROXY_USES.some((u) => this.usesProxy(source, u))) return 1;
    const { mode, fixed } = this.proxySettings();
    const ips = new Set<string>();
    for (const r of p.pool.rows()) {
      if (mode === "fixed" && r.id !== fixed) continue;
      if (rowState(r) !== "ready" || r.faults.some((f) => f.source === source)) continue;
      ips.add(r.session || typeof r.check !== "object" || !r.check.ok ? r.id : r.check.ip);
    }
    return ips.size;
  }

  // ---- proxies (spec 2026-12-31-proxy-nguon-truyen, "Quản lý pool"); no password ever leaves through these ----
  private requireProxy(): ProxyNet {
    const p = this.net().proxy;
    if (!p) throw new InputError("Không dùng được proxy ở đây.");
    return p;
  }

  proxyState(): ProxyStateView {
    const p = this.requireProxy();
    const { mode, fixed, use } = this.proxySettings();
    const rows = p.pool.rows();
    const counts = { ready: 0, blocked: 0, dead: 0 };
    for (const r of rows) {
      const k = rowState(r);
      if (k !== "other") counts[k]++;
    }
    return { mode, fixed, use, rows, bad: p.bad.map((b) => ({ ...b })), counts };
  }

  /** A proxy setting changed: a waiting request asks again at once; the screens reload. A stopped source stays stopped. */
  private proxyChanged(): void {
    this.net().gate.touch();
    this.emit({ type: "sources-changed" });
  }

  async setSourceProxy(source: string, on: boolean): Promise<void> {
    await setSourceUsesProxy(source, on, this.env);
    this.proxyKnown.set(source, on);
    this.proxyChanged();
  }

  async setProxyMode(mode: ProxyMode): Promise<void> {
    await setProxySettings({ mode }, this.env);
    this.proxySettings();
    this.proxyChanged();
  }

  async setProxyUse(use: ProxyUse, on: boolean): Promise<void> {
    await setProxySettings({ use: { [use]: on } }, this.env);
    this.proxySettings();
    this.proxyChanged();
  }

  async setFixedProxy(id: string): Promise<void> {
    this.proxyRow(id);
    await setProxySettings({ fixed: id }, this.env);
    this.proxySettings();
    this.proxyChanged();
  }

  private proxyRow(id: string): ProxyRow {
    const r = this.requireProxy().pool.rows().find((x) => x.id === id);
    if (!r) throw new InputError("Không có proxy này trong danh sách.");
    return r;
  }

  assignSource(source: string, id: string): void {
    this.requireProxy().pool.assign(source, id);
    this.proxyChanged();
  }

  moveSource(source: string): void {
    this.requireProxy().pool.moveOn(source);
    this.proxyChanged();
  }

  async addProxies(text: string): Promise<{ added: number; duplicate: number; bad: BadLine[] }> {
    const p = this.requireProxy();
    const r = await p.store.add(text);
    p.reload();
    return r;
  }

  async removeProxies(ids: string[]): Promise<void> {
    const p = this.requireProxy();
    for (const id of ids) this.proxyRow(id);
    await p.store.remove(ids);
    p.reload();
  }

  /** "Xoá proxy hỏng": the lines whose check failed or that are out for every site. */
  async removeDeadProxies(): Promise<number> {
    const p = this.requireProxy();
    const dead = p.pool.rows().filter((r) => rowState(r) === "dead").map((r) => r.id);
    if (dead.length > 0) {
      await p.store.remove(dead);
      p.reload();
    }
    return dead.length;
  }

  /** "Kiểm tra" of some lines, or of all. `offline`: this machine's network was down, nothing was marked. */
  async checkProxies(ids?: string[]): Promise<{ offline: boolean }> {
    const p = this.requireProxy();
    if (ids) for (const id of ids) this.proxyRow(id);
    return p.pool.check(ids);
  }

  sourceLimits(): SourceLimitView[] {
    const { use } = this.proxySettings();
    const stopped = new Set(this.library?.sourceStops().map((s) => s.source) ?? []);
    return this.sources().map((s) => ({
      source: s.id,
      name: s.name,
      limit: sourceLimit(s.id, this.env),
      isDefault: sourceLimitIsDefault(s.id, this.env),
      proxy: sourceUsesProxy(s.id, this.env),
      proxyUse: use,
      ipCount: this.ipCount(s.id),
      stopped: stopped.has(s.id),
      block: this.blockView(s.id),
    }));
  }

  /** A limit was saved: a request waiting for the old one asks again at once, and the screens reload. */
  limitsChanged(): void {
    this.net().gate.touch();
    this.emit({ type: "sources-changed" });
  }

  async saveSourceLimit(source: string, patch: Partial<SourceLimit> | null): Promise<void> {
    await setSourceLimit(source, patch, this.env);
    this.limitsChanged();
  }

  /**
   * "Áp dụng": saves only the field the user saw, and only if the suggestion is still that one (it may have changed
   * since the screen drew it). `resume`: "Áp dụng và tiếp tục".
   */
  async applySuggestion(source: string, seen: { field: LimitField; value: number }, resume: boolean): Promise<void> {
    const open = openSuggestion(this.net().history.blockOf(source), this.limitOf(source));
    if (!open || open.kind !== "set" || open.field !== seen.field || open.value !== seen.value) throw new InputError("Đề xuất vừa đổi, hãy xem lại.");
    await this.saveSourceLimit(source, { [seen.field]: seen.value });
    if (resume) this.resumeSource(source);
  }

  dismissSuggestion(source: string): void {
    this.net().history.dismissBlock(source);
    this.emit({ type: "sources-changed" });
  }

  /** "Tiếp tục" of a stopped source: clears its stop; `wakeDownloads` then lets its IP go early. */
  resumeSource(source: string): void {
    this.library?.clearSourceStop(source);
    this.wakeDownloads();
  }

  /**
   * Takes in the stops of `lib`. With `resume`, a source whose stop is gone since the last look (a button cleared it)
   * gets `resumeEarly`, so the IP fault behind the stop does not stop it again at once. Opening a library and the daily
   * checks only take the new set in.
   */
  private refreshStops(lib: Library, resume: boolean): void {
    let now: Set<string>;
    try {
      now = new Set(lib.sourceStops().map((s) => s.source));
    } catch {
      return; // the library is closing
    }
    const before = this.stops?.lib === lib ? this.stops.set : null;
    this.stops = { lib, set: now };
    if (!resume || !before) return;
    for (const s of before) if (!now.has(s)) this.net().gate.resumeEarly(s);
  }

  /** A stop the run just wrote: true when the source was not stopped yet (one notice per stop, not per story). */
  private markStopped(lib: Library, source: string): boolean {
    if (this.stops?.lib !== lib) {
      this.refreshStops(lib, false);
      this.stops?.set.delete(source); // the row is written already: it was not stopped before this run
    }
    const set = this.stops?.set ?? new Set<string>();
    const fresh = !set.has(source);
    set.add(source);
    return fresh;
  }

  private tellStop(e: { source: string; kind: StopKind; message: string }): void {
    if (!this.deps.sourceStopped) return;
    const b = this.blockView(e.source);
    const suggestion = b && (e.kind === "limited" || e.kind === "refused") ? suggestionText(b, this.limitOf(e.source), this.ipCount(e.source), hhmm) : "";
    this.deps.sourceStopped({ source: e.source, name: this.sourceName(e.source), kind: e.kind, message: e.message, suggestion });
  }

  /** Signal for one Discover call: aborted when the library is about to close or the app quits. */
  get ioSignal(): AbortSignal {
    return this.io.signal;
  }

  /** Runs `fn` as a tracked Discover call (see `ioPending`). */
  async tracked<T>(fn: () => Promise<T>): Promise<T> {
    if (this.closing) throw new InputError("Đang đổi thư viện, hãy thử lại sau giây lát.");
    const p = fn();
    this.ioPending.add(p);
    try {
      return await p;
    } finally {
      this.ioPending.delete(p);
    }
  }

  /** Whether this story is being worked on (toc, text, check or sync) right now. */
  isDownloading(slug: string): boolean {
    return this.progress.has(slug);
  }

  get downloadsRunning(): boolean {
    return this.downloading !== null;
  }

  downloadsStatus(): DownloadStatus[] {
    const lib = this.library;
    if (!lib) return [];
    const out: DownloadStatus[] = [];
    for (const [slug, pieces] of this.progress) {
      const p = [...pieces.values()].at(-1);
      if (!p) continue;
      try {
        const s = lib.fetchSummary(slug);
        out.push({ slug, name: s.name, phase: p.phase, page: p.page, pages: p.pages, done: p.done, total: p.total, ...(p.wait ? { wait: p.wait } : {}), counts: s.counts });
      } catch {
        // the story was deleted meanwhile
      }
    }
    return out;
  }

  /** Starts `runDownloads` when the library is open and it is not running yet. Never throws. */
  wakeDownloads(): void {
    const lib = this.library;
    if (!lib || this.closing || this.state.kind !== "ready") return;
    this.refreshStops(lib, true);
    if (this.downloading) {
      // The run may have read its work list already: start another one when it ends, so this wake is not lost.
      if (this.downloading.lib === lib) {
        this.wakeAgain = true;
        this.downloadWake.fire();
      }
      return;
    }
    this.wakeAgain = false;
    const ac = new AbortController();
    let sawWork = false;
    const onEvent = (e: DownloadEvent, work?: WorkKind) => {
      if (this.library !== lib || ac.signal.aborted) return;
      if (e.type === "idle") {
        this.progress.clear();
        if (!sawWork) return;
      } else sawWork = true;
      if (e.type === "source-stop") {
        this.dropSourceProgress(lib, e.source);
        if (this.markStopped(lib, e.source)) this.tellStop(e);
      } else if (e.type === "story-error") this.progress.delete(e.slug);
      else if (e.type !== "idle" && work) this.trackProgress(e, work);
      this.emit({ type: "downloads", event: e });
      if (e.type === "chapter-done" || e.type === "story-done" || e.type === "story-error" || e.type === "check-done" || e.type === "check-error" || e.type === "sync-done" || e.type === "source-stop") this.emit({ type: "changed" });
    };
    const onWorkEnd = (slug: string, work: WorkKind) => {
      if (this.library === lib && !ac.signal.aborted) this.endProgress(slug, work);
    };
    let tocCache = this.tocCaches.get(lib);
    if (!tocCache) this.tocCaches.set(lib, (tocCache = new Map()));
    const done = (async () => {
      try {
        await runDownloads(lib, { sources: this.sources(), http: this.http(), enabled: (id) => sourceEnabled(id, this.env), signal: ac.signal, onEvent, onWorkEnd, tocCache, wake: this.downloadWake });
      } catch (e) {
        if (!ac.signal.aborted) this.warn("Tải chương dừng", e);
      }
    })();
    const rec = { lib, ctl: ac, done };
    this.downloading = rec;
    void done.finally(() => {
      if (this.downloading !== rec) return;
      this.downloading = null;
      if (this.wakeAgain && !ac.signal.aborted) this.wakeDownloads();
    });
  }

  /** Aborts the downloads (and, unless `io: false`, the Discover calls in flight) and waits until they have really stopped. */
  async stopDownloads(o: { io?: boolean } = {}): Promise<void> {
    const d = this.downloading;
    const pending = o.io === false ? [] : [...this.ioPending];
    if (o.io !== false) {
      this.io.abort();
      this.io = new AbortController();
    }
    if (d) d.ctl.abort();
    await Promise.allSettled([...(d ? [d.done] : []), ...pending]);
    if (d && this.downloading === d) this.downloading = null;
    this.progress.clear();
  }

  /** One event of a piece of work: only that piece moves, so a chosen chapter that ends leaves the long download shown. */
  private trackProgress(e: Exclude<DownloadEvent, { type: "idle" }>, work: WorkKind): void {
    const old = this.progress.get(e.slug)?.get(work);
    const set = (p: Progress) => {
      const pieces = this.progress.get(e.slug) ?? new Map<WorkKind, Progress>();
      pieces.delete(work); // set again below: the piece that moved last comes last
      pieces.set(work, p);
      this.progress.set(e.slug, pieces);
    };
    if (e.type === "story-start") set({ phase: e.phase });
    else if (e.type === "toc-page") set({ phase: "toc", page: e.page, pages: e.pages });
    else if (e.type === "check-start") set({ phase: "check" });
    else if (e.type === "check-page") set({ phase: "check", page: e.page, pages: e.pages });
    else if (e.type === "sync-chapter") set({ phase: "sync", done: e.done, total: e.total });
    else if (e.type === "story-done" || e.type === "check-done" || e.type === "check-error" || e.type === "sync-done") this.endProgress(e.slug, work);
    else if (old) {
      // A wait is shown until the next event of that piece: the request went on (or ended).
      const { wait: _, ...rest } = old;
      set(e.type === "wait" ? { ...rest, wait: e.wait } : rest);
    }
  }

  private endProgress(slug: string, work: WorkKind): void {
    const pieces = this.progress.get(slug);
    if (pieces?.delete(work) && pieces.size === 0) this.progress.delete(slug);
  }

  /** A stopped source runs nothing more: none of its stories is in progress (a story of it left part way included). */
  private dropSourceProgress(lib: Library, source: string): void {
    for (const slug of [...this.progress.keys()]) {
      try {
        if (lib.storyRow(slug).source === source) this.progress.delete(slug);
      } catch {
        this.progress.delete(slug); // the story was deleted meanwhile
      }
    }
  }

  /** "Dừng" on a story: cuts its running request at once, forgets the toc pages of its check; the other stories go on. */
  async pauseStory(slug: string): Promise<void> {
    const lib = this.requireLibrary();
    lib.pauseStory(slug);
    this.tocCaches.get(lib)?.delete(lib.storyRow(slug).id as number);
    await this.stopDownloads({ io: false });
    this.wakeDownloads();
  }

  /**
   * The first time the app is opened (or its window shown) on a new local day: queues the tail checks and clears the
   * stops a new day cures (`Library.queueDailyChecks`). Never called by the poll. Never throws.
   */
  dailyChecks(): void {
    const lib = this.library;
    if (!lib || this.closing || this.state.kind !== "ready") return;
    try {
      const stops = lib.sourceStops().length;
      const queued = lib.queueDailyChecks(new Date(), (id) => sourceEnabled(id, this.env));
      this.refreshStops(lib, false); // a stop a new day cured is not a button press
      if (queued > 0) this.log("info", "downloads.daily-checks", { queued });
      if (queued > 0 || lib.sourceStops().length !== stops) this.emit({ type: "changed" });
    } catch (e) {
      this.warn("Không xếp được lượt tự kiểm mỗi ngày", e);
    }
    this.wakeDownloads();
  }

  // ---- worker ----
  get workerRunning(): boolean {
    return this.worker !== null;
  }

  /** Removes expired temp files (spec 2026-12-04-file-tam-giu-lai). A failure is only a warning: it never blocks opening or the queue. */
  private async sweepSafely(lib: Library, signal?: AbortSignal): Promise<void> {
    try {
      const r = await lib.sweepWork({ signal });
      if (r.removed > 0) this.emit({ type: "changed" });
    } catch (e) {
      this.warn("Không dọn được file tạm quá hạn", e);
    }
  }

  /** Sweeps in the background (never blocks the window); closing or replacing the library aborts it first. */
  private scheduleSweep(lib: Library): void {
    if (this.sweeping?.lib === lib) return;
    const ac = new AbortController();
    const done = new Promise<void>((r) => setImmediate(r)).then(() => (ac.signal.aborted ? undefined : this.sweepSafely(lib, ac.signal)));
    const rec = { lib, ctl: ac, done };
    this.sweeping = rec;
    void done.finally(() => {
      if (this.sweeping === rec) this.sweeping = null;
    });
  }

  /** Aborts the background sweep and waits until it has really stopped (before the library is closed). */
  async stopSweep(): Promise<void> {
    const s = this.sweeping;
    if (!s) return;
    s.ctl.abort();
    await s.done.catch(() => {});
  }

  /**
   * Normalizes pending assets in the background. Runs are serialized: a call while one is running only asks for
   * another pass after it. Closing or replacing the library aborts the run and waits for it (`stopAssetPrep`).
   */
  scheduleAssetPrep(lib: Library): void {
    if (this.closing || this.library !== lib) return;
    const cur = this.assetPrep;
    if (cur?.lib === lib) {
      cur.again = true;
      return;
    }
    const ac = new AbortController();
    const rec: { lib: Library; ctl: AbortController; again: boolean; done: Promise<void> } = { lib, ctl: ac, again: false, done: Promise.resolve() };
    rec.done = (async () => {
      try {
        await new Promise<void>((r) => setImmediate(r));
        do {
          rec.again = false;
          if (ac.signal.aborted) return;
          try {
            const tools = this.deps.libraryOptions().tools;
            if (!tools) {
              this.warn("Không chuẩn hoá được tài nguyên: chưa cấu hình ffmpeg.");
              return;
            }
            await runAssetPrep(lib, { tools: await tools(), signal: ac.signal, onEvent: (event) => this.emit({ type: "assets", event }) });
          } catch (e) {
            this.warn("Không chuẩn hoá được tài nguyên", e);
          }
        } while (rec.again && !ac.signal.aborted);
      } finally {
        // Same synchronous step as the last `again` check: a schedule call can never see a finished run.
        if (this.assetPrep === rec) this.assetPrep = null;
      }
    })();
    this.assetPrep = rec;
  }

  /** Aborts the asset preparation and waits until it has really stopped (before the library is closed). */
  async stopAssetPrep(): Promise<void> {
    const a = this.assetPrep;
    if (!a) return;
    a.ctl.abort();
    await a.done.catch(() => {});
  }

  /**
   * Scans the chapters whose rules, text or hand edit moved (`scanStale`). Runs are serialized like the asset prep; one
   * `changed` per run when something changed, so a scan that finds nothing never starts another.
   */
  scheduleTextScan(lib: Library): void {
    if (this.closing || this.library !== lib) return;
    const cur = this.textScan;
    if (cur?.lib === lib) {
      cur.again = true;
      return;
    }
    const ac = new AbortController();
    const rec: { lib: Library; ctl: AbortController; again: boolean; done: Promise<void> } = { lib, ctl: ac, again: false, done: Promise.resolve() };
    rec.done = (async () => {
      try {
        await new Promise<void>((r) => setImmediate(r));
        do {
          rec.again = false;
          if (ac.signal.aborted) return;
          try {
            const n = await scanStale(lib, { signal: ac.signal });
            if (n > 0 && !ac.signal.aborted) this.emit({ type: "changed" });
          } catch (e) {
            this.warn("Không quét được văn bản", e);
          }
        } while (rec.again && !ac.signal.aborted);
      } finally {
        if (this.textScan === rec) this.textScan = null;
      }
    })();
    this.textScan = rec;
  }

  /** Aborts the text scan and waits until it has really stopped (before the library is closed). */
  async stopTextScan(): Promise<void> {
    const t = this.textScan;
    if (!t) return;
    t.ctl.abort();
    await t.done.catch(() => {});
  }

  private startWorker(path: string): void {
    const lib = this.library;
    let failed = false;
    this.log("info", "worker-start");
    const handle = this.deps.launchWorker(
      path,
      (e) => {
        if (e.event === "limit-wait") this.limitWait = e.until === null ? null : { provider: e.provider, until: e.until };
        else if (e.event === "chapter-done" || e.event === "chapter-failed" || e.event === "queue-paused" || e.event === "stopped") this.limitWait = null;
        this.emit({ type: "queue", event: e });
      },
      (message, stack) => {
        failed = true;
        this.onWorkerFail(message, lib, stack);
      },
    );
    this.worker = handle;
    void handle.exited.finally(() => {
      if (!failed) this.log("info", "worker-exit");
      if (!failed) this.workerFailures = 0;
      if (this.worker === handle) {
        this.worker = null;
        this.limitWait = null;
      }
      this.emit({ type: "changed" });
      // The queue is done: sweep, unless the library was closed or replaced meanwhile.
      try {
        if (lib && this.library === lib && lib.queueInfo().pendingJobs === 0) this.scheduleSweep(lib);
      } catch {
        // the library has just been closed
      }
    });
  }

  private onWorkerFail(message: string, lib: Library | null, stack?: string): void {
    this.workerFailures++;
    const failures = this.workerFailures;
    const paused = failures >= WORKER_FAIL_LIMIT;
    this.log("error", "worker-failed", { message, failures, paused, stack });
    if (paused) {
      try {
        if (lib && this.library === lib) lib.pauseQueue("loi-worker");
      } catch {
        // the library has just been closed
      }
    }
    this.emit({ type: "worker-error", message: message.slice(0, 300), failures, paused });
    this.emit({ type: "changed" });
  }

  async stopWorker(): Promise<void> {
    const w = this.worker;
    if (!w) return;
    w.stop();
    await w.exited.catch(() => {});
    if (this.worker === w) this.worker = null;
  }

  /** One watch step: tell the renderer about outside changes, and start the worker when there is work and the lock is free. */
  async tick(): Promise<void> {
    const lib = this.library;
    if (!lib || this.busy) return;
    this.wakeDownloads();
    this.busy = true;
    try {
      const v = Number(lib.db.get("PRAGMA data_version")?.data_version);
      if (v !== this.dataVersion) {
        if (this.dataVersion !== -1) this.emit({ type: "changed" });
        this.dataVersion = v;
      }
      if (this.worker) return;
      const q = lib.queueInfo();
      const lockFree = !q.worker || Date.now() - q.worker.heartbeat > LOCK_STALE_MS;
      if (!q.paused && q.pendingJobs > 0 && lockFree && this.state.kind === "ready") this.startWorker(this.state.path);
    } catch {
      // the database is busy or closing: try again next time
    } finally {
      this.busy = false;
    }
  }

  async pause() {
    const r = this.requireLibrary().pauseQueue();
    // Stop at once; the chapter goes back to waiting and keeps the chunks already read (spec 3.3).
    await this.stopWorker();
    return r;
  }

  resume() {
    const r = this.requireLibrary().resumeQueue();
    this.workerFailures = 0;
    void this.tick();
    return r;
  }

  // ---- renderer calls ----
  async invoke(name: string, args: unknown[]): Promise<Envelope> {
    // Own properties only: `constructor`, `toString`... come down from Object.prototype and are not commands.
    const fn = Object.hasOwn(this.api, name) ? (this.api as Record<string, (...a: any[]) => unknown>)[name] : undefined;
    if (typeof fn !== "function") return { ok: false, error: { code: "InputError", message: `Lệnh không hợp lệ: ${name}` } };
    const started = Date.now();
    try {
      const value = await fn(...args);
      if (!READS.has(name) || LOGGED_READS.has(name)) this.log("info", "command", { name, ms: Date.now() - started });
      if (!READS.has(name)) {
        this.emit({ type: "changed" });
        void this.tick();
      }
      return { ok: true, value };
    } catch (e) {
      // A write may have got half way before it failed: the screen must reload what is really there.
      if (!READS.has(name)) this.emit({ type: "changed" });
      const code = errorCode(e);
      const message = (e as Error)?.message ?? String(e);
      // Only the name of the command, never its arguments: they hold keys and the user's own text.
      const base = { name, ms: Date.now() - started };
      if ((e as Error)?.name === "AbortError") this.log("info", "command-cancelled", base);
      else if (code) this.log("warn", "command-failed", { ...base, code, message });
      else this.log("error", "command-failed", { ...base, ...errorFields(e) });
      return { ok: false, error: { code: code ?? "Error", message: code ? message : `Lỗi không mong đợi: ${message}` } };
    }
  }
}

const NETWORK_FAULTS = new Set(["connect", "timeout", "cert", "auth"]);
/** How Settings counts a proxy line: dead (failed check, or out for every site), blocked (by some site), ready (passed). */
function rowState(r: ProxyRow): "ready" | "blocked" | "dead" | "other" {
  if ((typeof r.check === "object" && !r.check.ok) || r.faults.some((f) => NETWORK_FAULTS.has(f.kind))) return "dead";
  if (r.faults.length > 0) return "blocked";
  return typeof r.check === "object" && r.check.ok ? "ready" : "other";
}

/** Calls that change nothing: no "changed" event after them. */
const READS = new Set([
  "appState", "overview", "story", "chapterText", "chapterReading", "thumbnail", "imageData", "jobs", "job", "queueStatus", "settings", "cacheInfo", "generalSettings",
  "discoverSources", "discoverSuggestions", "discoverSearch", "discoverStory", "discoverCover", "discoverCoverDrop", "downloadsStatus", "sourceStops", "sourceLimits",
  "previewDefaults", "previewStory", "openStoryFolder", "providers", "testProvider", "providerVoices", "pauses", "ttsLimits", "previewVoice", "generateTestImage",
  "askTestText", "previewRemoveProvider", "previewDefaultVoice", "pickLibraryFolder", "pickTextFiles", "pickImage",
  "summarizeStory", "coverPrompt", "generateCovers", "cancelAi", "discardCovers", "exportSettings", "previewImportSettings", "previewSync", "listAssets",
  "videoPreview", "previewMix", "listVideos", "openVideoFolder", "openLogFolder", "logScreen", "logUiError", "proxyState", "checkProxies", "openProxyFolder",
  "updateStatus", "checkUpdate", "downloadUpdate", "cancelUpdate", "installUpdate", "dismissUpdate", "openUpdatePage",
  "cleanView", "textConfig", "textImpact", "textProposals", "prepareProposals", "storyPage", "storyChapter", "chapterIds", "chapterPageOf", "keptChapterIds", "rangePreview", "jobPage", "jobItems", "savedSourceUrls", "storiesBySource",
]);

/** The reads that a user asks for by hand: logged like the writes. The others are screens loading or polling. */
const LOGGED_READS = new Set([
  "openStoryFolder", "openVideoFolder", "openLogFolder", "openProxyFolder", "checkProxies", "testProvider", "previewVoice", "generateTestImage", "askTestText",
  "summarizeStory", "generateCovers", "cancelAi", "prepareProposals", "exportSettings", "previewImportSettings", "previewMix", "discoverSearch",
  "checkUpdate", "downloadUpdate", "cancelUpdate", "installUpdate", "dismissUpdate", "openUpdatePage",
]);
