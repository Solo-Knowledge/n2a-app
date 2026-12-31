// What stops a source (spec 2026-12-31-dieu-khien-tai-truyen, "Xử lý lỗi"): the errors the retry client gave up on.
import { SourceLayoutChanged, SourceLimited, SourceRefused, SourceTransient } from "../sources/errors";

export type StopKind = "limited" | "network" | "refused" | "layout";
export type SourceStop = { kind: StopKind; message: string; retryAt: number | null };

/** null = not an error that stops a source (404, a local write error). */
export function sourceStopOf(e: unknown): (SourceStop & { status: number | null }) | null {
  if (e instanceof SourceLimited) return { kind: "limited", message: e.message, retryAt: e.retryAt, status: e.status };
  if (e instanceof SourceTransient) return { kind: "network", message: e.message, retryAt: null, status: e.status };
  if (e instanceof SourceRefused) return { kind: "refused", message: e.message, retryAt: null, status: null };
  if (e instanceof SourceLayoutChanged) return { kind: "layout", message: e.message, retryAt: null, status: null };
  return null;
}
