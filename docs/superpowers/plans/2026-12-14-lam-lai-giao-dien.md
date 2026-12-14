# Làm lại giao diện (phân trang, ngăn chương, Discover, Job, Cài đặt) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trang truyện lấy chương theo trang (50/trang), có bộ lọc, "Đến chương #", chọn qua nhiều trang và ngăn nội dung chương; Discover, Job, Cài đặt dùng chung bố cục mới.

**Architecture:**
- Lõi có file thuần mới `src/core/library/story-page.ts` (nhóm trạng thái chương, đếm, cắt trang, xem trước khoảng chương) và `src/core/library/job-page.ts` (nhóm job, mô tả phạm vi). `Library` thêm vài method mỏng dùng chúng; `story()`, `storyView()`, `listJobs()`, `getJob()` giữ nguyên cho CLI và test cũ.
- Main thêm IPC mới, cùng scheme `n2a-audio:` để phát mp3 của chương.
- Renderer có `src/renderer/src/kit.tsx` (thành phần dùng chung). Mỗi màn được viết lại trên kit này.

**Tech Stack:** TypeScript, Electron (`protocol.handle`, `net.fetch`), React, Vitest, Playwright (e2e flows), lucide-react.

**Spec:** [docs/superpowers/specs/2026-12-14-lam-lai-giao-dien-design.md](../specs/2026-12-14-lam-lai-giao-dien-design.md). Bản xem trước: `docs/superpowers/specs/2026-12-14-lam-lai-giao-dien-mockup-trang-truyen.html` (trang truyện) và `…-mockup-cac-tab.html` (Discover / Job / Cài đặt). Bám bản xem trước về bố cục, chữ và khoảng cách.

## Global Constraints

- Không migration, không đổi schema.
- `story()`, `storyView()`, `listJobs()`, `getJob(id)` và hình dạng trả về của chúng **không đổi**. Chỉ thêm method / IPC mới.
- **Cỡ trang:**
  - được phép: `50 | 100 | 200`; mặc định **50**; giá trị khác → `InputError("Cỡ trang phải là 50, 100 hoặc 200.")`;
  - `page < 1` coi là 1; `page` vượt quá trả trang cuối; truyện rỗng → trang 1, 0 dòng.
- **Bộ lọc chương** `ChapterFilter = "all" | "todo" | "ok" | "attn" | "locked"`, nhãn "Tất cả", "Chưa có audio", "Có audio", "Cần xử lý", "Bị khoá".
- **Nhóm chương** (mỗi chương đúng một nhóm), thứ tự xét:
  1. `fetch = "bi-khoa"` → `locked`;
  2. `fetch = "chua-tai"` → `pending` (chỉ hiện ở "Tất cả");
  3. `fetch = "loi-tai"` → `attn`;
  4. `job.status = "loi"` → `attn`;
  5. `state` là `lech` hoặc `mat-file` → `attn`;
  6. `state = "co-audio"` → `ok`;
  7. còn lại → `todo`.
- **Chương chọn được** = `fetch === null` và không (`job?.status` là `"cho"` hoặc `"dang-lam"`).
- **Thanh tiến độ** `counts` = `{ total, audio, text, pending, locked, fetchFailed }`, cộng lại bằng `total`:
  - `audio` = `state = "co-audio"` và `fetch = null` và không lỗi job;
  - `text` = `fetch = null` còn lại;
  - `pending` = `chua-tai`; `locked` = `bi-khoa`; `fetchFailed` = `loi-tai`.
- **Bộ lọc job** `JobFilter = "active" | "done" | "failed" | "all"`, nhãn "Đang hoạt động", "Xong", "Có lỗi", "Tất cả":
  - `active` = `cho`, `dang-chay`, `tam-dung`; `done` = `xong`; `failed` = `xong-co-loi`; `da-huy` chỉ ở `all`;
  - danh sách job mỗi lần **50**.
- **Bộ lọc chương trong job** `JobItemFilter = "all" | "failed" | "open"`, nhãn "Tất cả", "Lỗi", "Chưa xong": `failed` = item `loi`; `open` = item khác `xong`.
- **Mô tả phạm vi job** (`scope`):
  - kind `auto` → `"<n> chương mới · tự động"`;
  - một truyện, vị trí liền nhau, n > 1 → `"ch. <min>–<max>"`; n = 1 → `"ch. <pos>"`;
  - còn lại → `"<n> chương đã chọn"`.
  - Nhãn truyện: 0 → `"(truyện đã xoá)"`; 1 → tên; k > 1 → `"<tên đầu> và <k-1> truyện khác"`.
- **CSP renderer:** thêm `media-src 'self' n2a-audio:`. Không mở `file:`.
- **Giữ các hook e2e đang có khi còn ý nghĩa:**
  - `ol.chapters`, `.chapters .title`, `.chapters .state.<state>`, `.provider-row`, `.ai-use`, `.discover-card`, `.job-item`, `.job-item-note`, `.story-card`;
  - nhãn `Chọn chương <n>`; nút "Mở thư mục audio", "Sửa truyện", "Xuất cài đặt...", "Nhập cài đặt...";
  - tiêu đề "Sao lưu và chuyển máy".
- Màu chỉ từ biến CSS trong `styles.css`. Nền dòng đã chọn và nền gợi ý dùng `color-mix(in srgb, var(--accent) 12%, transparent)`.
- Mỗi task kết thúc bằng `npm run typecheck && npx vitest run` xanh. Task chạm renderer còn chạy `npm run build:app`. Task cuối chạy `npm run check` và `npm run test:e2e:flows` + `npm run test:e2e:app`.

