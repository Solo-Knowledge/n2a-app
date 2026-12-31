// The fake world of the load simulation (plan 2026-12-31-proxy-nguon-truyen, Task 13): a virtual clock with its own
// event queue (no real timer, no socket), a story site that blocks by a sliding window, and proxies that answer, die,
// time out or fail their certificate. The numbers of `TRUYENHH` come from the user's log; they are not the site's rules.
import type { CheckResult } from "../check";
import type { ProxyLine } from "../parse";
import { TunnelError } from "../transport";

export type SiteModel =
  | { kind: "window"; calls: number; windowMs: number; penaltiesMs: number[]; perSource?: boolean } // penalty grows with each block of an IP
  | { kind: "refuse"; status: 403 };
export type SimProxy = { ip: string; ms: number; state: "ok" | "dead" | "slow" | "bad-cert" | "auth"; diesAt?: number };
/** One call that reached a proxy (or home). `status` null: no answer. `retry`: the same request already went out through this IP. */
export type SimCall = { at: number; ip: string; status: number | null; retry: boolean; url: string };

const SEC = 1000;
const MIN = 60 * SEC;
export const SITE_HOST = "truyen.sim.test";
/** How long the site takes to answer. */
export const SITE_ANSWER_MS = 300;
/** A proxy that does not answer: the call gives up after this. */
const TIMEOUT_MS = 30 * SEC;
const CHECK_TIMEOUT_MS = 8 * SEC;
const CHECK_AT_ONCE = 20;
export const HOME_CALL_IP = "home";

/** 20 calls in 60 s per IP, answers in 300 ms, penalties 60, 120, 240, 480 s with Retry-After. */
export const TRUYENHH: SiteModel = { kind: "window", calls: 20, windowMs: 60 * SEC, penaltiesMs: [60 * SEC, 120 * SEC, 240 * SEC, 480 * SEC] };

/** 40 lines: 10 alive behind 7 exit IPs, 2 with a bad certificate, the rest dead or timing out. */
export const FREE_LIST: SimProxy[] = (() => {
  const alive: SimProxy[] = [
    ...["1", "2", "3"].flatMap((k) => [0, 1].map((j) => ({ ip: `10.0.0.${k}`, ms: 150 + 40 * j, state: "ok" as const }))),
    ...["4", "5", "6", "7"].map((k, j) => ({ ip: `10.0.0.${k}`, ms: 200 + 100 * j, state: "ok" as const })),
  ];
  const cert: SimProxy[] = [0, 1].map((j) => ({ ip: `10.0.1.${j + 1}`, ms: 300, state: "bad-cert" }));
  const rest: SimProxy[] = Array.from({ length: 28 }, (_, j) => ({ ip: `10.0.2.${j + 1}`, ms: 500, state: j % 2 === 0 ? "dead" : "slow" }));
  // Interleaved so the live lines are spread through the list, as in a list copied from a free site.
  const out: SimProxy[] = [];
  const bad = [...cert, ...rest];
  for (let i = 0; out.length < 40; i++) {
    if (i < alive.length) out.push(alive[i]!);
    out.push(...bad.splice(0, 3));
  }
  return out;
})();

