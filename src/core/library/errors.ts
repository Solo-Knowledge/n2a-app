// Coded errors of the library layer. The CLI maps `code` to an exit code, the app to a Vietnamese message.
import { InputError } from "../text/loader";

export { InputError };

export type ErrorCode = "InputError" | "NotFound" | "Busy" | "ProcessingError" | "LibraryTooNew";

export class NotFound extends Error {
  override name = "NotFound";
  readonly code = "NotFound";
}

/** Another worker holds the lock. */
export class Busy extends Error {
  override name = "Busy";
  readonly code = "Busy";
}

/** Work failed (ffmpeg, disk, TTS), not the caller's input. */
export class ProcessingError extends Error {
  override name = "ProcessingError";
  readonly code = "ProcessingError";
}

export class LibraryTooNew extends Error {
  override name = "LibraryTooNew";
  readonly code = "LibraryTooNew";
  constructor() {
    super("Thư viện được tạo bởi phiên bản n2a mới hơn, hãy cập nhật.");
  }
}

export type LibraryErrorLike = InputError | NotFound | Busy | ProcessingError | LibraryTooNew;

export function errorCode(e: unknown): ErrorCode | undefined {
  if (e instanceof InputError) return "InputError";
  if (e instanceof NotFound || e instanceof Busy || e instanceof ProcessingError || e instanceof LibraryTooNew) return e.code;
  return undefined;
}

/** CLI exit code per error code (spec 3.0). */
export const EXIT_CODES: Record<ErrorCode, number> = {
  InputError: 2,
  NotFound: 2,
  Busy: 3,
  ProcessingError: 1,
  LibraryTooNew: 2,
};
