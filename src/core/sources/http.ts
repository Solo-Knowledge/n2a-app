// Polite HTTP client for story sources: one request at a time per host, robots.txt honoured, and before every call
// (robots.txt and each redirect hop included) the gate says which IP goes out and whether it may go now, under the
// source's limit. A failed call is tried again at once (the limit's pace, no Retry-After wait, no backoff); the gate
// stops the request once its IP is faulty. Specs phase 6a, dieu-khien-tai-truyen and 2026-12-31-proxy-nguon-truyen.
import { InputError } from "../text/loader";
import type { ProxyUse } from "./config";
import { SourceBusy, SourceNotFound, SourceRefused, SourceTransient } from "./errors";
import type { Exit, GateQuery, SourceGate } from "./gate";
import type { FaultKind } from "./history";
import { parseRobots } from "./robots";
import type { Priority, SourceWait } from "./types";

type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;
type ReqOpts = { signal?: AbortSignal; priority: Priority; onWait?: (w: SourceWait) => void };
type TextResult = { url: string; status: number; text: string };
type BytesOpts = ReqOpts & { maxBytes?: number; accept?: (contentType: string) => boolean };

/** What a source sees: the client bound to that source, so every call is counted under its limit. */
export type SourceHttp = {
  /**
   * `ignoreRobots` skips the robots.txt check for this one request only (never for a redirect hop); the limit, the
   * User-Agent and every other rule still apply.
   */
  getText(url: string, o: ReqOpts & { ignoreRobots?: true }): Promise<TextResult>;
  /**
   * The body as bytes. `accept` sees the content-type and `maxBytes` the size BEFORE the body is buffered: a wrong
   * type or a body over the limit (by Content-Length, or counted while streaming) is cancelled and refused (InputError).
   */
  getBytes(url: string, o: BytesOpts): Promise<{ bytes: Uint8Array; contentType: string }>;
  /** The same client for calls of another use: which of them go through the proxies is the user's choice. */
  as(use: ProxyUse): SourceHttp;
};

export type PoliteClientOptions = {
  userAgent: string;
  gate: SourceGate;
  /** Display name of a source id, for error messages. */
  nameOf: (sourceId: string) => string;
  now?: () => number;
  sleep?: Sleep;
  timeoutMs?: number;
};

const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;
/** A wait up to this long keeps the lane (the next call of the site is that close anyway). */
const HOLD_LANE_MS = 1000;
const INTERACTIVE_MAX_WAIT_MS = 10_000;
const SERVER_ERRORS_MAX = 3;
const MAX_REDIRECTS = 5;
const ORDER: readonly Priority[] = ["interactive", "background", "cover"];
const LIMITED_DEFAULT_MS = 10 * 60 * 1000;
const LOGIN_PATH = /dang-nhap|login/i;
const CERT_CODES = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|ERR_TLS/i;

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

/** connect / timeout / cert, from a fetch error. A transport may set `faultKind` itself (a proxy asking for a login: auth). */
function faultKindOf(e: unknown): FaultKind {
  const own = (e as { faultKind?: unknown } | null)?.faultKind;
  if (own === "connect" || own === "timeout" || own === "cert" || own === "auth") return own;
  for (let x: unknown = e, i = 0; x && i < 5; x = (x as { cause?: unknown }).cause, i++) {
    const code = (x as { code?: unknown }).code;
    if (typeof code === "string" && CERT_CODES.test(code)) return "cert";
  }
  return "connect";
}

type Waiter = { priority: Priority; go: () => void };
type Lane = { busy: boolean; queue: Waiter[]; robots?: { at: number; allowed: (p: string) => boolean } };
/** Whose call it is and what for: the gate picks the limit and the way out by it. */
type Caller = { source: string; use: ProxyUse };
/** One request: its caller, whether it holds the lane of its host now. */
type Req = Caller & { host: string; lane: Lane; held: boolean; o: ReqOpts };
type Exchange<T> = { res: Response; value: T | undefined };
/** A call that got no answer: the network, a timeout, a certificate (or, through a proxy, its login). */
class CallFailed {
  constructor(readonly kind: FaultKind) {}
}

export class PoliteClient {
  private readonly gate: SourceGate;
  private readonly now: () => number;
  private readonly sleep: Sleep;
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly nameOf: (sourceId: string) => string;
  private readonly lanes = new Map<string, Lane>();

  constructor(o: PoliteClientOptions) {
    this.userAgent = o.userAgent;
    this.gate = o.gate;
    this.nameOf = o.nameOf;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? defaultSleep;
    this.timeoutMs = o.timeoutMs ?? 30_000;
  }

  /** Calls are counted as Discover's (a cover, a story page) until `as` says otherwise. */
  forSource(sourceId: string, use: ProxyUse = "discover"): SourceHttp {
    const by: Caller = { source: sourceId, use };
    return {
      getText: (url, o) => this.getText(by, url, o),
      getBytes: (url, o) => this.getBytes(by, url, o),
      as: (u) => this.forSource(sourceId, u),
    };
  }