## Review Focus

1. **Tải lại trực tiếp giữa chừng:** đang ở trang 3 / bộ lọc "Chưa có audio" thì job chạy làm chương đổi nhóm. Trang không nhảy về 1, lựa chọn không mất, số đếm cập nhật (Task 6, test `keepsPageOnReload`).
2. **Xoá chương cuối của trang cuối** → hiện trang trước, không ra trang rỗng (Task 2, test `page past end returns last page`; Task 6 e2e).
3. **Tạo job từ lựa chọn có chương vừa vào job khác** → thông báo nêu số thực tế và số bị bỏ qua (`jobCreatedMessage` + `skippedText`), lựa chọn được xoá (Task 6 e2e bước "chọn qua 2 trang").
4. **Ngăn chương đang sửa dở, bấm J / › / ✕ / chọn dòng khác** → hỏi trước khi bỏ (`useCloseGuard`), không mất chữ (Task 7, e2e).
5. **"Đến chương #" với số ngoài 1..total, chữ, hoặc rỗng** → không làm gì, ô viền đỏ (Task 5 `jumpTarget`; Task 6).

---

### Task 1: Hàm thuần cho trang truyện (lõi)

**Files:**
- Create: `src/core/library/story-page.ts`
- Test: `src/core/library/story-page.test.ts`

**Interfaces:**
- Produces:
  - `type ChapterFilter = "all" | "todo" | "ok" | "attn" | "locked"`
  - `type ChapterGroup = Exclude<ChapterFilter, "all"> | "pending"`
  - `const PAGE_SIZES = [50, 100, 200] as const; const DEFAULT_PAGE_SIZE = 50`
  - `type GroupInput = { state: string; fetch: "chua-tai" | "bi-khoa" | "loi-tai" | null; job: { status: string } | null }`
  - `chapterGroup(c: GroupInput): ChapterGroup`
  - `isSelectable(c: GroupInput): boolean`
  - `inFilter(c: GroupInput, f: ChapterFilter): boolean`
  - `progressCounts(cs: GroupInput[]): { total; audio; text; pending; locked; fetchFailed }` (mọi trường `number`)
  - `filterCounts(cs: GroupInput[]): Record<ChapterFilter, number>`
  - `checkPageSize(size: unknown): 50 | 100 | 200` (ném `InputError`)
  - `paginate<T>(items: T[], page: number, size: number): { page: number; pages: number; total: number; items: T[] }`
  - `rangePreview(cs: (GroupInput & { position: number })[], from: number, to: number): { ok: false } | { ok: true; todo: number; done: number }`

- [ ] **Step 1: Viết test hỏng** trong `story-page.test.ts`:
  - `chapterGroup`: bảng 9 ca theo thứ tự trong Global Constraints. Ví dụ `{state:"co-audio", fetch:null, job:{status:"loi"}}` → `"attn"`; `{state:"chua-co-audio", fetch:null, job:{status:"cho"}}` → `"todo"`.
  - `isSelectable`: `fetch:null, job:null` → true; `job:{status:"dang-lam"}` → false; `job:{status:"loi"}` → true; `fetch:"bi-khoa"` → false.
  - `every chapter is in exactly one group`: một mảng trộn 12 chương. Tổng `filterCounts` của todo + ok + attn + locked + số `pending` bằng `filterCounts.all`. Tổng các trường của `progressCounts` (trừ `total`) bằng `total`.
  - `paginate`:
    - 120 phần tử, size 50: page 3 → `{ page: 3, pages: 3, total: 120 }` và 20 phần tử;
    - `page past end returns last page`: page 9 → page 3;
    - page 0 → 1;
    - mảng rỗng → `{ page: 1, pages: 1, total: 0, items: [] }`.
  - `checkPageSize`: 50 / 100 / 200 qua; 20, "50", 75 ném `InputError` với câu trong Global Constraints.
  - `rangePreview` giữ đúng kết quả của `rangeJobPreview` cũ trong `src/renderer/src/view.ts:191` (chép các ca của nó trong `view.test.ts`, đổi đầu vào sang số). Thêm: from > to → `{ ok: false }`; to > số chương → `{ ok: false }`.
