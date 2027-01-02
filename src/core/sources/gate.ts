// Who decides, before each call of a source, which IP goes out and whether it may go now (spec
// 2026-12-31-proxy-nguon-truyen, "Proxy trong một lượt gọi"). `FaultRules` is the table "Kết quả", shared by every gate;
// `HomeGate` sends everything from this machine. A pool of proxies (later) is another `SourceGate`.
import type { ProxyUse } from "./config";
import { SourceLimited, SourceRefused, SourceTransient } from "./errors";
import { FAULT_MAX_MS, type Fault, type FaultKind, HOME_IP, type SourceHistory } from "./history";
import { nextCallAt, type SourceLimit } from "./limits";
import { guardedFetch } from "./net-guard";
import { suggest } from "./suggest";

/** `use`: what the call is for (the router may send it home or to the proxies by it); `tried`: the IPs this request already used. */
export type GateQuery = { source: string; use: ProxyUse; host: string; tried: ReadonlySet<string> };
/**
 * `faultKey` = `ip`, except for a `{session}` line: its id, so the whole line takes the fault. `lineKey`: the proxy
 * line's id; a 407 (its login) is counted there, never under an exit IP other lines may share.
 */
export type Exit = { ip: string; faultKey: string; lineKey?: string; fetch: typeof fetch };
export type GateStep =
  | { kind: "go"; exit: Exit }
  | { kind: "wait"; why: "limit" | "checking"; until: number | null }
  | { kind: "stop"; error: Error };
export type CallResult = { status: number; retryAt: number | null } | { failed: FaultKind } | { aborted: true };
export type GateEvent =
  | { type: "ip-fault"; fault: Fault }
  | { type: "switched"; source: string; from: string; to: string; kind: FaultKind }
  | { type: "changed" }; // block record, faults, binding or check results changed

export interface SourceGate {
  next(q: GateQuery): GateStep;
  /** Called exactly once for every `go` exit, whatever happened to the call (a proxy pool releases its tunnel here). */
  report(q: GateQuery, exit: Exit, startedAt: number, r: CallResult): Promise<void>;
  /** The user pressed continue: with no usable IP left, drop the fault that ends soonest. `use`: only the way out of those calls; else those of the downloads. */
  resumeEarly(source: string, use?: ProxyUse): void;
  /** Resolves at the next change of limits, mode, list or checks: a waiting request then asks again. */
  changed(): Promise<void>;
  touch(): void;
}

const MIN = 60_000;
const LIMITED_MS = 10 * MIN; // a 429 with no Retry-After
const NETWORK_MS = 30 * MIN; // connect, timeout, cert: every site
const REFUSED_MS = 24 * 60 * MIN; // 401/403: that site
/** Failed calls in a row on one (IP, site) that make the IP faulty. */
export const FAILS_IN_A_ROW = 3;

const isOkStatus = (s: number) => (s >= 200 && s < 400) || s === 404;

/** The table "Kết quả" of the spec: records the call, counts failures in a row per (faultKey, host), adds the fault and the block record. */
export class FaultRules {
  private readonly counts = new Map<string, number>(); // `${faultKey}|${host}` -> failures in a row

  constructor(
    private readonly o: { history: SourceHistory; limitOf: (source: string) => SourceLimit; now: () => number; onEvent: (e: GateEvent) => void },
  ) {}

