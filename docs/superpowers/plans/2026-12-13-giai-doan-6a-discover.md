# Giai đoạn 6a: Discover và nguồn webnovel.vn — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tìm truyện trên webnovel.vn trong tab Discover, lưu vào thư viện, tải ở nền mục lục và văn bản các chương miễn phí (chương khoá có nhãn), rồi tạo audio như truyện thường; thư viện giai đoạn 5 được nâng lên schema 10.

**Architecture:** Lõi mới `src/core/sources/` (kiểu nguồn, lỗi, client HTTP lịch sự, nguồn `webnovel-vn` dùng `node-html-parser`), không import `core/library`. `core/library` có các thao tác chương từ nguồn (Library methods) và `downloads.ts` (`saveFromSource`, `runDownloads`). `Controller` trong main chạy `runDownloads` song song với worker TTS, dừng bằng `AbortSignal`; renderer gọi Discover qua IPC và nhận sự kiện `downloads`.

**Tech Stack:** TypeScript, Electron 45 (Node 24, `node:sqlite`), React, Vitest, `node-html-parser` (mới), Playwright (e2e).

**Spec:** [docs/superpowers/specs/2026-12-13-giai-doan-6a-discover-design.md](../specs/2026-12-13-giai-doan-6a-discover-design.md)

## Global Constraints

- `BASE_VERSION = 9` giữ nguyên; **thêm** phần tử thứ hai vào `MIGRATIONS` (schema 10). **Không sửa phần tử đầu.** `SCHEMA_VERSION` thành 10.
- Bất biến: `chapters.fetch_state IS NULL` ⇔ chương có văn bản (`text/<id>.txt` tồn tại). Chương chưa có văn bản: `text_hash = ''`, không có file. Giá trị `fetch_state`: `'chua-tai' | 'bi-khoa' | 'loi-tai'`.
- "Đang tải" không lưu DB, chỉ có trong sự kiện.
- User-agent: `n2a/<VERSION>` (`VERSION` của `src/main/version.ts`, truyền vào lõi). Không giả trình duyệt.
- Client lịch sự: tối đa **1 lượt cùng lúc mỗi host**, cách nhau **≥ 1.000 ms** (tính từ lúc lượt trước xong), timeout **30.000 ms**, lùi khi 429/503: `Retry-After` nếu có, không thì **5 s, 15 s, 45 s, 120 s** (4 lần thử lại) rồi `SourceTransient`. `robots.txt` cache **24 giờ** mỗi host, nhóm khớp `n2a` trước, không thì `*`; 404 = không cấm gì.
- Quy tắc dừng: **5** chương `bi-khoa` liên tiếp → các chương `chua-tai` sau đó thành `bi-khoa` với `fetched_at = NULL`.
- Kiểm nội dung: sau chuẩn hoá, **≥ 300** ký tự không phải khoảng trắng.
- Lưu truyện từ nguồn **không bao giờ** tạo job audio, kể cả khi `autoJob` bật.
- Fixture không chứa văn bản truyện thật (nội dung chương, mô tả thay bằng văn bản giả).
- Câu lỗi:
  - `SourceRefused`: "`<tên nguồn>` từ chối n2a (`<lý do>`)."
  - `SourceLayoutChanged`: "Không đọc được trang của `<tên nguồn>`, có thể trang đã đổi giao diện; cần cập nhật n2a."
- Nhãn UI chương: "Chưa tải", "Đang tải", "Bị khoá", "Lỗi tải". Chi tiết truyện: "Chỉ tải chương miễn phí (thường khoảng 20 chương đầu)." Nút: "Lưu vào thư viện", "Đã lưu", "Mở truyện", "Thử lại", "Thử lại các chương lỗi", "Tải tiếp". Thanh bên: "Discover".
- Mỗi task kết thúc bằng `npm run typecheck && npx vitest run` xanh (Linux); task cuối chạy `npm run check` và e2e.

## Review Focus