- [ ] **Step 2:** `npx vitest run src/core/library/story-page.test.ts`. Expected: FAIL (module chưa có).
- [ ] **Step 3: Cài đặt** `story-page.ts`, không import `library.ts` (chỉ `./errors`).
- [ ] **Step 4:** chạy lại. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): nhóm trạng thái chương, đếm và phân trang cho trang truyện`.

### Task 2: `Library.storyPage`, `chapterIds`, `rangePreview` + IPC

**Files:**
- Modify: `src/core/library/library.ts` (cạnh `storyView`, khoảng dòng 622)
- Modify: `src/main/api.ts` (cạnh `story`, dòng 280; cạnh `createRangeJob`, dòng 388)
- Test: `src/core/library/story-page.test.ts` (thêm `describe("Library.storyPage")`, dùng `makeLibrary` / `addStory` / chương từ nguồn theo mẫu `sourced.test.ts`)
- Test: `src/main/controller.test.ts` (một ca IPC)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `type StoryChapter = Awaited<ReturnType<Library["storyView"]>>["chapterList"][number]`, export từ `library.ts`.
  - `Library.storyPage(slug: string, q: { filter: ChapterFilter; page: number; size: number })` → `Promise<Omit<StoryView, "chapterList"> & { counts; filterCounts; ready: number; page: number; pages: number; size: number; total: number; chapters: (StoryChapter & { selectable: boolean })[] }>`
    - `total` = số chương của bộ lọc;
    - `ready` = số chương chọn được và `state !== "co-audio"` (cho "Mọi chương chưa có audio (N chương sẵn sàng)").
  - `Library.chapterIds(slug: string, filter: ChapterFilter): Promise<number[]>`: id chương chọn được trong bộ lọc, theo vị trí.
  - `Library.rangePreview(slug: string, from: number, to: number)`: kết quả của `rangePreview` Task 1.
  - `Library.storyChapter(slug: string, position: number): Promise<StoryChapter & { selectable: boolean; total: number }>`: `NotFound` nếu không có.
  - IPC trong `api.ts`:
    - `storyPage(slug, filter, page, size)`: trả thêm `thumbnailRev` như `story`;
    - `chapterIds(slug, filter)`, `rangePreview(slug, from, to)`, `storyChapter(slug, position)`;
    - kiểm `filter` thuộc 5 giá trị, không thì `InputError("Bộ lọc không hợp lệ.")`.

- [ ] **Step 1: Viết test hỏng.**
  - Truyện 7 chương thường + 3 chương nguồn (một `bi-khoa`, một `loi-tai`, một `chua-tai`): `storyPage(slug, {filter:"all", page:1, size:50})` có `total 10`, `filterCounts.locked 1`, `counts.pending 1`, `chapters.length 10`, chương khoá `selectable false`.
  - 60 chương: `page 2, size 50` → 10 chương, chương đầu `position 51`; `page 5` → `page 2`.
  - `size 30` → ném `InputError`.
  - `chapterIds(slug, "todo")` không chứa chương đang trong job `cho` (tạo bằng `createJob`).
  - `rangePreview(slug, 1, 4)` khớp `createJob({range})`: `todo` bằng `chapters.length` của job tạo ra sau đó.
  - `storyChapter(slug, 3).position === 3` và `total` đúng; vị trí 999 → `NotFound`.
  - controller: `call("storyPage", "truyen-a", "all", 1, 50)` trả `chapters` và `counts`; `call("storyPage", "truyen-a", "xyz", 1, 50)` báo lỗi "Bộ lọc không hợp lệ.".
- [ ] **Step 2:** chạy hai file test. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `storyPage` gọi `storyView` rồi dùng hàm Task 1 (chấp nhận được theo spec 4.1). Không viết SQL lọc riêng.
- [ ] **Step 4:** chạy lại. Expected: PASS. Sau đó `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(library): lấy chương theo trang, id theo bộ lọc, xem trước khoảng chương`.

### Task 3: Job theo trang, mô tả phạm vi + IPC

**Files:**
- Create: `src/core/library/job-page.ts`, test `src/core/library/job-page.test.ts`
- Modify: `src/core/library/library.ts` (cạnh `listJobs` / `getJob`, khoảng dòng 1578–1603), `src/main/api.ts` (cạnh `jobs` / `job`, dòng 390)

**Interfaces:**
- Produces:
  - `type JobFilter = "active" | "done" | "failed" | "all"`; `jobGroup(status: string): Exclude<JobFilter, "all"> | null` (`da-huy` → null).
  - `type JobItemFilter = "all" | "failed" | "open"`.
  - `jobScope(j: { kind: string; count: number; minPos: number | null; maxPos: number | null; stories: number }): string`.
  - `Library.jobPage(q: { filter: JobFilter; limit: number; offset: number })` →
    - `{ jobs: (JobSummary & { stories: { slug: string; name: string }[]; scope: string })[]; filterCounts: Record<JobFilter, number>; active: { done; running; waiting; failed }; runningJob: (JobSummary & { stories; scope }) | null; hasMore: boolean }`;
    - `JobSummary` = kiểu trả về của `jobSummary` hiện có;
    - `limit` mặc định 50;
    - `active` cộng item `xong` / `dang-lam` / `cho` / `loi` của mọi job thuộc nhóm `active`.
  - `Library.jobItems(id: number, q: { filter: JobItemFilter; page: number; size: number })` → `{ ...ReturnType<getJob> without items, stories, scope, counts: Record<JobItemFilter, number>, page, pages, size, total, items }`. Item cùng hình dạng phần tử `getJob().items`.
  - IPC: `jobPage(filter, offset)`, `jobItems(id, filter, page, size)`.
- Nhãn truyện (`storiesLabel`) làm ở renderer (Task 5), không ở đây.

- [ ] **Step 1: Viết test hỏng.**
  - `jobScope`:
    - `{kind:"auto", count:8}` → `"8 chương mới · tự động"`;
    - `{kind:"manual", count:20, minPos:1, maxPos:20, stories:1}` → `"ch. 1–20"`;
    - count 1, pos 7 → `"ch. 7"`;
    - `{count:7, minPos:3, maxPos:40, stories:1}` → `"7 chương đã chọn"`;
    - `stories:2` → `"<n> chương đã chọn"`.
  - `jobGroup`: 6 trạng thái theo Global Constraints.
  - `jobPage`:
    - 3 job (một `cho`, một `xong`, một `da-huy`, sửa status bằng `c.lib.db.run`): `filterCounts` = `{active:1, done:1, failed:0, all:3}`; `filter:"active"` chỉ trả job `cho`;
    - `stories[0].name` đúng; `hasMore` false;
    - 55 job → trang đầu 50, `hasMore` true, `offset:50` trả 5.
  - `jobItems`: job 60 chương, 2 item đặt `loi` → `counts.failed 2`; `filter:"failed"` trả 2; `page 2, size 50` trả 10.
- [ ] **Step 2:** chạy. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Một câu SQL gom theo `job_id` cho số chương, min/max `position`, số truyện; một câu lấy danh sách truyện. `jobItems` dùng `getJob` rồi lọc + `paginate` (Task 1).
- [ ] **Step 4:** chạy lại + `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(library): job theo trang, lọc, tên truyện và mô tả phạm vi`.

### Task 4: Phát audio chương qua scheme `n2a-audio:`

**Files:**
- Modify: `src/core/library/library.ts` (thêm `chapterAudioPath`)
- Create: `src/main/audio-protocol.ts`, test `src/main/audio-protocol.test.ts`
- Modify: `src/main/index.ts` (đăng ký trước `app.whenReady`, dòng 235; `handle` trong `whenReady`)
- Modify: `src/renderer/index.html` (CSP)

**Interfaces:**
- Produces:
  - `Library.chapterAudioPath(id: number): string | null`: đường dẫn `.mp3` trong `outDir(story)`; null nếu chương không có `audio_file` hay file không tồn tại.
  - `parseAudioUrl(url: string): number | null`: nhận `n2a-audio://chapter/<id>` (query tuỳ ý), trả id nguyên dương, còn lại null.
  - `audioUrl(id: number, audioFile: string): string` = `` `n2a-audio://chapter/${id}?v=${encodeURIComponent(audioFile)}` ``. Export từ `src/shared/ipc.ts` để renderer dùng.
  - Scheme đăng ký với `{ standard: true, secure: true, stream: true }`. Handler gọi `controller.library?.chapterAudioPath(id)`; null → `new Response("", { status: 404 })`; có → `net.fetch(pathToFileURL(p).toString())`.

