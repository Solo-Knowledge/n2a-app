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
  readonly code: string = "SourceTransient";
  readonly status: number | null;
  constructor(sourceName: string, detail: string, status: number | null = null) {
    super(`${sourceName} tạm thời không phản hồi (${detail}).`);
    this.status = status;
  }
}

const hhmm = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** The site answered 429. `retryAt` (epoch ms) is when it asked to come back, or null when it did not say. */
export class SourceLimited extends SourceTransient {
  override name = "SourceLimited";
  override readonly code = "SourceLimited";
  readonly retryAt: number | null;
  constructor(sourceName: string, retryAt: number | null) {
    super(sourceName, "HTTP 429", 429);
    this.message = `${sourceName} đang giới hạn lượt tải (HTTP 429)${retryAt === null ? "." : `, nên thử lại sau ${hhmm(retryAt)}.`}`;
    this.retryAt = retryAt;
  }
}

export class SourceNotFound extends Error {
  override name = "SourceNotFound";
  readonly code = "SourceNotFound";
  constructor(sourceName: string, detail: string) {
    super(`${sourceName} không có trang này (${detail}).`);
  }
}