1. **Thoát app (hay đóng/đổi thư viện) giữa một chương đang tải:** chương đó vẫn `chua-tai`, không có file `.txt` dở. Lần sau tải lại đúng chương đó. → Task 5, test `aborting mid-chapter leaves it chua-tai and writes nothing`.
2. **Truyện bị xoá khi `runDownloads` đang tải nó:** không ghi vào thư mục đã xoá, không ném lỗi ra ngoài, chuyển sang truyện khác. → Task 5, test `a story deleted mid-download is skipped without writing`.
3. **Tìm kiếm có ký tự đặc biệt** (`&`, `?`, dấu tiếng Việt, khoảng trắng hai đầu, chuỗi rỗng): mã hoá đúng, chuỗi rỗng không gọi mạng. → Task 3, test `search encodes the query and an empty query makes no request`.
4. **Địa chỉ không thuộc nguồn** gửi qua IPC (`discoverStory`/`discoverSave` với `file://…`, host khác, http thay https): bị từ chối bằng `InputError` trước khi gọi mạng. → Task 6, test `discover calls refuse a url the source does not own`.
5. **Mạng mất giữa lúc tải mục lục** (trang 37/182 lỗi tạm thời hết lượt): truyện chưa `toc_done`, chương đã thêm giữ nguyên. Lần chạy sau tải lại từ trang 1 mà không trùng. → Task 5, test `a transient failure in the toc keeps toc_done 0 and a rerun adds no duplicates`.

---

### Task 1: Schema 10 và chương chưa có văn bản trong lõi

**Files:**
- Modify: `src/core/library/store.ts` (phần tử thứ hai của `MIGRATIONS`; export `MIGRATIONS` chỉ để test dựng DB v9)
- Modify: `src/core/library/library.ts` (`ChapterStatus`, `chapterStatus`, `storyInfo`, `createJob`, `getStatus`/`showStory` dùng chung `keys`, `updateChapter`)
- Modify: `src/core/library/worker.ts:~253` (chương không có văn bản → mục lỗi với câu "Chương chưa có nội dung.")
- Modify: `src/main/api.ts` (trả `noText`), `src/renderer/src/StoryScreen.tsx` + `src/renderer/src/view.ts` (thông báo "bỏ qua N chương chưa có nội dung")
- Test: `src/core/library/open.test.ts`, `src/core/library/jobs.test.ts`, `src/core/library/library.test.ts`, `src/renderer/src/view.test.ts`

**Interfaces:**
- Produces:
  - Cột `stories.source`, `stories.toc_done`, `stories.fetch_error`, chỉ mục `stories_source`.
  - Cột `chapters.fetch_state`, `chapters.fetch_error`, `chapters.fetched_at` (SQL đúng như spec 4.1).
  - `ChapterStatus` thêm `fetch: "chua-tai" | "bi-khoa" | "loi-tai" | null`, `fetchError: string | null`, `fetchInferred: boolean` (`bi-khoa` và `fetched_at` NULL).
  - `storyInfo`/`showStory` thêm `source: string | null`, `tocDone: boolean`, `fetchError: string | null`, `fetchCounts: { total: number; fetched: number; locked: number; failed: number; pending: number }`.
  - `createJob(...)` trả thêm `noText: number`.
  - Test helper `makeV9Library(root: string, seed?: (db: DatabaseSync) => void)` trong `src/core/library/test-helpers.ts` (dùng `MIGRATIONS[0]`, `user_version = 9`, WAL tuỳ chọn).

- [ ] **Step 1: Viết test hỏng**
  - `open.test.ts` `a phase-5 library is upgraded to 10 with its data intact` — `test.each(["delete", "wal"])`: `makeV9Library` với một truyện, một chương có `audio_file`, một job. `openLibrary` → `user_version === 10`; truyện, chương, job còn nguyên; `source === null`, `toc_done === 0`, `fetch_state === null`.
  - `open.test.ts` `a new library runs both steps`: `user_version === 10 === SCHEMA_VERSION`.
  - `jobs.test.ts` `range and missing jobs skip chapters without text and count them`: dựng 5 chương, đặt chương 2 và 4 `fetch_state='chua-tai', text_hash=''`, xoá file. `createJob({ story, range: { from: 1, to: 5 } })` → `chapters.length === 3`, `noText === 2`. Mọi chương đều chưa có văn bản → `InputError` khớp `/chưa có nội dung/`.
  - `jobs.test.ts` `a range job over 3635 chapters is created in under a second`: chèn 3.635 hàng bằng một giao dịch, đo `createJob` theo khoảng < 1.000 ms, và `voiceProvider` (giả) chỉ được gọi ≤ 1 lần.
  - `library.test.ts` `uploading text to a locked chapter gives it text`: `updateChapter(id, file)` trên chương `bi-khoa` → `fetch_state === null`, `text_hash !== ''`.
  - `library.test.ts` `the worker fails a chapter without text with a clear message` (dùng `run()` của `test-helpers.ts`): mục job `loi`, `error === "Chương chưa có nội dung."`.