/** mulberry32: a small seeded PRNG, [0, 1). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ev = { at: number; seq: number; fire: () => void; dead: boolean };
type Gate = { recent: number[]; penaltyUntil: number; blocks: number };

const abortError = () => Object.assign(new Error("Aborted"), { name: "AbortError" });

function reply(status: number, retryAfterS?: number): Response {
  const headers = new Headers(retryAfterS === undefined ? {} : { "retry-after": String(retryAfterS) });
  // Not a real Response: its body would be read through streams; this one settles in microtasks only.
  return { status, headers, body: null, text: async () => (status === 200 ? "<p>Đoạn giả.</p>" : "") } as unknown as Response;
}

export class World {
  t: number;
  readonly start: number;
  readonly calls: SimCall[] = [];
  /** Highest number of calls to the site in flight at once. */
  maxInFlight = 0;
  private inFlight = 0;
  private queue: Ev[] = [];
  private seq = 0;
  private readonly gates = new Map<string, Gate>();
  private readonly tried = new Map<string, Set<string>>();
  private readonly jitter: () => number;

  constructor(
    private readonly o: { site: SiteModel; proxies: SimProxy[]; offline?: [from: number, to: number]; seed?: number; start: number },
  ) {
    this.t = o.start;
    this.start = o.start;
    const r = o.seed === undefined ? null : prng(o.seed);
    this.jitter = r ? () => 0.8 + 0.4 * r() : () => 1;
  }

  readonly now = (): number => this.t;

  /** Resolves at `now + ms` of the virtual clock; an abort drops the event and rejects. */
  readonly sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(abortError());
      const onAbort = () => {
        ev.dead = true;
        reject(abortError());
      };
      const ev = this.schedule(Math.max(0, ms), () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      });
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  private schedule(ms: number, fire: () => void): Ev {
    const ev: Ev = { at: this.t + ms, seq: this.seq++, fire, dead: false };
    const q = this.queue;
    let lo = 0;
    let hi = q.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const m = q[mid]!;
      if (m.at < ev.at || (m.at === ev.at && m.seq < ev.seq)) lo = mid + 1;
      else hi = mid;
    }
    q.splice(lo, 0, ev);
    return ev;
  }

  /**
   * Runs the event queue until `p` settles: lets every microtask run (one `setImmediate`), then moves the clock to the
   * next event. Nothing left to wait for while `p` is pending is a hang and throws, so does a loop that never moves on
   * (over `maxEvents` events, or past `maxMs` of virtual time).
   */
  async drive<T>(p: Promise<T>, maxMs = 2 * 24 * 60 * MIN, maxEvents = 200_000): Promise<T> {
    let settled = false;
    p.then(
      () => (settled = true),
      () => (settled = true),
    );
    const limit = this.t + maxMs;
    let sameTime = 0;
    for (let n = 0; ; n++) {
      await new Promise<void>((r) => setImmediate(r));
      if (settled) return p;
      let ev = this.queue.shift();
      while (ev?.dead) ev = this.queue.shift();
      if (!ev) throw new Error(`Mô phỏng đứng im lúc +${this.minutes().toFixed(2)} phút: không còn gì để chờ.`);
      if (ev.at > limit) throw new Error(`Mô phỏng chạy quá ${maxMs / MIN} phút giả.`);
      if (n > maxEvents) throw new Error(`Mô phỏng quá ${maxEvents} sự kiện, có thể đang lặp không dừng.`);
      sameTime = ev.at === this.t ? sameTime + 1 : 0;
      if (sameTime > 10_000) throw new Error(`Mô phỏng quay vòng tại chỗ lúc +${this.minutes().toFixed(2)} phút.`);
      this.t = Math.max(this.t, ev.at);
      ev.fire();
    }
  }

  minutes(): number {
    return (this.t - this.start) / MIN;
  }

  offlineAt(t: number): boolean {
    const w = this.o.offline;
    return w !== undefined && t - this.start >= w[0] && t - this.start < w[1];
  }

  /** A new request of `url` starts: none of its IPs has been used yet. */
  beginRequest(url: string): void {
    this.tried.set(url, new Set());
  }

  proxyOf(line: ProxyLine): SimProxy {
    const i = Number(/^p(\d+)\./.exec(line.host)?.[1]);
    const p = this.o.proxies[i];
    if (!p) throw new Error(`Không có proxy giả ${line.host}`);
    return p;
  }

  private stateOf(p: SimProxy, t: number): SimProxy["state"] {
    return p.diesAt !== undefined && t - this.start >= p.diesAt ? "dead" : p.state;
  }

  /** The site's answer to a call from `ip` arriving at `t`. */
  private answer(ip: string, t: number): { status: number; retryAfterS?: number } {
    const site = this.o.site;
    if (site.kind === "refuse") return { status: site.status };
    const key = site.perSource ? "*" : ip;
    let g = this.gates.get(key);
    if (!g) this.gates.set(key, (g = { recent: [], penaltyUntil: 0, blocks: 0 }));
    if (t < g.penaltyUntil) return { status: 429, retryAfterS: Math.ceil((g.penaltyUntil - t) / SEC) };
    g.recent = g.recent.filter((x) => x > t - site.windowMs);
    g.recent.push(t);
    if (g.recent.length <= site.calls) return { status: 200 };
    const penalty = site.penaltiesMs[Math.min(g.blocks, site.penaltiesMs.length - 1)]!;
    g.blocks++;
    g.penaltyUntil = t + penalty;
    return { status: 429, retryAfterS: Math.ceil(penalty / SEC) };
  }

  /** The `fetch` of a tunnel through `p`. */
  tunnelFetch(p: SimProxy): typeof fetch {
    return this.callFetch(p.ip, (t) => {
      if (this.offlineAt(t)) return { ms: SEC, fail: "connect" };
      const ms = p.ms * this.jitter();
      switch (this.stateOf(p, t)) {
        case "ok":
          return { ms: ms + SITE_ANSWER_MS };
        case "dead":
          return { ms: SEC, fail: "connect" };
        case "slow":
          return { ms: TIMEOUT_MS, fail: "timeout" };
        case "bad-cert":
          return { ms, fail: "cert" };
        case "auth":
          return { ms, fail: "auth" };
      }
    });
  }

  /** This machine's own fetch: every call is logged as `home`. */
  homeFetch(): typeof fetch {
    return this.callFetch(HOME_CALL_IP, (t) => (this.offlineAt(t) ? { ms: SEC, fail: "connect" } : { ms: 50 + SITE_ANSWER_MS }));
  }

  private callFetch(ip: string, how: (t: number) => { ms: number; fail?: "connect" | "timeout" | "cert" | "auth" }): typeof fetch {
    return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      const t0 = this.t;
      const tried = this.tried.get(url) ?? new Set<string>();
      this.tried.set(url, tried);
      const call: SimCall = { at: t0, ip, status: null, retry: tried.has(ip), url };
      tried.add(ip);
      this.calls.push(call);
      const site = new URL(url).host === SITE_HOST;
      if (site) this.maxInFlight = Math.max(this.maxInFlight, ++this.inFlight);
      try {
        const h = how(t0);
        // The site sees the call as it arrives; the answer comes back after the proxy and the site took their time.
        const a = h.fail || !site ? null : this.answer(ip, t0);
        await this.sleep(h.ms, init?.signal ?? undefined);
        if (h.fail) throw new TypeError("fetch failed", { cause: new TunnelError(h.fail, `giả: ${h.fail}`) });
        call.status = a ? a.status : 404;
        return reply(call.status, a?.retryAfterS);
      } finally {
        if (site) this.inFlight--;
      }
    }) as typeof fetch;
  }

  /** `checkProxies` of the fake world: the home check, then 20 lines at a time, each batch as long as its slowest line. */
  readonly checkProxies = async (
    lines: ProxyLine[],
    o: { signal?: AbortSignal; onResult: (id: string, r: CheckResult) => void },
  ): Promise<{ offline: boolean }> => {
    await this.sleep(200, o.signal);
    if (this.offlineAt(this.t)) return { offline: true };
    for (let i = 0; i < lines.length; i += CHECK_AT_ONCE) {
      const batch = lines.slice(i, i + CHECK_AT_ONCE).map((l) => ({ l, p: this.proxyOf(l) }));
      const ms = Math.max(
        ...batch.map(({ p }) => {
          const s = this.stateOf(p, this.t);
          return s === "slow" ? CHECK_TIMEOUT_MS : s === "dead" ? SEC : 2 * p.ms;
        }),
      );
      await this.sleep(ms, o.signal);
      if (this.offlineAt(this.t)) return { offline: true };
      const at = this.t;
      for (const { l, p } of batch) {
        const s = this.stateOf(p, at);
        const r: CheckResult =
          s === "ok"
            ? { ok: true, ip: p.ip, country: "VN", ms: p.ms, at }
            : { ok: false, kind: s === "dead" ? "connect" : s === "slow" ? "timeout" : s === "bad-cert" ? "cert" : "auth", at };
        o.onResult(l.id, r);
      }
    }
    return { offline: false };
  };

  /** `homeIp` of the fake world: null while offline. */
  readonly homeIp = async (o: { signal?: AbortSignal } = {}): Promise<string | null> => {
    await this.sleep(200, o.signal);
    return this.offlineAt(this.t) ? null : "203.0.113.1";
  };
}
