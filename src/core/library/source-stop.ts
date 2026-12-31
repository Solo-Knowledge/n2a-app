// What stops a source (spec 2026-12-31-dieu-khien-tai-truyen, "Xử lý lỗi", and 2026-12-31-proxy-nguon-truyen, "Khi nào
// dừng"): the errors the client gave up on. Only `network` and `broken` clear by themselves on a new day.
import { SourceLayoutChanged, SourceLimited, SourceNoExit, SourceRefused, SourceTransient } from "../sources/errors";

/** `broken`: the site answered 5xx; `proxy`: no proxy left to use (SourceNoExit). */
export type StopKind = "limited" | "network" | "broken" | "refused" | "layout" | "proxy";
export type SourceStop = { kind: StopKind; message: string; retryAt: number | null };

/** null = not an error that stops a source (404, a local write error, an interactive request that would wait). */
export function sourceStopOf(e: unknown): (SourceStop & { status: number | null }) | null {
  if (e instanceof SourceLimited) return { kind: "limited", message: e.message, retryAt: e.retryAt, status: e.status };
  if (e instanceof SourceTransient) return { kind: e.status === null ? "network" : "broken", message: e.message, retryAt: null, status: e.status };
  if (e instanceof SourceRefused) return { kind: "refused", message: e.message, retryAt: null, status: null };
  if (e instanceof SourceLayoutChanged) return { kind: "layout", message: e.message, retryAt: null, status: null };
  if (e instanceof SourceNoExit) return { kind: "proxy", message: e.message, retryAt: e.retryAt, status: null };
  return null;
}
