// One place for the REST calls of the cloud providers: sends the request and sorts failures into
// transient (worth retrying) and permanent, so each provider only builds its own request.
import { PermanentProviderError, TransientProviderError } from "./base";

/** A permanent failure that came with an HTTP status, so a caller can treat one status apart (404 of /models). */
export class HttpStatusError extends PermanentProviderError {
  override name = "HttpStatusError";
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type Fetch = typeof fetch;

const MAX_DETAIL = 200;
/** Total time for one request, body included. A hung socket then fails as transient instead of stalling the run. */
const DEFAULT_TIMEOUT_MS = 120_000;

/** Connection errors raised before the request left the machine: nothing was sent, so nothing was billed. */
const NEVER_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

/** A secret shorter than this is not replaced: it would mangle ordinary words. */
const MIN_SECRET = 4;

/**
 * Hides keys and passwords in text that may reach a toast, the database or a file: every known `secret`, any `user:pass@` before
 * a host, and any `Bearer <token>`. A gateway that echoes the request, or a `fetch` error that names the URL, then leaks nothing.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s.length < MIN_SECRET) continue;
    for (const form of new Set([s, encodeURIComponent(s)])) out = out.split(form).join("***");
  }
  return out
    // a password may itself hold "@" or "/": take everything up to the last "@" of the word
    .replace(/:\/\/[^\s/@:]+:\S*@/g, "://***@")
    .replace(/:\/\/[^/\s@]+@/g, "://***@")
    .replace(/([?&](?:api[_-]?key|key|token|access[_-]?token|secret)=)[^&\s"']+/gi, "$1***")
    .replace(/\b(Bearer|Basic)(\s+)(\S+)/gi, (m, scheme: string, space: string, token: string) =>
      looksLikeCredential(token) ? `${scheme}${space}***` : m,
    );
}

/**
 * A word after "Bearer"/"Basic" is a credential when it has a digit or symbol (`sk-x1`, base64's `=` and `+`), mixed case
 * (`dXNlcjpwYXNz`) or is very long. A plain lower-case word ("Basic idea", "Bearer token missing") is just English.
 */
function looksLikeCredential(token: string): boolean {
  const t = token.replace(/[.,;:!?)\]"']+$/, "");
  if (/[^A-Za-z]/.test(t)) return true;
  if (/[a-z]/.test(t) && /[A-Z]/.test(t)) return true;
  return t.length >= 20;
}

/** What a request carries that must never be shown: the tokens in its headers and the login in its URL. */
function secretsOf(url: string, init: RequestInit): string[] {
  const out: string[] = [];
  try {
    const h = new Headers(init.headers);
    const auth = h.get("authorization");
    if (auth) out.push(auth.replace(/^Bearer\s+/i, ""));
    const key = h.get("x-api-key");
    if (key) out.push(key);
  } catch {
    // headers that cannot be read hold nothing we could name
  }
  try {
    const u = new URL(url);
    if (u.password) out.push(decodeURIComponent(u.password), u.password);
    if (u.username) out.push(decodeURIComponent(u.username), u.username);
  } catch {
    // not a URL fetch could use either
  }
  return out;
}

async function detail(res: Response, secrets: readonly string[]): Promise<string> {
  try {
    // Redact first, cut after: a key split by the cut would otherwise survive as its first half.
    return redactSecrets((await res.text()).trim(), secrets).slice(0, MAX_DETAIL);
  } catch {
    return "";
  }
}

async function send(
  fetchFn: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<Response> {
  const deadline = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetchFn(url, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  } catch (e) {
    if (signal?.aborted || isAbort(e)) throw e;
    const code = ((e as { cause?: { code?: unknown } })?.cause?.code ?? "") as string;
    const why = redactSecrets(e instanceof Error ? e.message : String(e), secretsOf(url, init));
    throw new TransientProviderError(`${label}: không kết nối được (${why})`, {
      retrySafe: NEVER_SENT.has(code),
    });
  }
  if (res.ok) return res;
  const s = res.status;
  if (s === 401 || s === 403) throw new HttpStatusError(`${label}: key không hợp lệ hoặc không có quyền (HTTP ${s})`, s);
  if (s === 408 || s === 429 || s >= 500) throw new TransientProviderError(`${label}: dịch vụ báo lỗi tạm thời (HTTP ${s})`, { retrySafe: s === 429 });
  const d = await detail(res, secretsOf(url, init));
  throw new HttpStatusError(`${label}: yêu cầu bị từ chối (HTTP ${s})${d ? `: ${d}` : ""}`, s);
}

export async function requestBytes(
  fetchFn: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  /** Stop reading (and refuse) once the answer is bigger than this; unset = no limit. */
  maxBytes?: number,
): Promise<Uint8Array> {
  const res = await send(fetchFn, label, url, init, signal, timeoutMs);
  const tooBig = () => new PermanentProviderError(`${label}: phản hồi lớn hơn ${Math.round((maxBytes ?? 0) / (1024 * 1024))} MB`);
  try {
    if (maxBytes === undefined) return new Uint8Array(await res.arrayBuffer());
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      void res.body?.cancel().catch(() => {});
      throw tooBig();
    }
    if (!res.body) return new Uint8Array(await res.arrayBuffer());
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw tooBig();
      }
      parts.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.byteLength;
    }
    return out;
  } catch (e) {
    if (e instanceof PermanentProviderError) throw e;
    if (signal?.aborted || isAbort(e)) throw e;
    throw new TransientProviderError(`${label}: bị ngắt khi nhận dữ liệu (${e instanceof Error ? e.message : String(e)})`);
  }
}

export async function requestJson<T>(
  fetchFn: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  maxBytes?: number,
): Promise<T> {
  const bytes = await requestBytes(fetchFn, label, url, init, signal, timeoutMs, maxBytes);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    // A 200 that is not JSON is usually a proxy or login page in the way, so it is worth retrying.
    throw new TransientProviderError(`${label}: phản hồi không phải JSON`);
  }
}
