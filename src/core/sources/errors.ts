// Coded errors of the source layer. The app maps `code` to a Vietnamese message.

/** The site refuses n2a (robots.txt, 401/403, a login wall). */
export class SourceRefused extends Error {
  override name = "SourceRefused";
  readonly code = "SourceRefused";
  constructor(sourceName: string, detail: string) {
    super(`${sourceName} từ chối n2a (${detail}).`);
  }
}

/** The page no longer looks the way the parser expects. */
export class SourceLayoutChanged extends Error {
  override name = "SourceLayoutChanged";
  readonly code = "SourceLayoutChanged";
  constructor(sourceName: string, detail = "") {
    super(`Không đọc được trang của ${sourceName}, có thể trang đã đổi giao diện; cần cập nhật n2a.${detail ? ` (${detail})` : ""}`);
  }
}

/** Network error, timeout, or the site kept answering 429/5xx: worth trying again later. */
export class SourceTransient extends Error {
  override name = "SourceTransient";
  readonly code = "SourceTransient";
  constructor(sourceName: string, detail: string) {
    super(`${sourceName} tạm thời không phản hồi (${detail}).`);
  }
}

export class SourceNotFound extends Error {
  override name = "SourceNotFound";
  readonly code = "SourceNotFound";
  constructor(sourceName: string, detail: string) {
    super(`${sourceName} không có trang này (${detail}).`);
  }
}

/** The page could not be finished offline (its scripts failed or never produced the content). */
export class PageRenderFailed extends Error {
  override name = "PageRenderFailed";
  readonly code = "PageRenderFailed";
  constructor(detail: string) {
    super(`Không giải được nội dung chương (${detail}).`);
  }
}

/** One chapter is broken on the site; the other chapters are fine. */
export class SourceBadChapter extends Error {
  override name = "SourceBadChapter";
  readonly code = "SourceBadChapter";
  constructor(sourceName: string, detail: string) {
    super(`Chương này trên ${sourceName} bị hỏng (${detail}).`);
  }
}
