// The proxy list as a `SourceGate` (spec 2026-12-31-proxy-nguon-truyen, "Quản lý pool"): check state of each line, which
// line a call goes out through (modes.ts), faults by exit IP (FaultRules, shared with the home gate), and the test of
// this machine's own network so a dropped Wi-Fi never marks the list faulty (Review Focus 5). Clock, tunnels, checks and
// the home test are passed in for tests. A source with proxies on never gets a direct call from here: every exit is a
// tunnel. Nothing returned by `rows()` or thrown holds a proxy password.
import { InputError } from "../text/loader";
import type { ProxyMode, ProxySettings } from "../sources/config";
import { SourceLimited, SourceNoExit, SourceRefused, SourceTransient } from "../sources/errors";
import type { CallResult, Exit, FaultRules, GateEvent, GateQuery, GateStep, SourceGate } from "../sources/gate";
import type { Fault, FaultKind, SourceHistory } from "../sources/history";
import { nextCallAt, type SourceLimit } from "../sources/limits";
import { type CheckResult, checkProxies, homeIp } from "./check";
import { type ModeLine, nextLine, pickLine } from "./modes";
import { newSessionCode, type ProxyLine, withSession } from "./parse";
import { faultKindOf, openTunnel, type Tunnel } from "./transport";

export type ProxyRow = {
  id: string;
  /** e.g. "http://user:•••@1.2.3.4:8000": never the password. */
  shown: string;
  session: boolean;
  check: "unchecked" | "checking" | CheckResult;
  faults: { source: string; kind: FaultKind; until: number | null }[];
  /** Sources bound to this line; [] outside sequential. */
  sources: string[];
};

const MIN = 60_000;
/** A failed check keeps the line out this long (a 407 until the line is edited). */
const CHECK_FAULT_MS = 30 * MIN;
/** How long "the network is up" is trusted. */
const ONLINE_TRUST_MS = 30_000;
/** How long a line that gave no answer goes after the others (perRequest). */
const SHAKY_MS = 10 * MIN;
const NETWORK_KINDS: ReadonlySet<FaultKind> = new Set(["connect", "timeout", "cert"]);
const OFFLINE_TEXT = "mất kết nối mạng";

type Held = { tunnel: Tunnel; users: number; retired: boolean };
type Line = {
  line: ProxyLine;
  check: "unchecked" | "checking" | CheckResult;
  /** When a failed check stops keeping the line out; null = until the line is edited (407). */
  checkEnds: number | null;
  /** The exit IP of the last passed check. */
  lastIp: string | null;
  /** A network fault was made: check again once it has ended. */
  stale: boolean;
  /** Its last call got no answer: it goes after the other lines until then. 0 = it answered. */
  shakyUntil: number;
  /** The `{session}` code in use, null = take a new one. */
  code: string | null;
  held: Held | null;
};
type Use = { s: Line; held: Held; code: string | null };
type ChainLink = { id: string; key: string; fault: Fault | null };

/** A deadline set `span` ahead that is still more than `span` away was set before the clock went back: passed. */
const ahead = (at: number, now: number, span: number) => at > now && at - now <= span;
const sessionIp = (code: string) => `phiên ${code}`;
const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

function shownOf(p: ProxyLine): string {
  const login = p.user || p.pass ? `${p.user}${p.pass ? ":•••" : ""}@` : "";
  return `${p.scheme}://${login}${p.host}:${p.port}`;
}

export class ProxyPool implements SourceGate {
  private order: Line[] = [];
  private readonly byId = new Map<string, Line>();
  private readonly uses = new WeakMap<Exit, Use>();
  /** The line each source used last (the perRequest pointer, and the sequential start when never bound). */
  private readonly last = new Map<string, string>();
  /** Hosts whose next ask stops at once: the network was found down. */
  private readonly offline = new Map<string, SourceTransient>();
  /** Network failures in a row (no answer from any site in between), for the home test. */
  private chain: ChainLink[] = [];
  private onlineUntil = 0;
  /** After a check found the network down, no automatic check before this. */
  private autoCheckAfter = 0;
  private auto: Promise<void> | null = null;
  private retired = new Set<Held>();
  private readonly stop = new AbortController();
  private wake: { promise: Promise<void>; resolve: () => void } | null = null;
  private readonly now: () => number;
  private readonly openTunnel: typeof openTunnel;
  private readonly checkFn: typeof checkProxies;
  private readonly homeFn: typeof homeIp;

