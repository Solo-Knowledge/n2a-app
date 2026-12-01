// One place for the REST calls of the cloud providers: sends the request and sorts failures into
// transient (worth retrying) and permanent, so each provider only builds its own request.
import { PermanentProviderError, TransientProviderError } from "./base";

export type Fetch = typeof fetch;

const MAX_DETAIL = 200;

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

async function detail(res: Response): Promise<string> {
  try {
    return (await res.text()).trim().slice(0, MAX_DETAIL);
  } catch {
    return "";
  }
}

async function send(fetchFn: Fetch, label: string, url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(url, { ...init, signal });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new TransientProviderError(`${label}: không kết nối được (${e instanceof Error ? e.message : String(e)})`);
  }
  if (res.ok) return res;
  const s = res.status;
  if (s === 401 || s === 403) throw new PermanentProviderError(`${label}: key không hợp lệ hoặc không có quyền (HTTP ${s})`);
  if (s === 408 || s === 429 || s >= 500) throw new TransientProviderError(`${label}: dịch vụ báo lỗi tạm thời (HTTP ${s})`);
  const d = await detail(res);
  throw new PermanentProviderError(`${label}: yêu cầu bị từ chối (HTTP ${s})${d ? `: ${d}` : ""}`);
}

export async function requestBytes(
  fetchFn: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const res = await send(fetchFn, label, url, init, signal);
  try {
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new TransientProviderError(`${label}: bị ngắt khi nhận dữ liệu (${e instanceof Error ? e.message : String(e)})`);
  }
}

export async function requestJson<T>(
  fetchFn: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<T> {
  const bytes = await requestBytes(fetchFn, label, url, init, signal);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    // A 200 that is not JSON is usually a proxy or login page in the way, so it is worth retrying.
    throw new TransientProviderError(`${label}: phản hồi không phải JSON`);
  }
}