- [ ] **Step 1: Viết test hỏng.**
  - `parseAudioUrl`: `"n2a-audio://chapter/12?v=a"` → 12; `"n2a-audio://chapter/0"`, `"n2a-audio://chapter/../x"`, `"n2a-audio://other/1"`, `"file:///etc/passwd"` → null.
  - Trong `library.test.ts`: chương chưa render → `chapterAudioPath` null; sau `run(c.lib)` → đường dẫn tồn tại, kết thúc `.mp3`, nằm trong `outDir`.
- [ ] **Step 2:** chạy. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** CSP thành `default-src 'self'; script-src 'self'; img-src 'self' data:; media-src 'self' n2a-audio:`.
- [ ] **Step 4:** chạy lại; `npm run build:app`. Expected: PASS, build xanh.
- [ ] **Step 5: Commit** `feat(main): phát audio chương qua scheme n2a-audio`.

### Task 5: Kit giao diện dùng chung + hàm view

**Files:**
- Create: `src/renderer/src/kit.tsx`
- Modify: `src/renderer/src/view.ts`, `src/renderer/src/view.test.ts`, `src/renderer/src/styles.css`

**Interfaces:**
- Produces (`view.ts`, thuần, có test):
  - `pageButtons(page: number, pages: number): (number | "…")[]`: luôn có 1 và `pages`, ±2 quanh `page`, "…" khi hở. Ví dụ `(4, 73)` → `[1, 2, 3, 4, 5, 6, "…", 73]`; `(1, 1)` → `[1]`; `(37, 73)` → `[1, "…", 35, 36, 37, 38, 39, "…", 73]`.
  - `jumpTarget(input: string, total: number, size: number): { position: number; page: number } | null`: chỉ số nguyên 1..total (bỏ khoảng trắng), `page = ceil(position / size)`.
  - `statusOf(c: StoryChapter & { selectable: boolean }, downloadingId: number | null): { tone: DotTone; text: string; action?: "redo" | "retry-tts" | "retry-fetch" | "open-job" } | null`. `null` = dòng yên lặng (nhóm `todo`, không job). Chữ:
    - có audio: `"Có audio · <m:ss>"`, lấy từ `durationS`;
    - lệch: `"Lệch nội dung"` hoặc lý do theo `REASON`;
    - mất file: `"Mất file audio"`;
    - job chờ: `"Chờ ở job #<n>"`; job chạy: `"Đang tạo · đoạn <d>/<t>"`; job lỗi: `"Lỗi TTS"`;
    - fetch: `"Bị khoá"`, `"Lỗi tải"`, `"Đang tải"`, `"Chưa tải"`.
  - `type DotTone = "ok" | "warn" | "run" | "err" | "lock" | "none"`.
  - `storiesLabel(stories: { name: string }[]): string` theo Global Constraints.
  - `selectionPages(ids: Set<number>, positions: Map<number, number>, size: number): number`: số trang khác nhau. `positions` là id → vị trí, renderer giữ cho các chương đã từng thấy.
- Produces (`kit.tsx`, mỗi thành phần một hàm, class CSS cùng tên kebab):
  - `PageHead({ title, sub?, actions?, children? })`
  - `SegmentBar({ parts: { value: number; tone: DotTone | "stripe"; label: string }[]; total?: string })`: đoạn bằng 0 không vẽ.
  - `FilterTabs<T extends string>({ value: T; options: { id: T; label: string; count?: number }[]; onChange })`: `role="tablist"`.
  - `StatusDot({ tone, children, className? })`
  - `Pager({ page, pages, total, from, to, size?, sizes?, onPage, onSize? })`: chữ "Hiển thị <from>–<to> / <total>", ‹ ›, `"<n> / trang"`.
  - `Drawer({ label, onClose, children, footer?, guard? })`: `role="dialog"` + `aria-label={label}`; Esc gọi `onClose` qua `guard` nếu có; thêm class `drawer-open` vào `.app` khi mở.
  - `MenuButton({ label, icon?, primary?, items: { label; icon?; danger?; disabled?; onClick }[] | ReactNode })`: đóng khi bấm ngoài / Esc.