  constructor(
    private readonly o: {
      history: SourceHistory; rules: FaultRules; now?: () => number;
      limitOf: (source: string) => SourceLimit; nameOf: (source: string) => string;
      settings: () => Pick<ProxySettings, "mode" | "fixed">; onEvent: (e: GateEvent) => void;
      openTunnel?: typeof openTunnel; checkProxies?: typeof checkProxies; homeIp?: typeof homeIp;
    },
  ) {
    this.now = o.now ?? Date.now;
    this.openTunnel = o.openTunnel ?? openTunnel;
    this.checkFn = o.checkProxies ?? checkProxies;
    this.homeFn = o.homeIp ?? homeIp;
  }

  // ---- the list ----

  setLines(lines: ProxyLine[]): void {
    const old = this.order;
    const next: Line[] = [];
    const keep = new Set(lines.map((l) => l.id));
    for (const line of lines) {
      const s = this.byId.get(line.id);
      if (!s) {
        next.push({ line, check: "unchecked", checkEnds: null, lastIp: null, stale: false, shakyUntil: 0, code: null, held: null });
        continue;
      }
      if (s.line.pass !== line.pass) {
        // A new password: the old login's 407 and check say nothing any more.
        for (const f of this.o.history.faults()) if (f.kind === "auth" && (f.ip === this.keyOf(s) || f.ip === s.line.id)) this.o.rules.removeFault(f);
        s.check = "unchecked";
        s.checkEnds = null;
        this.dropTunnel(s);
        s.code = null;
      }
      s.line = line;
      next.push(s);
    }
    // A removed line: its tunnel closes, the sources bound to it go to the line after it.
    const bound = this.o.history.boundAll();
    old.forEach((s, i) => {
      if (keep.has(s.line.id)) return;
      this.dropTunnel(s);
      this.byId.delete(s.line.id);
      const after = [...old.slice(i + 1), ...old.slice(0, i)].find((x) => keep.has(x.line.id));
      for (const [source, id] of bound) if (id === s.line.id) this.o.history.setBound(source, after?.line.id ?? null);
    });
    this.order = next;
    for (const s of next) this.byId.set(s.line.id, s);
    this.changedNow();
  }

  rows(): ProxyRow[] {
    const { mode } = this.o.settings();
    const faults = this.o.history.faults();
    const bound = mode === "sequential" ? this.o.history.boundAll() : [];
    return this.order.map((s) => {
      return {
        id: s.line.id,
        shown: shownOf(s.line),
        session: s.line.session,
        check: typeof s.check === "string" ? s.check : { ...s.check },
        faults: faults.filter((f) => this.owns(s, f)).map((f) => ({ source: f.source, kind: f.kind, until: f.until })),
        sources: bound.filter(([, id]) => id === s.line.id).map(([source]) => source),
      };
    });
  }

  /** Checks the lines (no ids: every line). `offline`: this machine's network was down; no line is marked for it. */
  async check(ids?: string[]): Promise<{ offline: boolean }> {
    const want = ids ? new Set(ids) : null;
    const pick = this.order.filter((s) => (want === null || want.has(s.line.id)) && s.check !== "checking");
    if (pick.length === 0) return { offline: false };
    const before = new Map(pick.map((s) => [s, s.check] as const));
    for (const s of pick) s.check = "checking";
    this.changedNow();
    try {
      const r = await this.checkFn(
        pick.map((s) => (s.line.session ? withSession(s.line, newSessionCode()) : s.line)),
        { signal: this.stop.signal, onResult: (id, res) => this.onCheck(id, res) },
      );
      if (r.offline) this.autoCheckAfter = this.now() + ONLINE_TRUST_MS;
      return r;
    } catch (e) {
      if (this.stop.signal.aborted) return { offline: false };
      throw e;
    } finally {
      // Lines with no result (offline, closed) are as they were.
      for (const [s, prev] of before) if (s.check === "checking") s.check = prev;
      this.changedNow();
    }
  }