- [ ] **Step 2:** Chạy `npx vitest run src/core/library` → FAIL (`user_version` 9, không có `noText`).
- [ ] **Step 3:** Cài đặt:
  - Migration theo spec 4.1.
  - `chapterStatus` đọc ba cột mới.
  - `createJob` lọc `fetch_state IS NOT NULL` ở cả bốn nhánh và dùng chung `active` + `keys` (một `Map` cho cả lượt).
  - `updateChapter` đặt `fetch_state = NULL, fetch_error = NULL`.
  - `fetchCounts` tính bằng một câu `SELECT ... GROUP BY fetch_state`.
- [ ] **Step 4:** UI: `view.ts` thêm `jobCreatedMessage(r: { chapters: number[]; alreadyDone: number; noText: number }): string`, nối thêm "bỏ qua N chương chưa có nội dung" khi `noText > 0`. Test trong `view.test.ts`.
- [ ] **Step 5:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat(library): schema 10 (nguồn, trạng thái tải chương); job bỏ qua chương chưa có nội dung`.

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

### Task 3: Nguồn `webnovel-vn`, fixture, test mạng

**Files:**
- Create: `scripts/capture-fixtures-webnovel.mjs`, `src/core/sources/webnovel-vn.ts`, `src/core/sources/index.ts`, `src/core/sources/fixtures/webnovel-vn/{home,search,search-empty,story,toc-last,chapter-open,chapter-locked}.html`, `src/core/sources/fixtures/webnovel-vn/robots.txt`
- Test: `src/core/sources/webnovel-vn.test.ts`, `src/core/sources/webnovel-vn.network.test.ts`
- Modify: `AGENTS.md` (fixture không chứa văn bản thật; `npm run test:network` gồm test nguồn)

**Interfaces:**
- Consumes: `Source`, `SourceCtx`, `PoliteClient`, lỗi nguồn (Task 2).
- Produces:
  - `makeWebnovelVn(base?: string): Source` (mặc định `https://webnovel.vn/`; `id = "webnovel-vn"`, `name = "webnovel.vn"`).
  - `builtinSources(env?: Record<string, string | undefined>): Source[]`. Chỉ khi `env.N2A_E2E === "1"` thì đọc `env.N2A_SOURCE_BASE_WEBNOVEL_VN` làm `base` (e2e); bản người dùng không bao giờ đặt `N2A_E2E`.
  - `sourceById(id: string, env?): Source` (không có → `InputError`).

- [ ] **Step 1:** Viết `scripts/capture-fixtures-webnovel.mjs`:
  - Tải `/`, `/tim-kiem/?tukhoa=huyền giám`, `/tim-kiem/?tukhoa=zzqxw`, `/huyen-giam-tien-toc/`, `/huyen-giam-tien-toc/182/`, `/huyen-giam-tien-toc/chuong-1/`, `/huyen-giam-tien-toc/chuong-3000/`, `/robots.txt`. Dùng UA `n2a/<package version>` và nghỉ 2 s giữa các lượt.
  - Bỏ `<script>`/`<style>`.
  - Thay nội dung `#chapter-c` của chương mở bằng 12 đoạn "Đoạn giả số N. …" nối bằng `<br><br>`, và thay mọi mô tả truyện (khối mô tả, `meta description`, `og:description`) bằng "Mô tả giả.".
  - Chạy tay một lần, commit kết quả. Kiểm bằng mắt rằng không còn câu văn truyện thật: `grep -c "Lục Giang Tiên"` trên `chapter-open.html` phải là 0.
- [ ] **Step 2: Viết test hỏng** `webnovel-vn.test.ts` (một `PoliteClient` có `fetch` giả phát fixture theo đường dẫn):
  - `suggestions gives Bảng xếp hạng and Truyện mới ra mắt, not Sách hội viên`: hai hàng đúng tên, mỗi hàng ≥ 5 mục, mục đầu có `url` tuyệt đối, `name`, `cover`.
  - `search encodes the query and an empty query makes no request` (Review Focus 3): `search("  huyền giám & co  ")` gọi `/tim-kiem/?tukhoa=huy%E1%BB%81n%20gi%C3%A1m%20%26%20co` hoặc dạng `+` tương đương; `search("   ")` trả `[]` mà không gọi `fetch`.
  - `search with no hits returns [] (search-empty), a page without the result list throws SourceLayoutChanged`.
  - `story reads name, author, cover, description, genres and an approximate chapter count from data-max`: `chaptersApprox === true`, `chapters === 182 * 20`.
  - `toc walks every page in order`: fixture `story` cho trang 1, `toc-last` cho trang 182, các trang giữa trả lại `story`. `onPage` gọi 182 lần với `page` 1..182, `pages === 182`, mục cuối của trang 182 có `index === 3635`.
  - `an open chapter gives its paragraphs; a locked one gives locked`: văn bản có 12 đoạn ngăn bởi dòng trống, không còn thẻ, đã giải mã thực thể.
  - `a chapter page without #chapter-c throws SourceLayoutChanged`.
  - `owns accepts https://webnovel.vn/... only` (không nhận `http://`, `file://`, host khác; với `base` e2e thì nhận đúng base đó).