- Lấy CSS từ hai file bản xem trước, đổi tên class cho khớp, dùng biến màu đang có.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts` cho `pageButtons` (3 ví dụ trên + `(2, 3)` → `[1, 2, 3]`), `jumpTarget` (`"350"`, 3635, 50 → `{position:350, page:7}`; `"0"`, `"abc"`, `""`, `"4000"` → null; `" 51 "`, size 50 → page 2), `statusOf` (một ca mỗi nhánh, gồm `todo` → null), `storiesLabel` (0 / 1 / 3), `selectionPages`.
- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** các hàm view và `kit.tsx` + CSS.
- [ ] **Step 4:** test PASS; `npm run typecheck && npm run build:app`.
- [ ] **Step 5: Commit** `feat(ui): kit dùng chung (PageHead, SegmentBar, FilterTabs, StatusDot, Pager, Drawer, MenuButton)`.

### Task 6: Trang truyện mới

**Files:**
- Modify: `src/renderer/src/StoryScreen.tsx` (viết lại phần màn; `ChapterEditor` để nguyên tới Task 7), `src/renderer/src/App.tsx`, `src/renderer/src/styles.css`
- Modify: `src/renderer/src/view.ts` + `view.test.ts`: **xoá** `visibleWindow`, `WINDOW_FROM`, `CHAPTER_ROW_HEIGHT`, `rangeJobPreview`, `storyStats`, `sourceHeader` cùng test của chúng (nếu không còn ai dùng).
- Modify e2e: `scripts/e2e/flows/range-job.mjs`, `cache.mjs`, `discover.mjs`, `story-dialog.mjs`, `scripts/e2e/app.mjs` (chỗ dùng "Thêm chương .txt", ô "Từ chương" / "đến")
- Create e2e: `scripts/e2e/flows/paging.mjs`, thêm `"paging"` vào mảng `flows` trong `run-all.mjs`

**Interfaces:**
- Consumes: IPC Task 2; kit + view Task 5.
- Produces:
  - `type StoryViewState = { filter: ChapterFilter; page: number; size: number }`;
  - `StoryScreen` nhận thêm `view: StoryViewState` và `setView(v: StoryViewState)`. `App` giữ `useRef(new Map<string, StoryViewState>())` theo slug, mặc định `{ filter: "all", page: 1, size: 50 }`.

**Hành vi phải có** (spec 4.2, bản xem trước v3):
- `main.story` là flex cột cao 100%, chỉ `.chapters-body` cuộn.
- `useLive(() => api.storyPage(slug, view.filter, view.page, view.size), [slug, view.filter, view.page, view.size])`. Khi kết quả trả `page` khác `view.page` thì gọi `setView` theo `page` trả về.
- **Khung đầu:**
  - ảnh bìa, nút quay lại + tên;
  - dòng meta: tên nguồn, link "↗ mở trang gốc" (thay chip URL), chip giọng, chip tốc độ;
  - thanh `SegmentBar` 5 đoạn từ `counts`;
  - dòng tải mục lục, "Thử lại các chương lỗi", `fetch-alert` giữ nguyên;
  - `MenuButton` "Tạo audio": "Mọi chương chưa có audio" (dòng nhỏ "`<ready>` chương sẵn sàng · bỏ qua chương bị khoá", gọi `createMissingJob`), và "Theo khoảng chương" với hai ô `aria-label` "Từ chương" / "đến" + nút "Tạo audio (`<todo>` chương)[ (bỏ qua `<done>` đã có)]" dùng `rangePreview` (gọi khi cả hai ô là số);
  - "Mở thư mục audio", "Sửa truyện";
  - menu ⋯: "Thêm chương .txt" (tắt khi khoá mục lục), "Xoá truyện". Không có lệnh tải lại mục lục nên không thêm mục đó (spec 4.2).
- **Thanh công cụ:**
  - `FilterTabs` từ `filterCounts`;
  - ô "Đến chương #" dùng `jumpTarget`: `setView({filter:"all", page, size})`, sau khi có dữ liệu thì `scrollIntoView({block:"center"})` dòng đó và thêm class `flash` 1,5 s; không hợp lệ → class `invalid` trên ô.
- **Bảng:**
  - đầu bảng có ô "Chọn cả trang";
  - khi có lựa chọn: "`<n>` chương đã chọn[ · trên `<k>` trang]" + nút "Tạo audio" (`api.createJob(slug, [...selected])`) + "Bỏ chọn";
  - dòng gợi ý "Chọn tất cả `<N>` chương khớp bộ lọc “`<nhãn>`”" khi mọi chương chọn được trên trang đã tick và `N` (số `chapterIds` của bộ lọc) lớn hơn số đã chọn trong bộ lọc. `N` lấy bằng `api.chapterIds` khi dòng gợi ý cần hiện; bấm thì thêm các id đó vào lựa chọn.
- **Dòng** `li` (giữ `ol.chapters`; chương `bi-khoa` có class `locked`, chữ mờ): ô tick (khi `selectable`, `aria-label` "Chọn chương `<n>`"), `.pos`, `button.title`, `StatusDot` với `className={"state " + c.state}` (giữ hook e2e) theo `statusOf`, nút hành động nhỏ theo `action`, công cụ khi rê chuột (tay kéo — ẩn khi `s.source`, sửa, xoá).
- Bấm dòng (không phải ô tick / nút) → tạm thời mở `ChapterEditor` cũ; Task 7 thay bằng ngăn.
- **Lựa chọn:** `Set<number>` sống qua đổi trang / bộ lọc / tải lại; xoá chương thì bỏ id đó; tạo job xong thì xoá hết. Shift+click chỉ trong trang. Kéo thả và ↑ / ↓ giữ như cũ; ↑ ở dòng đầu trang hay ↓ ở dòng cuối trang thì đổi `page` theo vị trí mới.
- `Pager` ở đáy khung bảng; đổi trang thì cuộn `.chapters-body` về 0; đổi bộ lọc / cỡ thì `page: 1`.

- [ ] **Step 1: Viết e2e hỏng** `paging.mjs`:
  - thêm 120 chương bằng `tools.addChapter` (`autoJob:false`), vào truyện;
  - "Hiển thị 1–50 / 120" hiện, `.chapters li` đúng 50;
  - `document.scrollingElement.scrollHeight <= innerHeight` (trang không cuộn) và `.chapters-body` có `scrollHeight > clientHeight`;
  - bấm trang 3 → 20 dòng;
  - "Đến chương #" gõ `75` Enter → trang 2, dòng 75 có class `flash`;
  - tick chương 51, sang trang 1, tick chương 1 → đầu bảng ghi "2 chương đã chọn · trên 2 trang"; bấm "Tạo audio" → toast `Đã tạo job #… với 2 chương.`, DB job có đúng 2 item;
  - "Chọn cả trang" ở trang 1 → hiện "Chọn tất cả 120 chương khớp bộ lọc “Tất cả”"; bấm → "120 chương đã chọn";
  - `keepsPageOnReload`: ở trang 2, tạo job bằng `tools.createJob` cho chương 60 → vẫn trang 2, chương 60 hiện "Chờ ở job #…", không có ô tick;
  - xoá hết chương trang 3 bằng `tools` → danh sách về trang 2.
