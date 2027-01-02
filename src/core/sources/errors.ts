// Coded errors of the source layer. The app maps `code` to a Vietnamese message.

/** The site refuses n2a (robots.txt, 401/403, a login wall). `ip`: the IP it refused, null when it refuses every IP. */
export class SourceRefused extends Error {
  override name = "SourceRefused";
  readonly code = "SourceRefused";
  readonly ip: string | null;
  constructor(sourceName: string, detail: string, ip: string | null = null) {
    super(`${sourceName} từ chối n2a (${detail}).`);
    this.ip = ip;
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

/** The site answered 429. `retryAt` (epoch ms) is when the IP may be used again, or null when unknown; `ip` the IP it blocked. */
export class SourceLimited extends SourceTransient {
  override name = "SourceLimited";
  override readonly code = "SourceLimited";
  readonly retryAt: number | null;
  readonly ip: string | null;
  constructor(sourceName: string, retryAt: number | null, ip: string | null = null) {
    super(sourceName, "HTTP 429", 429);
    this.message = `${sourceName} đang giới hạn lượt tải (HTTP 429)${retryAt === null ? "." : `, nên thử lại sau ${hhmm(retryAt)}.`}`;
    this.retryAt = retryAt;
    this.ip = ip;
  }
}

/** An interactive request would have to wait over 10 s (a limit, or the proxy check): it fails at once instead. */
export class SourceBusy extends Error {
  override name = "SourceBusy";
  readonly code = "SourceBusy";
  readonly retryAt: number | null;
  constructor(sourceName: string, retryAt: number | null) {
    super(
      retryAt === null
        ? `Đang kiểm proxy cho ${sourceName}, hãy thử lại sau ít phút.`
        : `Đã đạt giới hạn tải của ${sourceName}, hãy thử lại sau ${hhmm(retryAt)}.`,
    );
    this.retryAt = retryAt;
  }
}

const NO_EXIT_TEXT = { empty: "chưa có proxy nào", "not-chosen": "chưa chọn proxy", dead: "không còn proxy nào dùng được" } as const;

/** A source that goes through proxies has no IP to use: the list is empty, none is chosen, or every one failed. */
export class SourceNoExit extends Error {
  override name = "SourceNoExit";
  readonly code = "SourceNoExit";
  readonly reason: "empty" | "not-chosen" | "dead";
  readonly retryAt: number | null;
  constructor(sourceName: string, reason: "empty" | "not-chosen" | "dead", retryAt: number | null = null) {
    super(`Đã dừng tải từ ${sourceName}: ${NO_EXIT_TEXT[reason]}${reason === "dead" && retryAt !== null ? `, IP sớm nhất dùng lại được lúc ${hhmm(retryAt)}` : ""}.`);
    this.reason = reason;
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