- [ ] **Step 3:** Chạy `npx vitest run src/core/sources/webnovel-vn.test.ts` → FAIL.
- [ ] **Step 4:** Cài đặt `webnovel-vn.ts` theo spec 4.3: bộ chọn bắt buộc (thiếu → `SourceLayoutChanged`), đọc văn bản chương từ `#chapter-c` (`<br>` → xuống dòng, gộp dòng trống), lọc rác thấy trong fixture.
- [ ] **Step 5:** Viết `webnovel-vn.network.test.ts` theo spec 4.3 (đề xuất có ≥ 1 hàng không rỗng; tìm "huyền giám" có kết quả; chương 1 `ok` ≥ 1.000 ký tự; chương 3000 `locked`). Chạy `npm run test:network -- webnovel` → PASS (cần mạng; ghi kết quả vào commit message).
- [ ] **Step 6:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 7:** Commit `feat(sources): nguồn webnovel-vn, fixture đã thay nội dung, test mạng`.

### Task 4: Thao tác chương từ nguồn trong `Library`, lưu truyện, các giới hạn sửa tay

**Files:**
- Modify: `src/core/library/library.ts`
- Create: `src/core/library/downloads.ts` (phần `saveFromSource`; `runDownloads` ở Task 5)
- Modify: `src/core/library/index.ts` (export)
- Test: `src/core/library/sourced.test.ts`

**Interfaces:**
- Consumes: `Source`, `SourceCtx`, `TocEntry` (Task 2); `webpToPng` (`core/media/ffmpeg`).
- Produces (Library methods):
  - `addStory(p & { source?: string })`: chỉ ghi `source` khi có.
  - `findSourced(source: string, url: string): { slug: string } | null`.
  - `appendTocEntries(storyId: number, entries: TocEntry[]): number`: một giao dịch. Bỏ qua `source_url` đã có. Thêm ở cuối với `fetch_state='chua-tai'`, `text_hash=''`, `title` từ mục lục (rỗng thì "Chương <index>"). Trả số đã thêm. **Không** đụng auto job.
  - `markTocDone(storyId: number): void`.
  - `storeFetchedText(chapterId: number, text: string): Promise<boolean>`: ghi file tạm rồi đổi tên thành `text/<id>.txt`, rồi đặt `text_hash`, `fetch_state=NULL`, `fetch_error=NULL`, `fetched_at`. Trả `false` (không ghi gì) nếu chương hay truyện đã bị xoá.
  - `setFetchState(chapterId: number, state: "bi-khoa" | "loi-tai", error?: string): void` (`fetched_at = now`).
  - `markRestLocked(storyId: number, afterPosition: number): number` (`fetched_at = NULL`).
  - `setStoryFetchError(storyId: number, message: string | null): void`.
  - `downloadWork(): { storyId: number; slug: string; source: string; sourceUrl: string; tocDone: boolean }[]`: truyện có `source`, `fetch_error IS NULL`, và (`toc_done=0` hoặc còn `chua-tai`), sắp theo `created_at, id`.
  - `nextPendingChapter(storyId: number): { id: number; position: number; sourceUrl: string } | null`.
  - `retryFetch(chapterId: number)`, `retryFetchFailed(slug: string): number`, `resumeFetch(slug: string)`.
- Produces (`downloads.ts`): `saveFromSource(lib: Library, source: Source, url: string, ctx: SourceCtx): Promise<{ slug: string; created: boolean; warnings: string[] }>`.
- Giới hạn sửa tay (spec 4.8): `deleteChapter`, `moveChapter`, `addChapter` ném `InputError("Truyện đang tải mục lục, thử lại khi tải xong.")` khi truyện có `source` và `toc_done=0`. `setStory` ném `InputError("Không đổi được địa chỉ nguồn của truyện lưu từ nguồn.")` khi đổi `sourceUrl` của truyện có `source`.