- [ ] **Step 2:** sửa các flow cũ theo giao diện mới:
  - "Thêm chương .txt" nằm trong menu ⋯;
  - ô khoảng chương nằm trong menu "Tạo audio";
  - chữ nút khoảng chương giữ nguyên dạng "Tạo audio (3 chương) (bỏ qua 1 đã có)".
  
  Chạy `npm run build:e2e-tools && npm run build:app && N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/paging.mjs`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** trang truyện như phần Hành vi.
- [ ] **Step 4:** `npm run typecheck && npx vitest run && npm run build:app && npm run test:e2e:flows`. Expected: PASS (gồm `paging`, `range-job`, `cache`, `discover`, `story-dialog`).
- [ ] **Step 5: Commit** `feat(ui): trang truyện phân trang, lọc, đến chương, chọn qua nhiều trang`.

### Task 7: Ngăn nội dung chương

**Files:**
- Create: `src/renderer/src/ChapterDrawer.tsx`
- Modify: `src/renderer/src/StoryScreen.tsx` (xoá `ChapterEditor`, mở ngăn theo `openPos: number | null`)
- Modify e2e: `scripts/e2e/app.mjs` (các check "Sửa chương" ở dòng ~134 và ~279), thêm vào `paging.mjs`

**Interfaces:**
- Consumes:
  - `api.storyChapter(slug, position)`, `api.chapterText(id)`, `api.setChapterTitle`, `api.updateChapterText`, `api.updateChapterFile`, `api.retryFetch`, `api.moveChapter`, `api.deleteChapter`, `api.createJob`;
  - `audioUrl` (Task 4); `Drawer`, `MenuButton`, `StatusDot` (Task 5).
- Produces: `ChapterDrawer({ slug, position, total, sourceUrl, locked, onNavigate(position: number), onClose, openJob(id) })`.

**Hành vi** (spec 4.3):
- `Drawer` có `label` `"Chương <n>"`. Đầu ngăn: ‹ ›, "Chương `<n>` / `<total>`", menu ⋯, ✕.
  - J / K / Esc khi focus không ở `input` / `textarea` / `select`.
  - Mọi lối rời (‹ › J K ✕ Esc, bấm dòng khác) đi qua `useCloseGuard(dirty, closeMessage("chapter"))`.
- **Thông tin:** tên, `StatusDot`, "`<x>` chữ" (đếm từ văn bản bằng `split(/\s+/)`), tên nguồn nếu có, nhãn cache giọng (`voiceCacheBadge`).
- **Theo trạng thái:**
  - có audio / lệch: `<audio controls src={audioUrl(id, audioFile)}>` + nút mở thư mục (`openStoryFolder`);
  - job chạy: tiến độ đoạn + "Xem job #`<n>`";
  - job lỗi: lý do.
- **Thẻ "Đọc" / "Sửa"** (`role="tab"`):
  - Sửa: ô "Tiêu đề", ô "Nội dung", Huỷ / Lưu, như logic `ChapterEditor` cũ;
  - khi chương có audio, ghi "Lưu nội dung mới sẽ làm audio hiện có thành “lệch”.".
- **Nút chân:** "Tạo audio chương này" / "Tạo lại audio" / "Thử lại" / "Xem job #`<n>`".
- **Menu ⋯:**
  - "Upload lại file .txt…";
  - "Tải lại từ nguồn" (khi `fetch === "loi-tai"` hoặc truyện có nguồn và chương có `sourceUrl`; gọi `retryFetch`);
  - "Chuyển đến vị trí…" (Modal nhỏ một ô số, gọi `moveChapter`, sau đó `onNavigate(vị trí mới)`);
  - "Xoá chương" (confirm như cũ).
  - Các mục sửa tắt khi `locked` (đang tải mục lục).