  private onCheck(id: string, r: CheckResult): void {
    const s = this.byId.get(id);
    if (!s || s.check !== "checking") return;
    s.check = r;
    if (r.ok) {
      const oldKey = this.keyOf(s);
      if (!s.line.session) s.lastIp = r.ip;
      // The exit IP may have changed: clear the marks under the old key and the new one.
      const keys = new Set([oldKey, this.keyOf(s), s.line.id]);
      s.stale = false;
      s.shakyUntil = 0;
      s.checkEnds = null;
      // The proxy works again; a site's own block (429, 403) is not something a check can see.
      for (const f of this.o.history.faults()) if (keys.has(f.ip) && NETWORK_KINDS.has(f.kind)) this.o.rules.removeFault(f);
    } else {
      s.checkEnds = r.kind === "auth" ? null : this.now() + CHECK_FAULT_MS;
    }
    this.changedNow();
  }

  // ---- what the user does ----

  assign(source: string, id: string): void {
    const s = this.byId.get(id);
    if (!s) throw new InputError("Không có proxy này trong danh sách.");
    if (this.dead(s)) throw new InputError("Proxy này đang hỏng, không gán được.");
    if (this.blockedFor(s, source)) throw new InputError(`Proxy này đang bị ${this.o.nameOf(source)} chặn, không gán được.`);
    this.o.history.setBound(source, id);
    this.changedNow();
  }

  moveOn(source: string): void {
    const from = this.o.history.bound(source) ?? this.last.get(source) ?? null;
    const now = this.now();
    const lines: ModeLine[] = this.order.map((s) => ({
      id: s.line.id,
      ip: this.keyOf(s),
      state: this.dead(s) || this.blockedFor(s, source) ? "fault" : this.needsCheck(s, now) ? "unchecked" : "ok",
      freeAt: 0,
    }));
    const to = nextLine(lines, from);
    if (to === null) return;
    this.o.history.setBound(source, to);
    this.changedNow();
  }

  resumeEarly(source: string): void {
    const { mode, fixed } = this.o.settings();
    const cands = mode === "fixed" ? this.order.filter((s) => s.line.id === fixed) : this.order;
    if (cands.length === 0) return;
    if (cands.some((s) => !this.dead(s) && !this.blockedFor(s, source))) return;
    // Every line is out: free the one whose faults end soonest.
    let best: { s: Line; at: number; faults: Fault[] } | null = null;
    for (const s of cands) {
      const fs = this.faultsFor(s, source);
      let at = fs.reduce((m, f) => Math.max(m, f.until ?? Infinity), -Infinity);
      if (this.checkFailed(s)) at = Math.max(at, s.checkEnds ?? Infinity);
      if (Number.isFinite(at) && (best === null || at < best.at)) best = { s, at, faults: fs };
    }
    if (!best) return;
    for (const f of best.faults) this.o.rules.removeFault(f);
    if (this.checkFailed(best.s)) best.s.check = "unchecked";
    this.changedNow();
  }

  async close(): Promise<void> {
    this.stop.abort();
    await this.auto;
    const all = [...this.retired];
    for (const s of this.order) if (s.held) all.push(s.held);
    this.retired.clear();
    for (const s of this.order) s.held = null;
    await Promise.all(all.map((h) => h.tunnel.close().catch(() => undefined)));
  }

  // ---- SourceGate ----