  apply(q: GateQuery, exit: Exit, startedAt: number, r: CallResult, usableIps: number): Fault | null {
    const { history } = this.o;
    const ok = "status" in r && isOkStatus(r.status);
    history.recordCall(q.host, exit.ip, startedAt, ok);
    if ("aborted" in r) return null; // cut by the user: neither a failure nor a success
    const k = `${exit.faultKey}|${q.host}`;
    const now = this.o.now();
    if ("failed" in r) {
      // The home IP is never marked for a network error: it is this machine's own connection.
      if (exit.faultKey === HOME_IP) return null;
      const n = this.bump(k);
      if (r.failed === "auth") return this.fault(k, { ip: exit.lineKey ?? exit.faultKey, host: null, source: q.source, kind: "auth", at: now, until: null });
      if (r.failed === "cert" || n >= FAILS_IN_A_ROW) return this.fault(k, { ip: exit.faultKey, host: null, source: q.source, kind: r.failed, at: now, until: now + NETWORK_MS });
      return null;
    }
    const s = r.status;
    if (s >= 500) return null; // the site is broken, not the IP
    if (s === 401 || s === 403) {
      this.block(q, exit, startedAt, s, usableIps);
      return this.fault(k, { ip: exit.faultKey, host: q.host, source: q.source, kind: "refused", at: now, until: now + REFUSED_MS });
    }
    if (s === 429) {
      // A retryAt already past (Retry-After: 0, an old date) would make a fault that ends at once: the default applies.
      const n = this.bump(k);
      if (n === 1) this.block(q, exit, startedAt, s, usableIps);
      if (n >= FAILS_IN_A_ROW) return this.fault(k, { ip: exit.faultKey, host: q.host, source: q.source, kind: "limited", at: now, until: r.retryAt !== null && r.retryAt > now ? Math.min(r.retryAt, now + FAULT_MAX_MS) : now + LIMITED_MS });
      return null;
    }
    this.counts.delete(k);
    return null;
  }

  /** Zero the counters of one IP. */
  forget(faultKey: string): void {
    for (const k of [...this.counts.keys()]) if (k.startsWith(`${faultKey}|`)) this.counts.delete(k);
  }

  /** Removes a fault (the user went on early) and starts its IP's count over. */
  removeFault(f: Fault): void {
    this.o.history.removeFault(f);
    this.forget(f.ip);
    this.o.onEvent({ type: "changed" });
  }

  private bump(k: string): number {
    const n = (this.counts.get(k) ?? 0) + 1;
    this.counts.set(k, n);
    return n;
  }

  private fault(k: string, f: Fault): Fault {
    this.counts.delete(k);
    this.o.history.addFault(f);
    this.o.onEvent({ type: "ip-fault", fault: f });
    this.o.onEvent({ type: "changed" });
    return f;
  }

  /** The block record of the source, with its suggestion: counts are of ok calls before `at`, so the failed ones never count. */
  private block(q: GateQuery, exit: Exit, at: number, status: number, usableIps: number): void {
    const { history } = this.o;
    const limit = this.o.limitOf(q.source);
    const f = history.facts(q.host, exit.ip, at);
    const s = suggest({ status, limit, m: f.m, h: f.h, last10: f.last10, otherBestHour: f.otherBestHour, crowd: history.crowd(q.host, at), usableIps });
    history.setBlock({ source: q.source, host: q.host, ip: exit.ip, status, at, m: f.m, h: f.h, suggestion: s, dismissed: false });
    this.o.onEvent({ type: "changed" });
  }
}

/** The one exit "home" (this machine), under the source's limit. */
export class HomeGate implements SourceGate {
  private readonly exit: Exit;
  private readonly now: () => number;
  /** Network failures in a row of the home IP per host; at 3 the next ask stops once with SourceTransient. */
  private readonly netFails = new Map<string, number>();
  private readonly offline = new Map<string, SourceTransient>();
  private wake: { promise: Promise<void>; resolve: () => void } | null = null;

  constructor(
    private readonly o: {
      history: SourceHistory; rules: FaultRules; limitOf: (source: string) => SourceLimit; nameOf: (source: string) => string;
      fetch?: typeof fetch; now?: () => number;
    },
  ) {
    this.exit = { ip: HOME_IP, faultKey: HOME_IP, fetch: o.fetch ?? guardedFetch() };
    this.now = o.now ?? Date.now;
  }

