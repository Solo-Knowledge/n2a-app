// Polite HTTP client for story sources: one request at a time per host, spaced apart, robots.txt honoured,
// backs off on 429/5xx (two retries, outside the lane). Specs phase 6a and dieu-khien-tai-truyen.
import { InputError } from "../text/loader";
import { SourceLimited, SourceNotFound, SourceRefused, SourceTransient } from "./errors";
import { parseRobots } from "./robots";
import type { Priority, SourceWait } from "./types";

type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;
type ReqOpts = { signal?: AbortSignal; priority: Priority; onWait?: (w: SourceWait) => void };
type Stage = "robots" | "page";
type RunState = { url: string; hops: number; stage: Stage };

/** A failed pass worth another go (after the lane is given back). `err` is a ready error (network); otherwise built from status. */
class Retry {
  constructor(
    readonly stage: Stage,
    readonly status: number | null,
    readonly afterMs: number | undefined,
    readonly detail: string,
    readonly err?: SourceTransient,
  ) {}
}

export type PoliteClientOptions = {
  userAgent: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: Sleep;
  minGapMs?: number;
  timeoutMs?: number;
  networkBackoffMs?: number[];
  limitBackoffMs?: number[];
  sourceName?: (host: string) => string;
};

const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RETRY_AFTER_MS = 120_000;
const INTERACTIVE_MAX_WAIT_MS = 10_000;
const MAX_REDIRECTS = 5;
const LOGIN_PATH = /dang-nhap|login/i;

const abortError = () => Object.assign(new Error("Aborted"), { name: "AbortError" });
const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

const defaultSleep: Sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

type Waiter = { priority: Priority; go: () => void };
/**
 * `restUntil`: the end of the last Retry-After; until then an interactive request fails at once. `holdUntil`: the same
 * time while a wait is worth it (at most `MAX_RETRY_AFTER_MS`); background requests wait for it. A background request
 * that gives up clears it: from then on the source is stopped, and only the user ("Tiếp tục") sends again.
 */
type Lane = { busy: boolean; queue: Waiter[]; lastEnd: number | undefined; restUntil?: number; holdUntil?: number; robots?: { at: number; allowed: (p: string) => boolean } };

export class PoliteClient {
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: Sleep;
  private readonly minGap: number;
  private readonly timeoutMs: number;
  private readonly networkBackoff: number[];
  private readonly limitBackoff: number[];
  private readonly userAgent: string;
  private readonly nameOf: (host: string) => string;
  private readonly lanes = new Map<string, Lane>();

  constructor(o: PoliteClientOptions) {
    this.userAgent = o.userAgent;
    this.fetchFn = o.fetch ?? fetch;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? defaultSleep;
    this.minGap = o.minGapMs ?? 1000;
    this.timeoutMs = o.timeoutMs ?? 30_000;
    this.networkBackoff = o.networkBackoffMs ?? [5000, 15000];
    this.limitBackoff = o.limitBackoffMs ?? [30000, 60000];
    this.nameOf = o.sourceName ?? ((h) => h);
  }

  /**
   * `ignoreRobots` skips the robots.txt check for this one request only (never for a redirect hop); the gap, the
   * User-Agent and every other rule still apply.
   */
  async getText(url: string, o: ReqOpts & { ignoreRobots?: true }): Promise<{ url: string; status: number; text: string }> {
    const r = await this.get(url, o, (res) => res.text(), o.ignoreRobots === true);
    return { url: r.url, status: r.status, text: r.value };
  }

