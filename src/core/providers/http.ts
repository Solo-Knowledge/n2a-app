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

async function detail(res: Response): Promise<string> {
  try {
    return (await res.text()).trim().slice(0, MAX_DETAIL);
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
    throw new TransientProviderError(`${label}: không kết nối được (${e instanceof Error ? e.message : String(e)})`, {
      retrySafe: NEVER_SENT.has(code),
    });
  }
  if (res.ok) return res;
  const s = res.status;
  if (s === 401 || s === 403) throw new HttpStatusError(`${label}: key không hợp lệ hoặc không có quyền (HTTP ${s})`, s);
  if (s === 408 || s === 429 || s >= 500) throw new TransientProviderError(`${label}: dịch vụ báo lỗi tạm thời (HTTP ${s})`, { retrySafe: s === 429 });
  const d = await detail(res);
  throw new HttpStatusError(`${label}: yêu cầu bị từ chối (HTTP ${s})${d ? `: ${d}` : ""}`, s);
}

export async function requestBytes(
  fetchFn: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Uint8Array> {
  const res = await send(fetchFn, label, url, init, signal, timeoutMs);
  try {
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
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
): Promise<T> {
  const bytes = await requestBytes(fetchFn, label, url, init, signal, timeoutMs);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    // A 200 that is not JSON is usually a proxy or login page in the way, so it is worth retrying.
    throw new TransientProviderError(`${label}: phản hồi không phải JSON`);
  }
}