  next(q: GateQuery): GateStep {
    const down = this.offline.get(q.host);
    if (down) {
      this.offline.delete(q.host);
      return { kind: "stop", error: down };
    }
    const name = this.o.nameOf(q.source);
    const { mode, fixed } = this.o.settings();
    const now = this.now();
    this.autoCheck(now);
    const lines = this.modeLines(q, mode, now);
    let bound: string | null = null;
    if (mode === "sequential") {
      const kept = this.o.history.bound(q.source);
      bound = kept !== null && this.byId.has(kept) ? kept : (this.last.get(q.source) ?? null);
      // A binding kept from before waits for its check instead of moving on.
      if (bound !== null && lines.find((l) => l.id === bound)?.state === "unchecked" && this.byId.get(bound)!.check === "checking") {
        return { kind: "wait", why: "checking", until: null };
      }
    }
    const p = pickLine({ mode, lines, fixed, bound, last: this.last.get(q.source) ?? null, now });
    switch (p.kind) {
      case "none":
        if (p.reason === "all-fault") return { kind: "stop", error: this.deadError(q, mode === "fixed" ? this.order.filter((s) => s.line.id === fixed) : this.order) };
        return { kind: "stop", error: new SourceNoExit(name, p.reason) };
      case "check":
        if (this.order.some((s) => s.check === "checking")) return { kind: "wait", why: "checking", until: null };
        return { kind: "stop", error: new SourceTransient(name, OFFLINE_TEXT) };
      case "wait":
        return { kind: "wait", why: "limit", until: p.until };
      case "use":
        break;
    }
    const s = this.byId.get(p.id)!;
    if (mode === "sequential") {
      const prev = this.o.history.bound(q.source);
      if (prev !== p.id) {
        this.o.history.setBound(q.source, p.id);
        const from = prev === null ? undefined : this.byId.get(prev);
        if (from) {
          // A failed check has no fault of its own: the line could not be reached.
          const kind = this.faultAt(from, q.host)?.kind ?? "connect";
          this.o.onEvent({ type: "switched", source: q.source, from: this.ipOf(from), to: this.ipOf(s, mode), kind });
        }
        this.o.onEvent({ type: "changed" });
      }
    }
    this.last.set(q.source, s.line.id);
    return { kind: "go", exit: this.exitOf(s, mode) };
  }

  async report(q: GateQuery, exit: Exit, startedAt: number, r: CallResult): Promise<void> {
    const use = this.uses.get(exit);
    this.uses.delete(exit);
    const usable = this.usableIps(q);
    const fault = this.o.rules.apply(q, exit, startedAt, r, usable);
    if (use) {
      use.held.users--;
      const { s } = use;
      // `{session}`: a code that failed is never used again.
      const failed = "failed" in r || ("status" in r && (r.status === 429 || r.status === 401 || r.status === 403));
      if (s.line.session && failed && s.code === use.code && s.code !== null) {
        s.code = null;
        this.dropTunnel(s);
      }
      this.settle(use.held);
    }
    if ("aborted" in r) return;
    if (use) use.s.shakyUntil = "failed" in r ? this.now() + SHAKY_MS : 0;
    if (fault && NETWORK_KINDS.has(fault.kind)) for (const x of this.order) if (this.keyOf(x) === fault.ip) x.stale = true;
    if (!("failed" in r)) {
      this.chain = [];
      return;
    }
    if (!use || (r.failed !== "connect" && r.failed !== "timeout")) return;
    this.chain.push({ id: use.s.line.id, key: exit.faultKey, fault });
    const distinct = new Set(this.chain.map((c) => c.id)).size;
    const lastOut = fault !== null && this.usableIps(q) === 0;
    if ((distinct < 2 && !lastOut) || ahead(this.onlineUntil, this.now(), ONLINE_TRUST_MS)) return;
    let ip: string | null;
    try {
      ip = await this.homeFn({ signal: this.stop.signal });
    } catch {
      return; // closing
    }
    const chain = this.chain;
    this.chain = [];
    if (ip !== null) {
      this.onlineUntil = this.now() + ONLINE_TRUST_MS;
      return;
    }
    // This machine is offline: none of these failures was the proxies' fault.
    for (const c of chain) {
      if (c.fault) this.o.rules.removeFault(c.fault);
      this.o.rules.forget(c.key);
      const s = this.byId.get(c.id);
      if (s) {
        s.stale = false;
        s.shakyUntil = 0;
      }
    }
    this.offline.set(q.host, new SourceTransient(this.o.nameOf(q.source), OFFLINE_TEXT));
    this.changedNow();
  }