  /**
   * The body as bytes. `accept` sees the content-type and `maxBytes` the size BEFORE the body is buffered: a wrong
   * type or a body over the limit (by Content-Length, or counted while streaming) is cancelled and refused (InputError).
   */
  async getBytes(
    url: string,
    o: ReqOpts & { maxBytes?: number; accept?: (contentType: string) => boolean },
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const r = await this.get(url, o, async (res): Promise<{ bytes: Uint8Array } | { refused: string }> => {
      const refuse = async (why: string) => {
        await res.body?.cancel().catch(() => undefined);
        return { refused: why };
      };
      if (o.accept && !o.accept(res.headers.get("content-type") ?? "")) return refuse("Địa chỉ đó không phải loại tệp được nhận.");
      const max = o.maxBytes;
      if (max === undefined) return { bytes: new Uint8Array(await res.arrayBuffer()) };
      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > max) return refuse(`Tệp quá lớn (tối đa ${max} byte).`);
      const reader = res.body?.getReader();
      if (!reader) return { bytes: new Uint8Array() };
      const parts: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) {
          await reader.cancel().catch(() => undefined);
          return { refused: `Tệp quá lớn (tối đa ${max} byte).` };
        }
        parts.push(value);
      }
      const bytes = new Uint8Array(total);
      let at = 0;
      for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
      }
      return { bytes };
    });
    if ("refused" in r.value) throw new InputError(r.value.refused);
    return { bytes: r.value.bytes, contentType: r.contentType };
  }

  private lane(host: string): Lane {
    let l = this.lanes.get(host);
    if (!l) this.lanes.set(host, (l = { busy: false, queue: [], lastEnd: undefined }));
    return l;
  }

  private acquire(lane: Lane, priority: Priority, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (!lane.busy) {
      lane.busy = true;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const w: Waiter = {
        priority,
        go: () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        },
      };
      const onAbort = () => {
        const i = lane.queue.indexOf(w);
        if (i >= 0) lane.queue.splice(i, 1);
        reject(abortError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      lane.queue.push(w);
    });
  }

  private release(lane: Lane): void {
    const i = lane.queue.findIndex((w) => w.priority === "interactive");
    const next = lane.queue.splice(i >= 0 ? i : 0, 1)[0];
    if (next) next.go();
    else lane.busy = false;
  }

  private async get<T>(
    url: string,
    o: ReqOpts,
    read: (res: Response) => Promise<T>,
    ignoreRobots = false,
  ): Promise<{ url: string; status: number; value: T; contentType: string }> {
    const host = new URL(url).host;
    const lane = this.lane(host);
    const name = this.nameOf(host);
    const state: RunState = { url, hops: 0, stage: "page" };
    const tries = { robots: 0, page: 0 };
    for (;;) {
      if (o.priority === "interactive" && lane.restUntil !== undefined && this.now() < lane.restUntil) throw new SourceLimited(name, lane.restUntil);
      // A background request made again after its run was cut (another story paused) still waits what the site asked.
      while (lane.holdUntil !== undefined && this.now() < lane.holdUntil) {
        o.onWait?.({ attempt: Math.min(tries.robots + tries.page + 1, 2) as 1 | 2, until: lane.holdUntil, status: 429 });
        await this.sleep(lane.holdUntil - this.now(), o.signal);
      }
      await this.acquire(lane, o.priority, o.signal);
      let again: Retry;
      try {
        return await this.run(lane, state, o.signal, read, ignoreRobots);
      } catch (e) {
        if (!(e instanceof Retry)) throw e;
        again = e;
      } finally {
        this.release(lane);
      }
      const limited = again.status === 429;
      const seq = limited ? this.limitBackoff : this.networkBackoff;
      const n = tries[again.stage];
      const fail = (retryAt: number | null) => {
        if (o.priority === "background") lane.holdUntil = undefined;
        return again.err ?? (limited ? new SourceLimited(name, retryAt) : new SourceTransient(name, again.detail, again.status));
      };
      const askedAt = again.afterMs === undefined ? null : this.now() + again.afterMs;
      if (limited && again.afterMs !== undefined) {
        lane.restUntil = this.now() + again.afterMs;
        if (again.afterMs <= MAX_RETRY_AFTER_MS) lane.holdUntil = lane.restUntil;
      }
      if (n >= seq.length || (again.afterMs ?? 0) > MAX_RETRY_AFTER_MS) throw fail(askedAt);
      const wait = again.afterMs ?? seq[n]!;
      if (limited && o.priority === "interactive" && wait > INTERACTIVE_MAX_WAIT_MS) throw fail(askedAt);
      tries[again.stage]++;
      o.onWait?.({ attempt: (n + 1) as 1 | 2, until: this.now() + wait, status: again.status });
      await this.sleep(wait, o.signal);
    }
  }

  /** One HTTP exchange; a network error or timeout becomes a Retry of `stage`. Never retries an abort. */
  private async exchange<T>(
    lane: Lane,
    stage: Stage,
    url: string,
    signal: AbortSignal | undefined,
    read: (res: Response) => Promise<T>,
  ): Promise<{ res: Response; value: T | undefined }> {
    try {
      return await this.exchangeOnce(lane, url, signal, read);
    } catch (e) {
      if (e instanceof SourceTransient && !signal?.aborted) throw new Retry(stage, null, undefined, "", e);
      throw e;
    }
  }

  /** One HTTP try inside a held lane: waits for the gap, applies the timeout, stamps the end time. */
  private async exchangeOnce<T>(
    lane: Lane,
    url: string,
    signal: AbortSignal | undefined,
    read: (res: Response) => Promise<T>,
  ): Promise<{ res: Response; value: T | undefined }> {
    if (lane.lastEnd !== undefined) {
      const wait = lane.lastEnd + this.minGap - this.now();
      if (wait > 0) await this.sleep(wait, signal);
    }
    if (signal?.aborted) throw abortError();
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, this.timeoutMs);
    try {
      const res = await this.fetchFn(url, {
        redirect: "manual",
        headers: { "User-Agent": this.userAgent },
        signal: ctl.signal,
      });
      const isRedirect = res.status >= 300 && res.status < 400;
      const ok = res.status >= 200 && res.status < 300;
      const value = ok && !isRedirect ? await read(res) : undefined;
      if (!ok) await res.body?.cancel().catch(() => undefined);
      return { res, value };
    } catch (e) {
      if (timedOut) throw new SourceTransient(this.nameOf(new URL(url).host), `quá ${Math.round(this.timeoutMs / 1000)} giây không trả lời`);
      if (signal?.aborted || isAbort(e)) throw e;
      const why = e instanceof Error ? e.message : String(e);
      throw new SourceTransient(this.nameOf(new URL(url).host), `lỗi mạng: ${why}`);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      lane.lastEnd = this.now();
    }
  }

  private async allowed(lane: Lane, u: URL, signal: AbortSignal | undefined): Promise<boolean> {
    if (!lane.robots || this.now() - lane.robots.at >= ROBOTS_TTL_MS) {
      const at = this.now();
      const name = this.nameOf(u.host);
      let allowedFn: (p: string) => boolean = () => true;
      const { res, value } = await this.exchange(lane, "robots", `${u.origin}/robots.txt`, signal, (r) => r.text());
      const s = res.status;
      if (s >= 200 && s < 300) allowedFn = parseRobots(value ?? "", "n2a");
      else if (s === 401 || s === 403) throw new SourceRefused(name, `robots.txt: HTTP ${s}`);
      else if (s === 429 || s >= 500) throw new Retry("robots", s, retryAfterMs(res.headers.get("retry-after"), this.now()), `robots.txt: HTTP ${s}`);
      // 404 and other 4xx: no rules, nothing forbidden
      lane.robots = { at, allowed: allowedFn };
    }
    return lane.robots.allowed(u.pathname + u.search);
  }

  /** One pass inside a held lane: robots.txt when needed, then the page and its redirects. Throws Retry when it is worth another go. */
  private async run<T>(
    lane: Lane,
    st: RunState,
    signal: AbortSignal | undefined,
    read: (res: Response) => Promise<T>,
    ignoreRobots: boolean,
  ): Promise<{ url: string; status: number; value: T; contentType: string }> {
    const host = new URL(st.url).host;
    const name = this.nameOf(host);
    for (;;) {
      const u = new URL(st.url);
      st.stage = "robots";
      if (!(ignoreRobots && st.hops === 0) && !(await this.allowed(lane, u, signal))) throw new SourceRefused(name, "robots.txt không cho phép");
      st.stage = "page";
      const { res, value } = await this.exchange(lane, "page", st.url, signal, read);
      const s = res.status;
      if (s >= 300 && s < 400) {
        const loc = res.headers.get("location");
        if (!loc || ++st.hops > MAX_REDIRECTS) throw new SourceTransient(name, "chuyển hướng bất thường");
        const next = new URL(loc, st.url);
        if (next.host !== host) throw new SourceRefused(name, `chuyển sang ${next.host}`);
        if (LOGIN_PATH.test(next.pathname)) throw new SourceRefused(name, "đòi đăng nhập");
        st.url = next.href;
        continue;
      }
      if (s >= 200 && s < 300) {
        return { url: st.url, status: s, value: value as T, contentType: res.headers.get("content-type") ?? "" };
      }
      if (s === 404) throw new SourceNotFound(name, "HTTP 404");
      if (s === 401 || s === 403) throw new SourceRefused(name, `HTTP ${s}`);
      if (s === 429 || s >= 500) throw new Retry("page", s, retryAfterMs(res.headers.get("retry-after"), this.now()), `HTTP ${s}`);
      throw new SourceRefused(name, `HTTP ${s}`);
    }
  }
}

/** Seconds, or an HTTP date; garbage and negative numbers count as absent. Not capped: the caller decides. */
function retryAfterMs(h: string | null, now: number): number | undefined {
  if (!h) return undefined;
  const t = h.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t) * 1000;
  if (/^-?\d/.test(t) && !Number.isNaN(Number(t))) return undefined;
  if (!/\b\d{4}\b/.test(t) || !/\d{1,2}:\d{2}:\d{2}/.test(t)) return undefined;
  const at = Date.parse(t);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}
