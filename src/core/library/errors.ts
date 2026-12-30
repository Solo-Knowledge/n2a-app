// Coded errors of the library layer. The app maps `code` to a Vietnamese message.
import { InputError } from "../text/loader";
import { PageRenderFailed, SourceBadChapter, SourceLayoutChanged, SourceNotFound, SourceRefused, SourceTransient } from "../sources/errors";

export { InputError };

export type ErrorCode = "InputError" | "NotFound" | "Busy" | "ProcessingError" | "LibraryTooNew" | "LibraryTooOld"
  | "SourceRefused"
  | "SourceLayoutChanged"
  | "SourceTransient"
  | "SourceNotFound"
  | "PageRenderFailed"
  | "SourceBadChapter";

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

/** A library made by an n2a from before phase 5 (schema version 1..8): its data cannot be carried over. */
export class LibraryTooOld extends Error {
  override name = "LibraryTooOld";
  readonly code = "LibraryTooOld";
  constructor() {
    super("Thư viện này được tạo bởi bản n2a cũ và không mở được bằng bản này. Hãy chọn hoặc tạo một thư mục thư viện mới.");
  }
}

export type LibraryErrorLike = InputError | NotFound | Busy | ProcessingError | LibraryTooNew | LibraryTooOld;

export function errorCode(e: unknown): ErrorCode | undefined {
  if (e instanceof InputError) return "InputError";
  if (e instanceof NotFound || e instanceof Busy || e instanceof ProcessingError || e instanceof LibraryTooNew || e instanceof LibraryTooOld) return e.code;
  if (e instanceof SourceRefused || e instanceof SourceLayoutChanged || e instanceof SourceTransient || e instanceof SourceNotFound || e instanceof PageRenderFailed || e instanceof SourceBadChapter) return e.code;
  return undefined;
}