  changed(): Promise<void> {
    if (!this.wake) {
      let resolve!: () => void;
      const promise = new Promise<void>((r) => (resolve = r));
      this.wake = { promise, resolve };
    }
    return this.wake.promise;
  }

  touch(): void {
    const w = this.wake;
    this.wake = null;
    w?.resolve();
  }

  // ---- inside ----

  private changedNow(): void {
    this.o.onEvent({ type: "changed" });
    this.touch();
  }

  /** What faults are counted under: the exit IP, or the line itself for `{session}` (and before its first check). */
  private keyOf(s: Line): string {
    return s.line.session ? s.line.id : (s.lastIp ?? s.line.id);
  }

  /** The IP a call goes out as (for `switched`): the exit IP, or "phiên <code>". */
  private ipOf(s: Line, mode?: ProxyMode): string {
    if (!s.line.session) return s.lastIp ?? s.line.id;
    const code = mode === undefined || this.keepsCode(mode) ? s.code : null;
    return code ? sessionIp(code) : s.line.id;
  }

  private keepsCode(mode: ProxyMode): boolean {
    return mode !== "perRequest";
  }

  private checkFailed(s: Line): boolean {
    return typeof s.check === "object" && !s.check.ok;
  }

  /** Checked, but not passed and still kept out for it. */
  private checkOut(s: Line, now: number): boolean {
    return this.checkFailed(s) && (s.checkEnds === null || ahead(s.checkEnds, now, CHECK_FAULT_MS));
  }

  private needsCheck(s: Line, now: number): boolean {
    if (typeof s.check === "string") return true;
    if (!s.check.ok) return !this.checkOut(s, now);
    return s.stale && this.o.history.faults().every((f) => f.ip !== this.keyOf(s) || !NETWORK_KINDS.has(f.kind));
  }

  /** A fault of this line: under its exit key, or under the line itself (a 407, a fault made before its first check). */
  private owns(s: Line, f: Fault): boolean {
    return f.ip === this.keyOf(s) || f.ip === s.line.id;
  }

  private faultAt(s: Line, host: string): Fault | null {
    return this.o.history.faultOf(this.keyOf(s), host) ?? this.o.history.faultOf(s.line.id, host);
  }

  /** Out for every source: a failed check, or a running fault of every site. */
  private dead(s: Line): boolean {
    return this.checkOut(s, this.now()) || this.o.history.faults().some((f) => this.owns(s, f) && f.host === null);
  }

  private blockedFor(s: Line, source: string): boolean {
    return this.o.history.faults().some((f) => this.owns(s, f) && f.host !== null && f.source === source);
  }

  /** The running faults that keep `s` from `source`. */
  private faultsFor(s: Line, source: string): Fault[] {
    return this.o.history.faults().filter((f) => this.owns(s, f) && (f.host === null || f.source === source));
  }

  private stateFor(s: Line, host: string, now: number): ModeLine["state"] {
    if (this.faultAt(s, host)) return "fault";
    if (this.checkOut(s, now)) return "fault";
    return this.needsCheck(s, now) ? "unchecked" : "ok";
  }

  private modeLines(q: GateQuery, mode: ProxyMode, now: number): ModeLine[] {
    const limit = this.o.limitOf(q.source);
    return this.order.map((s) => {
      const state = this.stateFor(s, q.host, now);
      let freeAt = now;
      const ip = s.line.session ? (this.keepsCode(mode) && s.code ? sessionIp(s.code) : null) : s.lastIp;
      if (state === "ok" && ip !== null) freeAt = nextCallAt(limit, this.o.history.calls(q.host, ip), now, q.tried.has(ip));
      return { id: s.line.id, ip: this.keyOf(s), state, freeAt, shaky: ahead(s.shakyUntil, now, SHAKY_MS) };
    });
  }