  next(q: GateQuery): GateStep {
    const down = this.offline.get(q.host);
    if (down) {
      this.offline.delete(q.host);
      return { kind: "stop", error: down };
    }
    const f = this.o.history.faultOf(HOME_IP, q.host);
    if (f) return { kind: "stop", error: this.faultError(q, f) };
    const now = this.now();
    const at = nextCallAt(this.o.limitOf(q.source), this.o.history.calls(q.host, HOME_IP), now, q.tried.has(HOME_IP));
    return at > now ? { kind: "wait", why: "limit", until: at } : { kind: "go", exit: this.exit };
  }

  async report(q: GateQuery, exit: Exit, startedAt: number, r: CallResult): Promise<void> {
    this.o.rules.apply(q, exit, startedAt, r, 1);
    if ("aborted" in r) return;
    if (!("failed" in r)) {
      this.netFails.delete(q.host);
      return;
    }
    const n = (this.netFails.get(q.host) ?? 0) + 1;
    // A bad certificate is not worth another try.
    if (r.failed !== "cert" && n < FAILS_IN_A_ROW) {
      this.netFails.set(q.host, n);
      return;
    }
    this.netFails.delete(q.host);
    this.offline.set(q.host, new SourceTransient(this.o.nameOf(q.source), NETWORK_TEXT[r.failed]));
  }

  resumeEarly(source: string): void {
    const mine = this.o.history.faults().filter((f) => f.ip === HOME_IP && f.source === source);
    if (mine.length === 0) return;
    const soonest = mine.reduce((a, b) => ((b.until ?? Infinity) < (a.until ?? Infinity) ? b : a));
    this.o.rules.removeFault(soonest);
    this.touch();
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

  private faultError(q: GateQuery, f: Fault): Error {
    const name = this.o.nameOf(q.source);
    if (f.kind === "refused") {
      const b = this.o.history.blockOf(q.source);
      const status = b && b.ip === f.ip && b.host === q.host ? b.status : 403;
      return new SourceRefused(name, `HTTP ${status}`, f.ip);
    }
    return new SourceLimited(name, f.until, f.ip);
  }
}

/**
 * Asks `usesProxy` before every call: the pool for the proxied calls of a source, home for the rest. A proxied call never
 * goes out from home, whatever the pool says (empty, all faulty): the pool stops it. The report of a call goes to the gate that
 * gave its exit, so switching the proxy of a source while a call runs only takes effect from the next call.
 */
export class RoutingGate implements SourceGate {
  private readonly owner = new WeakMap<Exit, SourceGate>();

  constructor(private readonly o: { home: SourceGate; pool: SourceGate; usesProxy: (source: string, use: ProxyUse) => boolean }) {}

  private gateOf(source: string, use: ProxyUse): SourceGate {
    return this.o.usesProxy(source, use) ? this.o.pool : this.o.home;
  }

  next(q: GateQuery): GateStep {
    const g = this.gateOf(q.source, q.use);
    const step = g.next(q);
    if (step.kind === "go") this.owner.set(step.exit, g);
    return step;
  }

  report(q: GateQuery, exit: Exit, startedAt: number, r: CallResult): Promise<void> {
    // Not deleted: the home exit is one object shared by every call (a pool's exits are new each call; a WeakMap forgets them).
    const g = this.owner.get(exit) ?? this.gateOf(q.source, q.use);
    return g.report(q, exit, startedAt, r);
  }

  resumeEarly(source: string, use?: ProxyUse): void {
    const uses: ProxyUse[] = use ? [use] : ["toc", "chapters"];
    for (const g of new Set(uses.map((u) => this.gateOf(source, u)))) g.resumeEarly(source);
  }

  changed(): Promise<void> {
    return Promise.race([this.o.home.changed(), this.o.pool.changed()]);
  }

  touch(): void {
    this.o.home.touch();
    this.o.pool.touch();
  }
}

const NETWORK_TEXT: Record<FaultKind, string> = {
  connect: "không kết nối được",
  timeout: "quá giờ, không trả lời",
  cert: "sai chứng chỉ",
  limited: "HTTP 429",
  refused: "HTTP 403",
  auth: "sai tài khoản proxy",
};