  private async getText(by: Caller, url: string, o: ReqOpts & { ignoreRobots?: true }): Promise<TextResult> {
    const r = await this.get(by, url, o, (res) => res.text(), o.ignoreRobots === true);
    return { url: r.url, status: r.status, text: r.value };
  }

  private async getBytes(by: Caller, url: string, o: BytesOpts): Promise<{ bytes: Uint8Array; contentType: string }> {
    const r = await this.get(by, url, o, async (res): Promise<{ bytes: Uint8Array } | { refused: string }> => {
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
    if (!l) this.lanes.set(host, (l = { busy: false, queue: [] }));
    return l;
  }

  private async hold(req: Req): Promise<void> {
    if (req.held) return;
    const { lane, o } = req;
    if (o.signal?.aborted) throw abortError();
    if (!lane.busy) lane.busy = true;
    else {
      await new Promise<void>((resolve, reject) => {
        const w: Waiter = {
          priority: o.priority,
          go: () => {
            o.signal?.removeEventListener("abort", onAbort);
            resolve();
          },
        };
        const onAbort = () => {
          const i = lane.queue.indexOf(w);
          if (i >= 0) lane.queue.splice(i, 1);
          reject(abortError());
        };
        o.signal?.addEventListener("abort", onAbort, { once: true });
        lane.queue.push(w);
      });
    }
    req.held = true;
  }

  private release(req: Req): void {
    if (!req.held) return;
    req.held = false;
    const { lane } = req;
    // The first waiter of the most urgent kind.
    const i = ORDER.map((p) => lane.queue.findIndex((w) => w.priority === p)).find((x) => x >= 0) ?? 0;
    const next = lane.queue.splice(i, 1)[0];
    if (next) next.go();
    else lane.busy = false;
  }

  private async get<T>(
    by: Caller,
    url: string,
    o: ReqOpts,
    read: (res: Response) => Promise<T>,
    ignoreRobots = false,
  ): Promise<{ url: string; status: number; value: T; contentType: string }> {
    const host = new URL(url).host;
    const req: Req = { ...by, host, lane: this.lane(host), held: false, o };
    const name = this.nameOf(by.source);
    let at = url;
    try {
      for (let hops = 0; ; ) {
        const u = new URL(at);
        if (!(ignoreRobots && hops === 0) && !(await this.allowed(req, u))) throw new SourceRefused(name, "robots.txt không cho phép");
        const { res, value } = await this.call(req, at, read);
        const s = res.status;
        if (s >= 300 && s < 400) {
          const loc = res.headers.get("location");
          if (!loc || ++hops > MAX_REDIRECTS) throw new SourceTransient(name, "chuyển hướng bất thường");
          const next = new URL(loc, at);
          if (next.host !== host) throw new SourceRefused(name, `chuyển sang ${next.host}`);
          if (LOGIN_PATH.test(next.pathname)) throw new SourceRefused(name, "đòi đăng nhập");
          at = next.href;
          continue;
        }
        if (s >= 200 && s < 300) return { url: at, status: s, value: value as T, contentType: res.headers.get("content-type") ?? "" };
        if (s === 404) throw new SourceNotFound(name, "HTTP 404");
        throw new SourceRefused(name, `HTTP ${s}`);
      }
    } finally {
      this.release(req);
    }
  }

  private async allowed(req: Req, u: URL): Promise<boolean> {
    const { lane } = req;
    if (!lane.robots || this.now() - lane.robots.at >= ROBOTS_TTL_MS) {
      const at = this.now();
      const { res, value } = await this.call(req, `${u.origin}/robots.txt`, (r) => r.text());
      const s = res.status;
      // 404, other 4xx and a redirect: no rules, nothing forbidden.
      lane.robots = { at, allowed: s >= 200 && s < 300 ? parseRobots(value ?? "", "n2a") : () => true };
    }
    return lane.robots.allowed(u.pathname + u.search);
  }

  /**
   * One url until it has an answer the caller handles (2xx, 3xx, 404, another 4xx): asks the gate before each call,
   * reports each result, tries again at once after a 429, 401/403 or a network error (the gate stops it once the IP is
   * faulty), and gives up on the third 5xx.
   */
  private async call<T>(req: Req, url: string, read: (res: Response) => Promise<T>): Promise<Exchange<T>> {
    const tried = new Set<string>();
    const q: GateQuery = { source: req.source, use: req.use, host: req.host, tried };
    const name = this.nameOf(req.source);
    let serverErrors = 0;
    let checkingSince: number | null = null;
    for (;;) {
      await this.hold(req);
      // Aborted before the call went out: nothing reached the site, so nothing goes to the history. Checked before
      // asking the gate, so every exit it gives out is reported.
      if (req.o.signal?.aborted) throw abortError();
      const step = this.gate.next(q);
      if (step.kind === "stop") throw step.error;
      if (step.kind === "wait") {
        if (step.why === "checking") checkingSince ??= this.now();
        else checkingSince = null;
        await this.waitStep(req, step.why, step.until, checkingSince);
        continue;
      }
      checkingSince = null;
      const exit = step.exit;
      tried.add(exit.ip);
      const startedAt = this.now();
      let out: Exchange<T>;
      try {
        out = await this.exchange(exit, url, req.o.signal, read);
      } catch (e) {
        if (e instanceof CallFailed) {
          await this.gate.report(q, exit, startedAt, { failed: e.kind });
          continue;
        }
        if (isAbort(e) || req.o.signal?.aborted) {
          await this.gate.report(q, exit, startedAt, { aborted: true });
          throw abortError();
        }
        // Refused by us while reading (a body over the limit): every exit given out is reported, never a fault.
        await this.gate.report(q, exit, startedAt, { aborted: true });
        throw e;
      }
      const s = out.res.status;
      const retryAt = s === 429 ? this.retryAt(out.res.headers.get("retry-after")) : null;
      await this.gate.report(q, exit, startedAt, { status: s, retryAt });
      if (s === 429 || s === 401 || s === 403) continue;
      if (s >= 500) {
        if (++serverErrors >= SERVER_ERRORS_MAX) throw new SourceTransient(name, `HTTP ${s}`, s);
        continue;
      }
      return out;
    }
  }

  /**
   * The gate says not yet. Up to 1 s: sleep holding the lane. Longer: give the lane back, tell `onWait`, and sleep
   * until then or until the gate changes (a raised limit). An interactive request or a cover never waits over 10 s: SourceBusy.
   */
  private async waitStep(req: Req, why: "limit" | "checking", until: number | null, checkingSince: number | null): Promise<void> {
    const { o } = req;
    const now = this.now();
    const left = until === null ? Infinity : until - now;
    if (left <= HOLD_LANE_MS) {
      await this.sleep(Math.max(0, left), o.signal);
      return;
    }
    this.release(req);
    const name = this.nameOf(req.source);
    let budget = Infinity;
    if (o.priority !== "background") {
      if (why === "limit" && left > INTERACTIVE_MAX_WAIT_MS) throw new SourceBusy(name, until);
      if (why === "checking") {
        budget = INTERACTIVE_MAX_WAIT_MS - (now - (checkingSince ?? now));
        if (budget <= 0) throw new SourceBusy(name, null);
      }
    }
    o.onWait?.(why === "limit" && until !== null ? { why: "limit", until } : { why: "checking" });
    await this.sleepOrChange(Math.min(left, budget), o.signal);
  }

  /** Sleeps `ms` (Infinity: until a change) or until the gate changes, whichever comes first; an abort rejects. */
  private async sleepOrChange(ms: number, signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted) throw abortError();
    const inner = new AbortController();
    const onAbort = () => inner.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const timer = Number.isFinite(ms) ? this.sleep(ms, inner.signal) : new Promise<void>((_, rej) => inner.signal.addEventListener("abort", () => rej(abortError()), { once: true }));
      const change = this.gate.changed();
      await Promise.race([timer, change]).finally(() => inner.abort());
    } catch (e) {
      if (signal?.aborted) throw abortError();
      if (!isAbort(e)) throw e;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
    if (signal?.aborted) throw abortError();
  }

  /** One HTTP exchange through `exit`. A network error or timeout throws CallFailed; a user abort is rethrown. */
  private async exchange<T>(exit: Exit, url: string, signal: AbortSignal | undefined, read: (res: Response) => Promise<T>): Promise<Exchange<T>> {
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
      const res = await exit.fetch(url, { redirect: "manual", headers: { "User-Agent": this.userAgent }, signal: ctl.signal });
      const isRedirect = res.status >= 300 && res.status < 400;
      const ok = res.status >= 200 && res.status < 300;
      const value = ok && !isRedirect ? await read(res) : undefined;
      if (!ok) await res.body?.cancel().catch(() => undefined);
      return { res, value };
    } catch (e) {
      if (timedOut) throw new CallFailed("timeout");
      if (signal?.aborted || isAbort(e)) throw e;
      if (e instanceof InputError) throw e;
      throw new CallFailed(faultKindOf(e));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  /** When a 429's IP may be used again: Retry-After (seconds or an HTTP date) when still ahead, else 10 minutes. */
  private retryAt(h: string | null): number {
    const now = this.now();
    const ms = retryAfterMs(h, now);
    // 0 or a date already past would free the IP at once and loop on 429: treat it as absent.
    return now + (ms !== undefined && ms > 0 ? ms : LIMITED_DEFAULT_MS);
  }
}

/** Seconds, or an HTTP date; garbage and negative numbers count as absent. */
function retryAfterMs(h: string | null, now: number): number | undefined {
  if (!h) return undefined;
  const t = h.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t) * 1000;
  if (/^-?\d/.test(t) && !Number.isNaN(Number(t))) return undefined;
  if (!/\b\d{4}\b/.test(t) || !/\d{1,2}:\d{2}:\d{2}/.test(t)) return undefined;
  const at = Date.parse(t);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}
