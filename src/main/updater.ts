// The self-update state machine. Free of Electron: the real work (electron-updater, quitting, the browser) comes in
// through `UpdatesDeps`, so every transition can be tested. No method throws except `openPage`.
import type { UpdateState, UpdateStatus } from "../shared/ipc";
import { errorFields, type OpLog } from "./oplog";

export type UpdateBackend = {
  /** The newer version, or null when this one is the latest. */
  check(): Promise<string | null>;
  /** Rejects on failure, and when `signal` aborts. */
  download(onPercent: (percent: number) => void, signal: AbortSignal): Promise<void>;
  /** Starts the installer and quits the app; `onError` when it could not start. */
  install(onError: (e: unknown) => void): void;
};

export type UpdatesDeps = {
  current: string;
  backend: UpdateBackend | null; // null = unsupported
  canInstall: boolean; // false = portable
  emit(status: UpdateStatus): void;
  beforeInstall(): Promise<void>;
  relaunch(): void;
  openUrl(url: string): Promise<void>;
  log?: Pick<OpLog, "write">;
  now?: () => number;
};

export const RECHECK_MS = 6 * 60 * 60 * 1000;

const RELEASES = "https://github.com/Solo-Knowledge/n2a-app/releases";
const CHECK_FAILED = "Không kiểm tra được bản mới. Kiểm tra kết nối mạng rồi thử lại.";
const DOWNLOAD_FAILED = "Không tải được bản cập nhật. Chi tiết có trong log.";

export class Updates {
  private state: UpdateState;
  private lastCheckAt: number | null = null;
  private inflight: Promise<void> | null = null;
  private manual = false;
  /** What a check by hand replaced with "checking": put back when it fails and a version was already known. */
  private before: UpdateState | null = null;
  private checkMessage: string | null = null;
  private dismissedVersion: string | null = null;
  private run = 0;
  private abort: AbortController | null = null;
  private installing = false;

  constructor(private readonly deps: UpdatesDeps) {
    this.state = deps.backend ? { kind: "idle" } : { kind: "unsupported" };
  }

  status(): UpdateStatus {
    return { current: this.deps.current, state: this.state };
  }

  async autoCheck(): Promise<void> {
    if (!this.canCheck()) return;
    if (this.inflight) return this.inflight;
    const now = (this.deps.now ?? Date.now)();
    if (this.lastCheckAt !== null && now - this.lastCheckAt < RECHECK_MS) return;
    this.lastCheckAt = now;
    this.manual = false;
    return this.runCheck();
  }

  /** By hand. Returns the message to show when the check failed but the state still offers a version found earlier. */
  async check(): Promise<string | null> {
    if (!this.canCheck()) return null;
    this.dismissedVersion = null;
    this.lastCheckAt = (this.deps.now ?? Date.now)();
    this.manual = true;
    if (this.state.kind !== "checking") this.before = this.state;
    this.set({ kind: "checking" });
    // A check that already runs is joined, but shown like a check by hand.
    this.checkMessage = null;
    await (this.inflight ?? this.runCheck());
    return this.checkMessage;
  }

  async download(): Promise<void> {
    const backend = this.deps.backend;
    const s = this.state;
    if (!backend || !this.deps.canInstall) return;
    const version = s.kind === "available" ? s.version : s.kind === "failed" ? s.version : null;
    if (version === null) return;
    const id = ++this.run;
    const abort = new AbortController();
    this.abort = abort;
    this.set({ kind: "downloading", version, percent: 0 });
    let last = 0;
    try {
      await backend.download((p) => {
        const percent = Math.floor(p);
        if (id !== this.run || percent === last) return;
        last = percent;
        this.set({ kind: "downloading", version, percent });
      }, abort.signal);
      if (id !== this.run) return;
      this.abort = null;
      this.log("info", "update-downloaded", { version });
      this.set({ kind: "ready", version });
    } catch (e) {
      if (id !== this.run) return;
      this.abort = null;
      this.log("error", "update-download-failed", { version, ...errorFields(e) });
      this.set({ kind: "failed", version, message: DOWNLOAD_FAILED, dismissed: false });
    }
  }

  cancel(): void {
    const s = this.state;
    if (s.kind !== "downloading") return;
    this.run++; // the old run's answers are ignored from now on
    this.abort?.abort();
    this.abort = null;
    this.set({ kind: "available", version: s.version, canInstall: this.deps.canInstall, dismissed: this.dismissedVersion === s.version });
  }

  async install(): Promise<void> {
    const backend = this.deps.backend;
    const s = this.state;
    if (!backend || s.kind !== "ready" || this.installing) return;
    this.installing = true;
    this.set({ kind: "installing", version: s.version });
    this.log("info", "update-installing", { version: s.version });
    try {
      await this.deps.beforeInstall();
    } catch (e) {
      this.log("warn", "update-before-install-failed", errorFields(e));
    }
    try {
      backend.install((e) => {
        this.log("error", "update-install-failed", errorFields(e));
        this.deps.relaunch();
      });
    } catch (e) {
      this.log("error", "update-install-failed", errorFields(e));
      this.deps.relaunch();
    }
  }

  dismiss(): void {
    const s = this.state;
    if (s.kind === "available") {
      this.dismissedVersion = s.version;
      this.set({ ...s, dismissed: true });
    } else if (s.kind === "failed") {
      this.set({ ...s, dismissed: true });
    }
  }

  async openPage(): Promise<void> {
    const s = this.state;
    const version = "version" in s ? s.version : null;
    await this.deps.openUrl(version ? `${RELEASES}/tag/v${version}` : `${RELEASES}/latest`);
  }

  private canCheck(): boolean {
    if (!this.deps.backend) return false;
    const k = this.state.kind;
    return k !== "downloading" && k !== "ready" && k !== "installing";
  }

  private runCheck(): Promise<void> {
    const backend = this.deps.backend!;
    const p = (async () => {
      try {
        const version = await backend.check();
        if (!this.canCheck()) return; // a download began meanwhile: this answer is late
        if (version === null) {
          this.set({ kind: "latest" });
        } else {
          this.log("info", "update-available", { version });
          this.set({ kind: "available", version, canInstall: this.deps.canInstall, dismissed: this.dismissedVersion === version });
        }
      } catch (e) {
        this.lastCheckAt = null; // nothing learned: the next time the window opens may try again
        if (!this.canCheck()) {
          this.log("warn", "update-check-failed", errorFields(e));
        } else if (this.manual) {
          this.log("error", "update-check-failed", errorFields(e));
          const b = this.before;
          if ((b?.kind === "available" || b?.kind === "failed") && b.version !== null) {
            this.checkMessage = CHECK_FAILED;
            this.set({ ...b, dismissed: false });
          } else this.set({ kind: "failed", version: null, message: CHECK_FAILED, dismissed: false });
        } else {
          this.log("warn", "update-check-failed", errorFields(e));
        }
      }
    })();
    // Cleared from the promise, not inside it: a check that fails at once would clear before this assignment.
    this.inflight = p.finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private set(state: UpdateState): void {
    this.state = state;
    this.deps.emit(this.status());
  }

  private log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown>): void {
    this.deps.log?.write(level, event, fields);
  }
}