- **Chương `bi-khoa`:** không có thẻ; câu "Chương này bị khoá trên `<nguồn>` nên n2a không tải được nội dung.", nút "Mở trên trang gốc" (`sourceUrl` chương, không thì của truyện, mở bằng cách app đang mở link ngoài), gợi ý upload .txt.
- Khi ngăn mở: `.app` có class `drawer-open` (lề phải 460px); dòng đang mở có class `open`; nếu vị trí thuộc trang khác của bộ lọc hiện tại thì `setView` sang trang đó (`ceil(position / size)` chỉ đúng với bộ lọc "Tất cả"; với bộ lọc khác giữ trang, không tô dòng).

- [ ] **Step 1: Viết e2e hỏng.**
  - `paging.mjs`:
    - bấm dòng chương 50 → `dialog` "Chương 50";
    - phím `j` → "Chương 51" và danh sách sang trang 2;
    - thẻ "Sửa", gõ vào ô Nội dung, bấm `k` → hộp "Xác nhận" hiện; "Bỏ thay đổi" → "Chương 50".
  - Sửa `app.mjs`: chỗ chờ `dialog "Sửa chương 1"` thành `dialog "Chương 1"` + bấm thẻ "Sửa". Giữ nguyên ý của các check (Esc hỏi khi đã gõ).
  - Thêm check: chương đã render có `audio` với `src` bắt đầu `n2a-audio://`, và `readyState > 0` sau 3 s.
- [ ] **Step 2:** build + chạy flows. Expected: FAIL ở các check mới.
- [ ] **Step 3: Cài đặt** `ChapterDrawer`; xoá `ChapterEditor`.
- [ ] **Step 4:** `npm run typecheck && npx vitest run && npm run build:app && npm run test:e2e:flows && npm run test:e2e:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): ngăn nội dung chương thay hộp sửa chương`.

### Task 8: Màn Job

**Files:**
- Modify: `src/renderer/src/JobsScreen.tsx`, `src/renderer/src/styles.css`
- Modify e2e: `scripts/e2e/app.mjs` (khoảng dòng 206, `.job-item`, `.job-item-note`)

**Interfaces:**
- Consumes: `api.jobPage`, `api.jobItems` (Task 3); `storiesLabel`, kit (Task 5); các lệnh job đang có (`retryJob`, `retryFailed`, `topJob`, `cancelJob`, `deleteJob`, `retryChapter`, `pauseQueue`, `resumeQueue`, `queueStatus`).

**Hành vi** (spec 4.4, bản xem trước các tab):
- **`PageHead` "Job":**
  - trạng thái hàng chờ (từ `queueStatus`), nút "Tạm dừng" / "Tiếp tục";
  - dòng "Job #`<id>` · `<storiesLabel>` · chương `<xong+1>`/`<tổng>`" từ `runningJob`;
  - `SegmentBar` từ `active` (xong / đang làm / chờ / lỗi) + "`<n>` job trong hàng chờ".
- **"Đang tải chương từ nguồn":** dòng gọn thay `DownloadsBlock`, cùng dữ liệu `downloadsStatus`, bấm mở truyện; ẩn khi rỗng.
- **`FilterTabs` job** từ `filterCounts`. Mặc định `active`; nếu `filterCounts.active === 0` ở lần tải đầu thì `all`.
- **Danh sách trái** (`button.job-item`):
  - dòng 1: tên (`storiesLabel`) + `StatusDot` trạng thái job;
  - dòng 2: `#id`, `scope`, `<xong>/<tổng>`, thời điểm;
  - thanh nhỏ khi `dang-chay`;
  - "Xem thêm" khi `hasMore` (nối thêm `offset`).
- **Chi tiết phải:**
  - các nút như cũ;
  - dòng mô tả: truyện · `scope` · "tạo tay" / "tự động" · lúc tạo;
  - `SegmentBar` 4 màu; `FilterTabs` "Tất cả / Lỗi / Chưa xong"; `Pager` (50);
  - dòng chương: vị trí, tên, `StatusDot` (xong: chấm xanh + giờ kết thúc nếu có; đang làm: thanh đoạn "đoạn d/t"; lỗi: `.job-item-note` lý do + "Chạy lại chương").

- [ ] **Step 1: Viết e2e hỏng** (trong `app.mjs`, sau check job đang có):
  - màn Job có tab "Đang hoạt động" và "Tất cả";
  - `.job-item` đầu tiên chứa tên truyện "Truyện thử";
  - bấm tab "Có lỗi" → chỉ còn job có lỗi;
  - chi tiết job có "Hiển thị 1–".
- [ ] **Step 2:** build + chạy. Expected: FAIL.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4:** typecheck, vitest, build, `npm run test:e2e:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): màn Job theo bố cục mới, lọc và phân trang`.

### Task 9: Discover + ngăn chi tiết truyện

**Files:**
- Modify: `src/renderer/src/DiscoverScreen.tsx`, `src/renderer/src/StoryDetail.tsx` (đổi `Modal` → `Drawer`), `src/main/api.ts` (thêm `savedSourceUrls`), `src/renderer/src/styles.css`
- Test: `src/main/controller.test.ts` (một ca `savedSourceUrls`)
- Modify e2e: `scripts/e2e/flows/discover.mjs`

**Interfaces:**
- Produces: IPC `savedSourceUrls(): string[]`, gồm `source_url` của mọi truyện có `source` không null.

