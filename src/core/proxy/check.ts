// Checking proxies (spec "Kiểm proxy"): each line fetches the IP check page through its tunnel, 20 at a time, at most
// 8 s each. It passes with a valid certificate, an exit IP, and an IP other than this machine's. Never calls a story site.
// The machine's own connection is checked first and again whenever a line fails like a dead network would: a dropped
// Wi-Fi must not mark the whole list faulty (Review Focus 5).
import type { FaultKind } from "../sources/history";
import { guardedFetch } from "../sources/net-guard";
import type { ProxyLine } from "./parse";
import { faultKindOf, openTunnel } from "./transport";

export type CheckResult =
  | { ok: true; ip: string; country: string; ms: number; at: number }
  | { ok: false; kind: FaultKind | "same-ip" | "bad-answer"; at: number };

export const CHECK_URL = "https://www.cloudflare.com/cdn-cgi/trace";
export const CHECK_TIMEOUT_MS = 8000;
export const CHECK_AT_ONCE = 20;

/** `ip=` and `loc=` of a trace page, or null when the page is something else. */
function readTrace(text: string): { ip: string; country: string } | null {
  const v = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq > 0) v.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  const ip = v.get("ip");
  const country = v.get("loc");
  return ip && country ? { ip, country } : null;
}

const abortError = () => new DOMException("Đã huỷ", "AbortError");
const limit = (ms: number, signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

/** This machine's IP as the check page sees it; null = offline (no answer, or not a trace page). Throws only when `signal` aborts. */
export async function homeIp(o: { url?: string; fetch?: typeof fetch; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<string | null> {
  const f = o.fetch ?? guardedFetch();
  try {
    const res = await f(o.url ?? CHECK_URL, { signal: limit(o.timeoutMs ?? CHECK_TIMEOUT_MS, o.signal), redirect: "manual" });
    const text = await res.text();
    return res.status === 200 ? (readTrace(text)?.ip ?? null) : null;
  } catch {
    if (o.signal?.aborted) throw abortError();
    return null;
  }
}

/** Results a dead home network would also give: confirmed only once home still answers. */
const NETWORK_LIKE: ReadonlySet<string> = new Set(["connect", "timeout", "cert", "bad-answer"]);

/**
 * Checks every line, `onResult` as each ends. `offline`: the home check failed, at the start (nothing was tested) or
 * after a line failed like a dead network (that line and every later one are not reported, the rest stops).
 * `timeoutMs` (default 8 s) exists for tests. Rejects with an AbortError when `signal` aborts.
 */
export async function checkProxies(
  lines: ProxyLine[],
  o: { url?: string; signal?: AbortSignal; timeoutMs?: number; onResult: (id: string, r: CheckResult) => void },
): Promise<{ offline: boolean }> {
  const url = o.url ?? CHECK_URL;
  const timeoutMs = o.timeoutMs ?? CHECK_TIMEOUT_MS;
  const home = await homeIp({ url, signal: o.signal, timeoutMs });
  if (home === null) return { offline: true };

  const stop = new AbortController();
  const signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal;
  let offline = false;
  // The last home re-check (monotonic start time). A failure reuses it only if it started at or after that failure:
  // an older answer says nothing about the network at the moment the line failed.
  let recheck: { startedAt: number; online: Promise<boolean> } | null = null;
  const stillOnline = (failedAt: number): Promise<boolean> => {
    if (!recheck || recheck.startedAt < failedAt) {
      recheck = { startedAt: performance.now(), online: homeIp({ url, signal, timeoutMs }).then((ip) => ip !== null, () => false) };
    }
    return recheck.online;
  };

  const checkOne = async (line: ProxyLine): Promise<void> => {
    const startedAt = performance.now();
    const tunnel = openTunnel(line);
    let r: CheckResult;
    let endedAt = 0; // when the answer or the failure came, before the tunnel is closed
    try {
      const res = await tunnel.fetch(url, { signal: limit(timeoutMs, signal), redirect: "manual" });
      const text = await res.text();
      const seen = res.status === 200 ? readTrace(text) : null;
      const at = Date.now();
      endedAt = performance.now();
      const ms = Math.round(endedAt - startedAt);
      if (!seen) r = { ok: false, kind: "bad-answer", at };
      else if (seen.ip === home) r = { ok: false, kind: "same-ip", at };
      else r = { ok: true, ip: seen.ip, country: seen.country, ms, at };
    } catch (e) {
      if (signal.aborted) return;
      endedAt = performance.now();
      r = { ok: false, kind: faultKindOf(e), at: Date.now() };
    } finally {
      await tunnel.close();
    }
    if (!r.ok && NETWORK_LIKE.has(r.kind) && !(await stillOnline(endedAt))) {
      offline = true;
      stop.abort();
      return;
    }
    if (!signal.aborted) o.onResult(line.id, r);
  };

  let next = 0;
  const worker = async () => {
    while (!signal.aborted && next < lines.length) await checkOne(lines[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(CHECK_AT_ONCE, lines.length) }, worker));
  if (o.signal?.aborted) throw abortError();
  return { offline };
}