- [ ] **Step 1: Viết test hỏng** `sourced.test.ts` (`Source` giả trả dữ liệu cố định; ảnh bìa là một webp nhỏ dựng bằng ffmpeg trong test, như test ảnh bìa AI hiện có):
  - `saveFromSource creates the story with source, description and a png thumbnail, and no job even with autoJob on`.
  - `saving the same url twice returns the same slug with created false`.
  - `a cover that fails to download falls back to the generated thumbnail with a warning`.
  - `appendTocEntries appends in source order and skips urls already there`.
  - `storeFetchedText writes text/<id>.txt and clears fetch_state; after deleteStory it returns false and writes nothing`.
  - `markRestLocked marks only chua-tai chapters after the position, with fetched_at null`.
  - `downloadWork lists stories with toc to do or chua-tai chapters, oldest first, not those with fetch_error`.
  - `retryFetchFailed puts loi-tai back to chua-tai; resumeFetch clears the story error`.
  - `while toc_done is 0, delete, move and add chapter are refused; after markTocDone they work`.
  - `setStory refuses a new sourceUrl on a sourced story but allows it on a normal story`.
- [ ] **Step 2:** Chạy `npx vitest run src/core/library/sourced.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt các method và `saveFromSource` theo spec 4.5: tải ảnh bằng `ctx.http.getBytes`, ảnh webp thì `webpToPng`, rồi `addStory({ name, description, thumbnail, sourceUrl: url, source: source.id })`.
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat(library): chương từ nguồn, lưu truyện từ nguồn, khoá sửa khi đang tải mục lục`.

### Task 5: `runDownloads`

**Files:**
- Modify: `src/core/library/downloads.ts`, `src/core/library/index.ts`
- Test: `src/core/library/downloads.test.ts`

**Interfaces:**
- Consumes: các method của Task 4; `Source`, lỗi nguồn (Task 2).
- Produces:
  ```ts
  export type DownloadEvent =
    | { type: "story-start"; slug: string; phase: "toc" | "text" }
    | { type: "toc-page"; slug: string; page: number; pages: number }
    | { type: "chapter-start"; slug: string; chapterId: number }
    | { type: "chapter-done"; slug: string; chapterId: number; result: "ok" | "bi-khoa" | "loi-tai" }
    | { type: "story-error"; slug: string; message: string }
    | { type: "story-done"; slug: string }
    | { type: "idle" };
  export const LOCKED_STREAK = 5;
  export const MIN_CHAPTER_CHARS = 300;
  export function acceptChapterText(text: string): string | null; // null = nhận; chuỗi = lý do "loi-tai"
  export function runDownloads(lib: Library, o: { sources: Source[]; http: PoliteClient; enabled: (sourceId: string) => boolean;
                                               signal: AbortSignal; onEvent: (e: DownloadEvent) => void }): Promise<void>;
  ```
  `runDownloads` làm cho tới khi `downloadWork()` (lọc nguồn đang bật) rỗng, phát `idle` rồi trả về. Lượt gọi nguồn dùng `priority: "background"`. Nguồn gặp `SourceRefused`/`SourceLayoutChanged` thì bị bỏ qua tới hết lượt chạy.

- [ ] **Step 1: Viết test hỏng** (nguồn giả có mục lục 3 trang × 4 chương; chương 1–6 mở, từ 7 khoá; điều khiển được lỗi từng lượt):
  - `downloads toc then text, marks 5 locked in a row then infers the rest`: chương 1–6 có văn bản, 7–11 `bi-khoa` với `fetched_at` khác NULL, 12 `bi-khoa` với `fetched_at` NULL; số lần `chapter()` được gọi = 11.
  - `the content check turns a short text into loi-tai with a reason` (`acceptChapterText("ngắn")` trả lý do; chương đó `loi-tai`, chương sau vẫn được tải).
  - `SourceNotFound and SourceTransient after retries give loi-tai and go on`.
  - `SourceRefused stops the story with fetch_error, the chapter stays chua-tai, and no further request goes to that source`.
  - `a disabled source is not called`.
  - `aborting mid-chapter leaves it chua-tai and writes nothing` (Review Focus 1).
  - `a story deleted mid-download is skipped without writing` (Review Focus 2).
  - `a transient failure in the toc keeps toc_done 0 and a rerun adds no duplicates` (Review Focus 5).
  - `two stories are done oldest first; events come in order and end with idle`.
  - `autoJob on: still no job after a full download`.