**Hành vi** (spec 4.5):
- **`PageHead` "Discover":**
  - dòng giới thiệu;
  - ô tìm (`aria-label` "Tìm truyện", placeholder "Tên truyện hoặc tác giả…") + "Tìm";
  - chip nguồn (`aria-pressed`) lọc nguồn **trong màn** (state cục bộ, không gọi `setSourceEnabled`);
  - "Làm mới đề xuất".
- **Kệ:** `ul.discover-row` cuộn ngang; tiêu đề `h2` = tên hàng, tên nguồn bên phải; nguồn lỗi = một dòng lỗi + "Thử lại".
- **Kết quả tìm:** khối theo nguồn như hiện nay (`searchState`), cùng kiểu thẻ.
- **Thẻ:** `button.discover-card`; nhãn "✓ Đã lưu" khi `url` ∈ `savedSourceUrls()` (tải một lần khi vào màn và sau khi lưu).
- **Ngăn chi tiết** (`Drawer` `label` = tên truyện):
  - ảnh bìa, tên, `storyDetailLine`, dòng thông tin, khung lưu ý "Chỉ tải chương miễn phí (thường khoảng 20 chương đầu).", mô tả;
  - nút "Lưu vào thư viện" hoặc "Đã lưu" + "Mở truyện" (giữ chữ cũ).

- [ ] **Step 1: Viết test hỏng.**
  - controller: sau `saveFromSource` giả (theo mẫu `sourced.test.ts`), `call("savedSourceUrls")` chứa URL đó.
  - `discover.mjs`: thẻ đã lưu có chữ "Đã lưu"; bấm thẻ mở `dialog` tên truyện, có nút "Mở truyện"; Esc đóng ngăn.
- [ ] **Step 2:** chạy. Expected: FAIL.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4:** typecheck, vitest, build, `npm run test:e2e:flows`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): Discover theo bố cục mới, ngăn chi tiết truyện, nhãn Đã lưu`.

### Task 10: Cài đặt

**Files:**
- Modify: `src/renderer/src/SettingsScreen.tsx`, `src/renderer/src/styles.css`, `src/main/api.ts` (thêm `storiesBySource`)
- Test: `src/main/controller.test.ts`
- Modify e2e nếu cần: `scripts/e2e/flows/import-export.mjs`, `scripts/e2e/app.mjs` (khoảng 403–480)

**Interfaces:**
- Produces: IPC `storiesBySource(): Record<string, number>`.

**Hành vi** (spec 4.6), giữ nguyên mọi lệnh và hộp thoại đang có:
- **Bố cục:**
  - `PageHead` "Cài đặt" + đường dẫn thư viện;
  - lưới hai cột: mục lục trái `nav` dính trên (5 mục, bấm thì `scrollIntoView`; mục đang thấy được tô bằng `IntersectionObserver`), thẻ phải.
- **Đọc mặc định:**
  - "Giọng" + "Đổi giọng…" (`setEditing({kind:"tts", id: d.provider})`);
  - "Tốc độ" ô + "Lưu" (logic `save` cũ);
  - "Tự tạo job cho chương mới" công tắc (`input type="checkbox" role="switch"`).
- **Provider:**
  - một thẻ, `FilterTabs` "Đọc (TTS)" / "Tạo ảnh" / "Văn bản" có số; "＋ Thêm" theo loại;
  - dòng `li.provider-row` giữ nội dung cũ (★ `.ai-use`, trạng thái, Sửa / Giọng / Xoá — hiện khi rê chuột **và** khi focus trong dòng);
  - `aiGroupNote` dưới danh sách.
- **Nguồn truyện:** công tắc + "`<n>` truyện trong thư viện".
- **Thư viện & bộ nhớ:** thư mục + "Đổi…"; "Giữ file tạm (giờ)" ô + Lưu; cache: dòng dung lượng + nút "Dọn `<x>`" (logic `clean` cũ).
- **Sao lưu và chuyển máy:** giữ tiêu đề và hai nút "Xuất cài đặt..." / "Nhập cài đặt...".

- [ ] **Step 1: Viết test hỏng.** Controller: `storiesBySource` đếm đúng một truyện nguồn giả. Trong e2e `app.mjs` hiện có, thêm: mục lục có 5 mục; bấm "Provider" → tab "Tạo ảnh" hiện được `.provider-row` "Gemini ảnh" (đổi các check ảnh / văn bản: bấm tab tương ứng trước khi tìm dòng).
- [ ] **Step 2:** chạy. Expected: FAIL.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4:** typecheck, vitest, build, `npm run test:e2e:app && npm run test:e2e:flows`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): Cài đặt có mục lục, provider gộp một khối`.

### Task 11: Kiểm tra cuối

- [ ] **Step 1:** `npm run check`. Expected: xanh.
- [ ] **Step 2:** `npm run test:e2e:flows && npm run test:e2e:app`. Expected: xanh.
- [ ] **Step 3: Thủ công** với thư viện có Huyền Giám Tiên Tộc (3.635 chương):
  - chuyển trang và đổi bộ lọc khi đang tải chương: không giật (mỗi lần tải lại < 200 ms trong DevTools Performance);
  - phát và tua audio một chương trong ngăn;
  - cửa sổ 1366×768: thanh trang vẫn thấy.
  
  Ghi kết quả vào mô tả PR.
- [ ] **Step 4:** grep không còn `visibleWindow`, `ChapterEditor`, `DownloadsBlock`, `selbar`. Commit nếu có dọn dẹp: `chore(ui): dọn phần thay thế`.