  /** Exit IPs not at fault for this site. */
  private usableIps(q: GateQuery): number {
    const now = this.now();
    return new Set(this.order.filter((s) => this.stateFor(s, q.host, now) === "ok").map((s) => this.keyOf(s))).size;
  }

  /** Starts a check of the lines that need one, unless one runs or the network was just found down. */
  private autoCheck(now: number): void {
    if (this.auto || ahead(this.autoCheckAfter, now, ONLINE_TRUST_MS) || this.stop.signal.aborted) return;
    const ids = this.order.filter((s) => s.check !== "checking" && this.needsCheck(s, now)).map((s) => s.line.id);
    if (ids.length === 0) return;
    this.auto = this.check(ids).then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      this.auto = null;
      this.touch();
    });
  }

  /** Every candidate line is out: the error of the latest fault, with the soonest time a line is back. */
  private deadError(q: GateQuery, cands: Line[]): Error {
    const name = this.o.nameOf(q.source);
    const now = this.now();
    let latest: Fault | null = null;
    let soonest = Infinity;
    for (const s of cands) {
      const fs = this.faultsFor(s, q.source).filter((f) => f.host === null || f.host === q.host);
      for (const f of fs) if (!latest || f.at >= latest.at) latest = f;
      let back = fs.reduce((m, f) => Math.max(m, f.until ?? Infinity), -Infinity);
      if (this.checkOut(s, now)) back = Math.max(back, s.checkEnds ?? Infinity);
      if (back > -Infinity) soonest = Math.min(soonest, back);
    }
    const retryAt = Number.isFinite(soonest) ? soonest : null;
    if (latest?.kind === "refused") {
      const b = this.o.history.blockOf(q.source);
      const status = b && b.ip === latest.ip && b.host === q.host ? b.status : 403;
      return new SourceRefused(name, `HTTP ${status}`, latest.ip);
    }
    if (latest?.kind === "limited") return new SourceLimited(name, retryAt, latest.ip);
    return new SourceNoExit(name, "dead", retryAt);
  }

  /** The exit of one call through `s`: its tunnel (a new `{session}` code when the mode or a failure asks for one). */
  private exitOf(s: Line, mode: ProxyMode): Exit {
    if (s.line.session && (!this.keepsCode(mode) || s.code === null)) {
      this.dropTunnel(s);
      s.code = newSessionCode();
    }
    if (!s.held) {
      const line = s.line.session && s.code ? withSession(s.line, s.code) : s.line;
      s.held = { tunnel: this.openTunnel(line), users: 0, retired: false };
    }
    const held = s.held;
    held.users++;
    const tunnelFetch = held.tunnel.fetch;
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      try {
        return await tunnelFetch(input, init);
      } catch (e) {
        if (isAbort(e) || init?.signal?.aborted) throw e;
        // Only the kind goes on (a 407 is `auth`); the message names no login.
        throw Object.assign(new Error("Lỗi khi gọi qua proxy", { cause: e }), { faultKind: faultKindOf(e) });
      }
    }) as typeof fetch;
    const ip = s.line.session ? sessionIp(s.code!) : (s.lastIp ?? s.line.id);
    const exit: Exit = { ip, faultKey: this.keyOf(s), lineKey: s.line.id, fetch: fetchFn };
    this.uses.set(exit, { s, held, code: s.code });
    return exit;
  }

  /** The line stops using its tunnel; it closes once no call is on it. */
  private dropTunnel(s: Line): void {
    const h = s.held;
    if (!h) return;
    s.held = null;
    h.retired = true;
    this.retired.add(h);
    this.settle(h);
  }

  private settle(h: Held): void {
    if (!h.retired || h.users > 0) return;
    this.retired.delete(h);
    void h.tunnel.close().catch(() => undefined);
  }
}