- [ ] **Step 2:** Chạy `npx vitest run src/core/library/downloads.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt theo spec 4.4. Đếm chuỗi khoá liên tiếp theo `position`, đặt lại về 0 khi gặp chương `ok`.
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat(library): runDownloads — tải mục lục và chương ở nền, dừng sau 5 chương khoá, làm tiếp được`.

### Task 6: Main: cài đặt nguồn, `Controller` chạy tải, lệnh Discover

**Files:**
- Create: `src/core/sources/config.ts`
- Modify: `src/main/controller.ts`, `src/main/api.ts`, `src/shared/ipc.ts`, `src/main/index.ts` (truyền `VERSION` và `env`), `src/core/providers/transfer.ts` + `src/core/library/settings-transfer.ts` (xuất/nhập `sources`)
- Test: `src/main/controller.test.ts`, `src/core/sources/config.test.ts`, `src/core/providers/transfer.test.ts`

**Interfaces:**
- Consumes: `builtinSources`, `sourceById` (Task 3); `PoliteClient` (Task 2); `saveFromSource`, `runDownloads`, `DownloadEvent`, `retryFetch`… (Task 4, 5).
- Produces:
  - `config.ts`: `sourceEnabled(id: string, env?): boolean` (thiếu = `true`), `setSourceEnabled(id: string, on: boolean, env?): Promise<void>` (qua `updateUserConfig`), `readSourceSettings(env?): Record<string, { enabled: boolean }>`.
  - `ControllerDeps` thêm `sources?: () => Source[]` và `http?: PoliteClient` (test truyền vào; mặc định là `builtinSources(env)` và `new PoliteClient({ userAgent: \`n2a/${VERSION}\` })`).
  - `Controller.wakeDownloads(): void`. Chạy `runDownloads` nếu chưa chạy và đang `ready`. Được gọi khi mở hay chọn thư viện, sau `discoverSave`/`retryFetch*`/`resumeFetch`/`setSourceEnabled`, và mỗi `tick`. `stopDownloads(): Promise<void>` abort rồi chờ; được gọi trong `shutdown`, `tryOpen`, `chooseLibrary` trước khi đóng thư viện.
  - `AppEvent` thêm `{ type: "downloads"; event: DownloadEvent }`. Sự kiện `chapter-done`/`story-done`/`story-error` còn phát thêm `{ type: "changed" }`.
  - Lệnh IPC (spec 4.9):
    - `discoverSources(): { id; name; home; enabled }[]`
    - `discoverSuggestions(sourceId, refresh?)`: cache 1 giờ trong bộ nhớ.
    - `discoverSearch(sourceId, query)`
    - `discoverStory(sourceId, url)`: trả `StoryInfo & { savedSlug: string | null }`.
    - `discoverCover(url)`: trả data URL. Cache LRU 200 ảnh. URL phải thuộc host của một nguồn hoặc là ảnh bìa nó trả về (nhận `https:` bất kỳ host nhưng chỉ `content-type` `image/*`, tối đa 2 MB).
    - `discoverSave(sourceId, url)`: trả `{ slug; created; warnings }`.
    - `setSourceEnabled(sourceId, on)`
    - `retryFetch(chapterId)`, `retryFetchFailed(slug)`, `resumeFetch(slug)`
    - `downloadsStatus()`: trả `{ slug; name; phase; page?; pages?; counts }[]`.

    Các lệnh đọc (`discover*` trừ `discoverSave`, và `downloadsStatus`) vào `READS`. Lượt Discover dùng `priority: "interactive"`. Không cần thư viện mở cho `discoverSources`/`discoverSuggestions`/`discoverSearch`/`discoverStory`/`discoverCover`.

- [ ] **Step 1: Viết test hỏng** (`controller.test.ts` với nguồn giả và `PoliteClient` có `fetch` giả):
  - `discover calls refuse a url the source does not own` (Review Focus 4): `discoverStory("webnovel-vn", "file:///etc/passwd")` và `"https://evil.example/x/"` → envelope `InputError`, `fetch` giả không được gọi.
  - `discoverSave creates the story, starts downloads and emits downloads events; the story ends with text`.
  - `discoverStory marks savedSlug for a saved story`.
  - `disabling the source hides it from search and stops its downloads; enabling resumes`.
  - `shutdown aborts a running download before closing the library` (không có lỗi "database is not open" sau `shutdown`).
  - `switching library stops downloads of the old one`.
  - `config.test.ts`: `a missing sources key means enabled; setSourceEnabled keeps other keys`.
  - `transfer.test.ts`: `sources round-trip through export and import; a file without sources is still valid`.
