### Task 2: `core/sources`: kiểu, lỗi, client HTTP lịch sự

**Files:**
- Create: `src/core/sources/types.ts`, `src/core/sources/errors.ts`, `src/core/sources/http.ts`, `src/core/sources/robots.ts`
- Modify: `src/core/library/errors.ts` (`errorCode` nhận bốn lỗi nguồn), `src/boundaries/scan.ts` (+ `scan.test.ts`: `node-html-parser` chỉ được import trong `core/sources/`), `package.json` (`node-html-parser` vào `dependencies`)
- Test: `src/core/sources/http.test.ts`, `src/core/sources/robots.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type StoryCard = { url: string; name: string; cover?: string; author?: string; chapters?: number };
  export type StoryInfo = StoryCard & { description?: string; genres: string[]; chapters: number; chaptersApprox: boolean };
  export type TocEntry = { url: string; title: string; index: number };
  export type ChapterResult = { kind: "ok"; text: string; title?: string } | { kind: "locked" };
  export type Priority = "interactive" | "background";
  export type SourceCtx = { http: PoliteClient; signal?: AbortSignal; priority: Priority };
  export interface Source {
    id: string; name: string; home: string;
    owns(url: string): boolean;
    suggestions(ctx: SourceCtx): Promise<{ title: string; items: StoryCard[] }[]>;
    search(query: string, ctx: SourceCtx): Promise<StoryCard[]>;
    story(url: string, ctx: SourceCtx): Promise<StoryInfo>;
    toc(url: string, ctx: SourceCtx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void>;
    chapter(url: string, ctx: SourceCtx): Promise<ChapterResult>;
  }
  ```
- Produces (`errors.ts`): `SourceRefused`, `SourceLayoutChanged`, `SourceTransient`, `SourceNotFound`, mỗi lớp có `code` bằng tên lớp và `constructor(sourceName: string, detail: string)` dựng câu theo Global Constraints. `errorCode` trả các `code` này (thêm vào `ErrorCode`).
- Produces (`http.ts`):
  ```ts
  export class PoliteClient {
    constructor(o: { userAgent: string; fetch?: typeof fetch; now?: () => number; sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
                     minGapMs?: number; timeoutMs?: number; backoffMs?: number[]; sourceName?: (host: string) => string });
    getText(url: string, o: { signal?: AbortSignal; priority: Priority }): Promise<{ url: string; status: number; text: string }>;
    getBytes(url: string, o: { signal?: AbortSignal; priority: Priority }): Promise<{ bytes: Uint8Array; contentType: string }>;
  }
  ```
  Mỗi host có một làn riêng (hàng đợi hai mức ưu tiên). 404 → `SourceNotFound`. 401/403, robots cấm, hay chuyển hướng sang host khác hoặc tới đường dẫn chứa `dang-nhap`/`login` → `SourceRefused`. Lỗi mạng, timeout, 429/5xx sau hết lượt → `SourceTransient`. Abort → ném `AbortError` nguyên vẹn. Phân loại lỗi mạng dùng `NEVER_SENT`/timeout như `core/providers/http.ts` (được import; tách chung là tuỳ người làm).
- Produces (`robots.ts`): `parseRobots(text: string, agent: string): (path: string) => boolean` (true = được phép), theo nhóm `User-agent` khớp `agent` (không phân biệt hoa thường), không thì `*`; `Disallow` theo tiền tố, `Allow` dài hơn thắng.

- [ ] **Step 1: Viết test hỏng** (`fetch` giả ghi lại thời điểm gọi và header, `now`/`sleep` giả):
  - `robots.test.ts`: `webnovel.vn rules allow chapters for n2a and block /pub/` (dùng đúng khối `User-agent: *` / `Disallow: /pub/` / `Disallow: /app/` và một nhóm `ClaudeBot` cấm `/`); `a group naming n2a wins over *`; `Allow longer than Disallow wins`.
  - `http.test.ts`:
    - `sends User-Agent n2a/<version> and nothing browser-like`.
    - `one request at a time per host, at least 1000 ms apart`: 3 lượt song song → bắt đầu tuần tự, khoảng cách ≥ 1.000.
    - `two hosts do not wait for each other`.
    - `interactive requests jump the background queue`: 3 lượt nền đang chờ, 1 lượt tương tác vào sau thì chạy ngay sau lượt đang chạy.
    - `429 with Retry-After waits that long; without it backs off 5/15/45/120 s then SourceTransient` (5 lần gọi).
    - `robots disallow gives SourceRefused without sending the request`.
    - `robots.txt is fetched once per host per 24 h; 404 robots allows all`.
    - `403 gives SourceRefused; 404 SourceNotFound; redirect to another host or a login path gives SourceRefused`.
    - `a hung request times out after 30 s as SourceTransient`.
    - `abort while waiting in the queue rejects with AbortError and sends nothing`.
  - `scan.test.ts`: `node-html-parser only inside core/sources`.
- [ ] **Step 2:** Chạy `npx vitest run src/core/sources src/boundaries` → FAIL.
- [ ] **Step 3:** `npm install node-html-parser` (ghi phiên bản cụ thể vào `package.json`), cài đặt các file trên.
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat(sources): kiểu nguồn, lỗi và client HTTP lịch sự (robots, 1 lượt/host, lùi lại)`.