- [ ] **Step 2:** Chạy `npx vitest run src/main src/core/sources src/core/providers/transfer.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt theo Interfaces.
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat(main): Controller chạy hàng chờ tải, lệnh Discover, bật/tắt nguồn`.

### Task 7: Renderer: tab Discover và mục "Nguồn truyện"

**Files:**
- Create: `src/renderer/src/DiscoverScreen.tsx`, `src/renderer/src/StoryDetail.tsx`
- Modify: `src/renderer/src/Sidebar.tsx` (`Tab` thêm `"discover"`, mục "Discover" giữa "Thư viện" và "Hàng chờ"), `src/renderer/src/App.tsx` (`Screen` thêm `{ name: "discover" }`; lưu xong thì chuyển `{ name: "story", slug }`), `src/renderer/src/SettingsScreen.tsx` (mục "Nguồn truyện"), `src/renderer/src/api.ts`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: lệnh IPC của Task 6.
- Produces (`view.ts`):
  - `discoverQuery(input: string): string | null`: `trim`, rỗng thì `null` (quay lại đề xuất).
  - `storyDetailLine(info: StoryInfo): string`: "Tác giả · Thể loại · 3.635 chương", thêm "khoảng " khi `chaptersApprox`.
  - `searchState(results: Record<string, { status: "loading" | "ok" | "error"; items?: StoryCard[]; error?: string }>)`: gom kết quả theo nguồn để hiển thị.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`:
  - `discoverQuery trims and empty means suggestions`.
  - `storyDetailLine shows khoảng for an approximate count and formats 3635 as 3.635`.
  - `searchState keeps a failed source apart from the others`.
- [ ] **Step 2:** Chạy `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3:** Cài đặt màn Discover theo spec 4.8: các hàng đề xuất có nút làm mới; Enter để tìm, mỗi nguồn gọi riêng; bìa qua `discoverCover`, có khung giữ chỗ khi chưa về; chi tiết truyện theo mock và câu ở Global Constraints. Mục "Nguồn truyện" trong Cài đặt có công tắc từng nguồn. Giữ phong cách A (dùng thành phần của `ui.tsx`).
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run && npm run build:app` → PASS.
- [ ] **Step 5:** Commit `feat(ui): tab Discover, chi tiết truyện, lưu vào thư viện; bật/tắt nguồn trong Cài đặt`.

### Task 8: Renderer: màn hình truyện, Hàng chờ, Thư viện cho truyện từ nguồn

**Files:**
- Modify: `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/JobsScreen.tsx`, `src/renderer/src/LibraryScreen.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `ChapterStatus.fetch/fetchError/fetchInferred`, `storyInfo.source/tocDone/fetchError/fetchCounts` (Task 1); sự kiện `downloads`, `downloadsStatus`, `retryFetch*`, `resumeFetch` (Task 6).
- Produces (`view.ts`):
  - `fetchBadge(c: { fetch; fetchInferred }, downloadingId: number | null): { label: "Chưa tải" | "Đang tải" | "Bị khoá" | "Lỗi tải"; tone: string } | null`.
  - `sourceHeader(s): string`: "webnovel.vn · 3.635 chương (đã tải 20, 3.615 bị khoá, 0 lỗi)".
  - `canSelectForAudio(c): boolean`: `false` khi `fetch !== null`.
  - `editLockedWhileToc(s): boolean`: `source !== null && !tocDone`.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`:
  - `fetchBadge: the chapter being downloaded shows Đang tải; inferred locks still show Bị khoá`.
  - `sourceHeader formats counts with dots`.
  - `canSelectForAudio is false for chapters without text`.
  - `editLockedWhileToc only for sourced stories with toc not done`.
- [ ] **Step 2:** Chạy `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3:** Cài đặt theo spec 4.8:
  - Nhãn từng chương; nút "Thử lại" trên chương `loi-tai`, lý do hiện ở `title`.
  - Dải lỗi cấp truyện có nút "Tải tiếp"; dòng "Đang tải mục lục 37/182 …"; nút "Thử lại các chương lỗi".
  - Khi `editLockedWhileToc`, các nút xoá/đổi thứ tự/thêm chương bị mờ và ghi "đang tải mục lục".
  - Ô chọn của chương chưa có văn bản bị tắt.
  - Màn Hàng chờ có khối "Tải chương" phía trên các job TTS (bấm vào thì mở truyện). Thẻ ở Thư viện có nhãn tên nguồn và "đang tải".
- [ ] **Step 4:** Danh sách chương với 3.635 dòng: dựng thư viện 3.635 chương bằng `scripts/e2e/lib/lib-tools.ts`, mở màn hình truyện trong `npm run dev`, cuộn hết danh sách. Nếu thời gian vẽ lần đầu > 500 ms hoặc cuộn bị giật thấy rõ, thêm hiển thị theo cửa sổ (chỉ vẽ dòng đang thấy, chiều cao dòng cố định), không dùng thư viện ngoài. Ghi kết quả đo vào commit message.
- [ ] **Step 5:** Chạy `npm run typecheck && npx vitest run && npm run build:app` → PASS.
- [ ] **Step 6:** Commit `feat(ui): trạng thái tải chương, thử lại, khối Tải chương ở Hàng chờ, nhãn nguồn ở Thư viện`.

### Task 9: E2e, smoke, bản đóng gói, tài liệu, ROADMAP

**Files:**
- Create: `scripts/e2e/flows/discover.mjs`, `scripts/e2e/lib/fixture-server.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs` (thêm `"discover"`), `scripts/smoke.mjs` + `scripts/e2e/lib/lib-tools.ts` (thêm `makeV9Library`, kiểm nâng 9 → 10), `scripts/e2e/packaged.mjs` (gọi `discoverSuggestions` với máy chủ fixture: kiểm `node-html-parser` có trong gói)
- Modify: `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `README.md`, `AGENTS.md`, `docs/ROADMAP.md`

**Interfaces:**
- Consumes: mọi thứ ở trên. `fixture-server.mjs`: `startFixtureServer(dir: string): Promise<{ base: string; requests: string[]; close(): Promise<void> }>`. Máy chủ phát fixture `webnovel-vn` theo đường dẫn. Trang mục lục giữa trả `story.html`. Chương ≤ 20 trả `chapter-open.html`, còn lại trả `chapter-locked.html`. Có `robots.txt`. Ảnh bìa là một webp nhỏ.

- [ ] **Step 1:** Viết `discover.mjs`. Chạy app với `N2A_E2E=1`, `N2A_SOURCE_BASE_WEBNOVEL_VN=<base>`, `N2A_PROVIDER=fake`, rồi:
  1. Mở Discover, thấy hai hàng.
  2. Tìm "huyền giám" có kết quả.
  3. Mở chi tiết, thấy câu "Chỉ tải chương miễn phí…".
  4. Bấm "Lưu vào thư viện" → chuyển sang màn hình truyện.
  5. Chờ tới khi chương 1–20 có văn bản và có ít nhất một chương "Bị khoá".
  6. Kiểm không có job audio nào.
  7. Tạo audio "1 đến hết": thông báo có "bỏ qua … chương chưa có nội dung".
  8. Đóng app khi việc tải còn đang chạy. Để làm được, cho máy chủ fixture trả chậm 300 ms mỗi chương ở lượt đầu. Mở lại thì tải tiếp: các chương 1–20 không bị tải hai lần (đếm `requests`).
- [ ] **Step 2:** Smoke: dựng thư viện v9 bằng `makeV9Library`, mở bằng lib-tools, kiểm `user_version === 10` và dữ liệu còn nguyên.
- [ ] **Step 3:** Chạy `npm run check`, `xvfb-run -a npm run test:e2e:app`, `xvfb-run -a npm run test:e2e:flows`, `npm run test:e2e:packaged` → tất cả xanh.
- [ ] **Step 4:** Cập nhật tài liệu theo spec 4.11:
  - `thiet-ke-he-thong.md`: `core/sources`, `runDownloads`, schema 10, luật boundaries.
  - `nghiep-vu.md`: kiểm nội dung, quy tắc 5 chương khoá, nhịp tải.
  - `README.md`: Discover, chỉ chương miễn phí, bật/tắt nguồn.
  - `AGENTS.md`: fixture, `test:network`.
  - ROADMAP: đánh dấu các mục 6a `[x]` kèm ngày, dòng "Spec / plan" trỏ spec + plan.
- [ ] **Step 5:** Commit `test(e2e)+docs: flow Discover, smoke nâng schema 9→10, tài liệu và ROADMAP giai đoạn 6a`.
