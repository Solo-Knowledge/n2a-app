# Giai đoạn 6b — Giữ truyện khớp với nguồn: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Truyện lưu từ nguồn được kiểm tra với nguồn (chương mới, hết khoá, tiêu đề, không còn ở nguồn, thứ tự) và đồng bộ nội dung mà không ghi đè chương sửa tay.

**Architecture:** Schema 11 thêm cột trạng thái đồng bộ. Logic thuần (mục lục có tin được không, kế hoạch áp dụng mục lục, quyết định đồng bộ) nằm trong `src/core/library/source-sync.ts`. Phần gọi nguồn (`checkStory`, `syncStory`) nằm trong `src/core/library/source-check.ts` và chạy trong vòng `runDownloads` của 6a, với ba loại việc được suy ra từ DB. `Controller` đặt lịch tự kiểm, mở IPC và gửi thông báo; renderer thêm hàng công cụ và nhãn.

**Tech Stack:** TypeScript, `node:sqlite`, Electron, React, Vitest, Playwright (e2e flows).

**Spec:** [docs/superpowers/specs/2026-12-14-giai-doan-6b-dong-bo-nguon-design.md](../specs/2026-12-14-giai-doan-6b-dong-bo-nguon-design.md). Đọc spec trước; plan chỉ ghi các quyết định spec để ngỏ và cách chia việc.

## Global Constraints

- Schema mới là **11**: thêm phần tử thứ ba vào `MIGRATIONS` trong `src/core/library/store.ts`; không sửa phần tử cũ. `LibraryTooOld` cho 1..8, `LibraryTooNew` cho > 11.
- Hằng số (export từ `src/core/library/source-sync.ts`):
  - `CHECK_INTERVAL_MS = 12 * 3600_000`;
  - `DUE_SCAN_MS = 10 * 60_000`;
  - `AUTO_AUDIO_CAP = 50`;
  - `TRUST_MIN_RATIO = 0.5`.
- Quy tắc 5 khoá liên tiếp dùng lại `LOCKED_STREAK` của `downloads.ts`; không tạo hằng số thứ hai.
- `core/library` không import Electron; `core/sources` không đổi giao diện `Source`.
- Mọi ghi văn bản: file tạm rồi đổi tên (như `storeFetchedText`). Ghi văn bản khi đồng bộ có điều kiện `WHERE text_hash = <giá trị lúc đọc>`.
- Không bao giờ tạo lại audio tự động. Nội dung đổi chỉ làm chương thành `lech` (qua `audio_text_hash` có sẵn).
- Câu chữ hiện cho người dùng bằng tiếng Việt, theo ví dụ trong spec 4.3, 4.5, 4.7.
- **Hai quyết định plan chốt thay cho "để lại cho người xây dựng" của spec:**
  - "+N mới" lưu bằng cột `chapters.is_new` (0/1), không dùng cột `stories.new_chapters`. Số "+N" là `COUNT(is_new)`; "Đã xem" đặt về 0. Lý do: chấm "mới" trên từng chương và con số không thể lệch nhau.
  - "Thử mở lại" lưu bằng cột `chapters.force_open` (0/1).
- `syncSource` chia hai bước: `previewSync(slug, range?)` trả `{ chapters, seconds }` với `seconds = chapters × 1`; `syncSource(slug, range?)` đặt cờ.

## Review Focus

1. **Lần kiểm bị ngắt giữa lúc tải chương mới hoặc mở tường khoá, sau khi mục lục đã áp dụng.** Mong đợi: phần đã áp dụng giữ nguyên, `check_wanted` về 0 (mục lục đã xong), chương mới còn `chua-tai` được việc tải bình thường làm tiếp. Không áp dụng lại mục lục hai lần. Test ở Task 5.
2. **Người dùng xoá chương, sửa văn bản hay đổi tiêu đề trong lúc lần kiểm đang đọc mục lục.** Mong đợi: giao dịch áp dụng đọc lại DB, nên chương vừa xoá không quay lại (bia mộ) và tiêu đề vừa đổi không bị ghi đè. Test ở Task 4.
3. **Truyện bị xoá trong lúc kiểm hay đồng bộ.** Mong đợi: không ghi gì, không ném lỗi ra ngoài, vòng chuyển sang việc khác (như 6a). Test ở Task 5 và Task 6.
4. **Tắt nguồn khi đang có `check_wanted`/`sync_wanted`.** Mong đợi: không gọi nguồn; cờ giữ nguyên, bật lại thì chạy tiếp. Test ở Task 7.
5. **Chương thêm tay bằng `.txt` vào truyện từ nguồn, rồi nguồn đổi thứ tự.** Mong đợi: chương thêm tay đi theo chương neo đứng trước nó; đứng đầu thì giữ ở đầu. Test ở Task 3.

---

### Task 1: Schema 11

**Files:**
- Modify: `src/core/library/store.ts` (`MIGRATIONS`)
- Modify: `src/core/library/test-helpers.ts` (thêm `makeV10Library`)
- Modify: `scripts/smoke.mjs`
- Test: `src/core/library/open.test.ts`

**Interfaces:**
- Produces:
  - `SCHEMA_VERSION === 11`;
  - các cột của spec 4.1, **trừ** `stories.new_chapters` (thay bằng `chapters.is_new`, xem Global Constraints);
  - thêm `chapters.is_new INTEGER NOT NULL DEFAULT 0` và `chapters.force_open INTEGER NOT NULL DEFAULT 0`;
  - bảng `source_removed(story_id, source_url)`;
  - `makeV10Library(root: string, seed?: (db: Db) => void, o?: { wal?: boolean }): Promise<void>`, như `makeV9Library` nhưng dừng ở bước 2.

- [ ] **Step 1: Viết test hỏng** trong `open.test.ts`:
  - `test("a phase-6a library (schema 10) is lifted to 11 with its data intact")`:
    - `makeV10Library` với một truyện `source = 'webnovel-vn'`, `toc_done = 1`, `created_at = 500`;
    - chương 1: có văn bản `text_hash = 'h1'`, `title = 'Một'`, `source_url` có giá trị;
    - chương 2: `fetch_state = 'bi-khoa'`, `title = 'Hai'`;
    - chương 3: thêm tay, `source_url = NULL`;
    - mở bằng `makeLibrary` cùng thư mục.
  - Kiểm:
    - `user_version = 11`;
    - chương 1: `source_hash = 'h1'`, `source_title = 'Một'`;
    - chương 2: `source_hash IS NULL`, `source_title = 'Hai'`;
    - chương 3: `source_title IS NULL`;
    - truyện: `checked_at = 500`, `auto_check = 1`, `auto_audio = 0`, `check_wanted = 0`;
    - `source_removed` rỗng.
  - Cùng test với `{ wal: true }` (`test.each([false, true])`).
  - Sửa hai chỗ đang kỳ vọng `toBe(10)` (dòng ~48 và ~127) thành `SCHEMA_VERSION`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/open.test.ts`. Mong đợi: FAIL (`user_version` là 10, `makeV10Library` chưa có).

- [ ] **Step 3: Thêm bước 2 (10 → 11) vào `MIGRATIONS`.** Dùng SQL của spec 4.1, bỏ `new_chapters`, thêm `is_new` và `force_open`. Comment đầu bước: `// Step 2 (10 -> 11): keeping sourced stories in step with their source (phase 6b).` Thêm `makeV10Library` vào `test-helpers.ts` (`createDbAtStep(..., 2, ...)`).

- [ ] **Step 4: Chạy** `npx vitest run src/core/library/open.test.ts src/core/library/multiprocess.test.ts`. Mong đợi: PASS.

- [ ] **Step 5: Smoke.** Trong `scripts/smoke.mjs`, bước "nâng 9 → 10" thành "nâng 9 → 11" (`userVersion === 11`). Thêm kiểm truyện cũ có `auto_check === 1`. Chạy `npm run build:app && npm run smoke`. Mong đợi: mọi dòng xanh.

- [ ] **Step 6: Commit** `feat(library): schema 11 cho đồng bộ với nguồn`.

---

### Task 2: Các chỗ ghi cột mới, nhãn chương và nhóm

**Files:**
- Modify: `src/core/library/library.ts`:
  - `storeFetchedText`, `appendTocEntries`, `deleteChapter`, `nextPendingChapter`, `downloadWork`;
  - `chapterStatus`, kiểu `ChapterStatus`;
  - `storyInfo`.
- Modify: `src/core/library/story-page.ts` (`GroupInput`, `chapterGroup`)
- Test: `src/core/library/sourced.test.ts`, `src/core/library/story-page.test.ts`

**Interfaces:**
- Produces:
  - `ChapterStatus` thêm `gone: boolean` (`gone_at !== null`), `conflict: boolean` (`conflict_hash !== null`), `isNew: boolean`.
  - `storyInfo` thêm:
    - `autoCheck: boolean`, `autoAudio: boolean`;
    - `checkedAt: number | null`, `checkError: string | null`, `checkWanted: boolean`;
    - `newChapters: number` (`COUNT(is_new)`);
    - `removedCount: number` (số dòng `source_removed` của truyện).
  - `GroupInput` thêm `gone?: boolean; conflict?: boolean` (tuỳ chọn, để code cũ gọi được).
  - `Library.storeFetchedText(chapterId, text)` ghi thêm `source_hash = sha256(text)`. Nếu `auto_audio = 1` thì gọi `addToAutoJob` và đặt `auto_audio = 0` trong cùng lệnh. Trả kiểu cũ (`boolean`).

- [ ] **Step 1: Viết test hỏng** trong `sourced.test.ts`:
  - `"storeFetchedText records source_hash"`: lưu văn bản, kiểm `source_hash = text_hash`.
  - `"updateChapter leaves source_hash, so the chapter counts as edited"`: kiểm `text_hash ≠ source_hash` sau khi sửa.
  - `"appendTocEntries records source_title"`.
  - `"deleting a sourced chapter writes a tombstone; deleting a hand-added one does not"`.
  - `"nextPendingChapter and downloadWork skip a chua-tai chapter with gone_at"`.
  - `"a chapter with auto_audio gets into the auto job when its text is stored, once"`: đặt `auto_audio = 1` bằng SQL, `storeFetchedText`; có đúng 1 `job_items` trong job `kind = 'auto'`, và cờ về 0. Kiểm cả khi `settings.auto_job = 0`.
  - `"chapterStatus exposes gone, conflict and isNew"`.

  Trong `story-page.test.ts`:
  - `"conflict goes to attn"`: `{ state: "co-audio", fetch: null, job: null, conflict: true }` → `"attn"`.
  - `"gone without text goes to attn, gone with text keeps its audio group"`:
    - `{ fetch: "bi-khoa", gone: true }` → `"attn"`;
    - `{ fetch: "chua-tai", gone: true }` → `"attn"`;
    - `{ state: "co-audio", fetch: null, gone: true }` → `"ok"`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/sourced.test.ts src/core/library/story-page.test.ts`. Mong đợi: FAIL.

- [ ] **Step 3: Sửa `chapterGroup`.** Thứ tự xét mới:
  1. `conflict` → `attn`;
  2. `gone && fetch !== null` → `attn`;
  3. rồi các luật cũ (`bi-khoa` → `locked`, …).

  Sửa các hàm của Library ở phần Interfaces. Trong `deleteChapter`, chèn bia mộ bằng `INSERT OR IGNORE INTO source_removed` trong giao dịch có sẵn, chỉ khi `ch.source_url !== null` và truyện có `source`.

- [ ] **Step 4: Chạy lại** hai file test và `npx vitest run src/core/library`. Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): source_hash, bia mộ, nhãn không còn ở nguồn và khác nguồn`.

---

### Task 3: Logic thuần `source-sync.ts`

**Files:**
- Create: `src/core/library/source-sync.ts`
- Test: `src/core/library/source-sync.test.ts`

**Interfaces:**
- Produces:

```ts
export type KnownChapter = { id: number; position: number; sourceUrl: string | null; title: string; sourceTitle: string | null; gone: boolean };
export type TocApplyPlan = {
  add: { url: string; title: string; afterId: number | null }[]; // afterId chỉ để tính thứ tự; chương mới là chương neo
  retitle: { id: number; title: string | null; sourceTitle: string }[]; // title null = giữ tiêu đề người dùng
  gone: number[];   // id gắn gone_at
  back: number[];   // id bỏ gone_at
  order: (number | { url: string })[]; // thứ tự cuối cùng của mọi chương: id cũ hoặc url của chương mới
  reordered: boolean;
};
export function tocTrustProblem(entries: TocEntry[], known: KnownChapter[]): string | null;
export function planTocApply(known: KnownChapter[], entries: TocEntry[], removed: Set<string>): TocApplyPlan;
export type SyncDecision = "same" | "kept-edit" | "update" | "conflict";
export function syncDecision(h: string, textHash: string, sourceHash: string | null): SyncDecision;
export const CHECK_INTERVAL_MS: number; export const DUE_SCAN_MS: number; export const AUTO_AUDIO_CAP: number; export const TRUST_MIN_RATIO: number;
```

- `tocTrustProblem`: trả `null` nếu tin được, ngược lại trả câu lý do. Mục lục không tin được khi một điều sau đúng:
  - mục lục rỗng;
  - có `url` trùng;
  - `matched < TRUST_MIN_RATIO × known_live`, trong đó `known_live` = số chương có `sourceUrl` và không `gone`, còn `matched` = số `url` của mục lục khớp với chương đó. Chỉ xét khi `known_live > 0`.

  Câu lý do: `Mục lục trả về ít chương bất thường (${matched}/${known_live}), n2a không áp dụng thay đổi. Có thể trang đã đổi giao diện.` Bên gọi thêm tên nguồn vào đầu câu.
- `planTocApply`, thuật toán thứ tự (spec 4.3 bước 3):

```
neo   = chương có sourceUrl ∈ mục lục và url ∉ removed   (gồm cả chương đang gone mà nay có lại → back)
mới   = mục có url ∉ known và ∉ removed
trôi  = chương còn lại (sourceUrl null, hoặc không có trong mục lục → gone nếu chưa gone)
Duyệt known theo position: gán mỗi chương trôi vào "nhóm" của chương neo gần nhất phía trước (hoặc nhóm đầu nếu chưa có neo).
order = nhóm đầu, rồi với mỗi mục lục theo thứ tự nguồn: chương neo/mới của mục đó, tiếp theo là nhóm trôi của nó (nếu là neo).
reordered = order (chỉ phần id cũ) khác thứ tự hiện tại, hoặc có chương mới không nằm ở cuối.
```

- `retitle`:
  - mục có `title ≠ sourceTitle` → `{ id, sourceTitle: mới, title: chương.title === chương.sourceTitle ? mới : null }`;
  - `sourceTitle` null (chương 6a trước migration không có) thì coi như bằng `title`.
  - Tiêu đề mục lục được NFC + trim. Rỗng thì bỏ qua mục đó cho phần tiêu đề.
- `syncDecision`: theo đúng bảng spec 4.5, xét theo thứ tự `h === textHash` → `same`; `h === sourceHash` → `kept-edit`; `textHash === sourceHash` → `update`; còn lại → `conflict`.

- [ ] **Step 1: Viết test hỏng** (dùng `known` dựng bằng tay, `entries` như `TocEntry`):
  - `tocTrustProblem`:
    - rỗng → có lý do;
    - url trùng → có lý do;
    - 4/10 khớp → có lý do chứa `"(4/10)"`;
    - 5/10 → `null`;
    - truyện chưa có chương từ nguồn → `null`.
  - `planTocApply`:
    - `"new entries at the end are added in source order"`;
    - `"an entry inserted in the middle lands in source order"`: `order` đặt nó giữa; `reordered = true`;
    - `"a tombstoned url is not added"`;
    - `"a missing chapter becomes gone and keeps its place after its anchor"`;
    - `"a gone chapter that reappears is back"`;
    - `"reversed source order: anchors follow the source, a hand-added chapter follows the anchor before it"`;
    - `"a hand-added chapter before every anchor stays first"`;
    - `"retitle: user title untouched gives the new title; user-renamed keeps theirs (title null)"`;
    - `"unchanged toc gives an empty plan with reordered false"`.
  - `syncDecision`: bốn dòng của bảng, cộng `sourceHash = null` với văn bản khác → `conflict`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/source-sync.test.ts`. Mong đợi: FAIL (module chưa có).

- [ ] **Step 3: Viết `source-sync.ts`** với các chữ ký ở trên. Chỉ import kiểu `TocEntry`.

- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): quy tắc thuần cho kiểm tra và đồng bộ với nguồn`.

---

### Task 4: `Library.applyToc` — áp dụng mục lục trong một giao dịch

**Files:**
- Modify: `src/core/library/library.ts`
- Test: `src/core/library/sourced.test.ts`

**Interfaces:**
- Consumes: `tocTrustProblem`, `planTocApply` (Task 3).
- Produces:

```ts
export type TocApplyResult = { added: number; retitled: number; gone: number; back: number; reordered: boolean; skippedAudio: number; renameWarnings: string[] };
applyToc(storyId: number, entries: TocEntry[], sourceName: string): Promise<TocApplyResult | { untrusted: string }>;
```

- Trong **một** `db.tx`, đọc lại `known` và `removed` bên trong giao dịch:
  - chạy `tocTrustProblem`; không `null` thì trả `{ untrusted: "<sourceName>: " + lý do }` và không ghi gì;
  - chèn chương mới: `fetch_state = 'chua-tai'`, `text_hash = ''`, `source_title`, `is_new = 1`. `auto_audio = 1` cho tối đa `AUTO_AUDIO_CAP` chương mới đầu tiên khi `stories.auto_audio = 1`; phần còn lại đếm vào `skippedAudio`;
  - cập nhật `title`/`source_title`, `gone_at = now` / `NULL`;
  - ghi lại `position` theo `plan.order`;
  - `checked_at = now`, `check_error = NULL`, `check_wanted = 0`.
- Sau giao dịch: gọi `syncNames(storyId)` nếu có `retitle` với `title` khác null, hoặc `reordered`. Cảnh báo đi vào `renameWarnings`.

- [ ] **Step 1: Viết test hỏng:**
  - `"applyToc adds, retitles, marks gone and reorders in one go; out/ files are renamed"`:
    - truyện từ nguồn có 3 chương, chương 2 có audio giả (ghi file `.mp3`/`.srt` vào `out/` như các test có sẵn làm);
    - mục lục mới: đổi tiêu đề chương 2, bỏ chương 3, thêm chương 4;
    - kiểm: DB đúng; file audio chương 2 mang tên mới; `is_new = 1` ở chương 4; `checked_at` được ghi.
  - `"untrusted toc writes nothing"`: so toàn bộ `SELECT * FROM chapters` trước và sau.
  - `"a chapter deleted after the toc was read is not added back"`: xoá chương (có bia mộ) **rồi** gọi `applyToc` với mục lục còn chứa nó.
  - `"a title renamed by the user after the toc was read is kept"`.
  - `"auto_audio: only the first 50 new chapters are flagged, skippedAudio counts the rest"`: 60 mục mới, `stories.auto_audio = 1`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/sourced.test.ts`. Mong đợi: FAIL.

- [ ] **Step 3: Viết `applyToc`.**

- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): áp dụng mục lục nguồn trong một giao dịch`.

---

### Task 5: `checkStory` — kiểm tra với nguồn

**Files:**
- Modify: `src/core/library/downloads.ts`: tách `drain` thành hàm cấp module dùng chung; thêm sự kiện; `drain` tôn trọng `force_open`.
- Create: `src/core/library/source-check.ts`
- Test: `src/core/library/source-check.test.ts`. Chuyển `fakeSource` của `downloads.test.ts` sang `src/core/library/fake-source.ts` (chỉ dùng trong test) để hai file dùng chung, và cho nó mục lục thay được (`f.entries: TocEntry[]`).

**Interfaces:**
- Consumes: `Library.applyToc` (Task 4).
- Produces:

```ts
// downloads.ts
export async function drainPending(lib: Library, source: Source, story: { storyId: number; slug: string }, ctx: SourceCtx, o: Pick<RunOptions, "signal" | "onEvent">): Promise<"done" | "stopped">;
export type DownloadEvent = /* các loại cũ */ 
  | { type: "check-start"; slug: string }
  | { type: "check-page"; slug: string; page: number; pages: number }
  | { type: "check-done"; slug: string; summary: CheckSummary }
  | { type: "check-error"; slug: string; message: string }
  | { type: "sync-chapter"; slug: string; done: number; total: number }
  | { type: "sync-done"; slug: string; summary: SyncSummary };
// source-check.ts
export type CheckSummary = { added: number; addedLocked: number; unlocked: number; retitled: number; gone: number; back: number; reordered: boolean; queued: number; skippedAudio: number };
export async function checkStory(lib: Library, source: Source, story: { storyId: number; slug: string; sourceUrl: string }, ctx: SourceCtx, o: Pick<RunOptions, "signal" | "onEvent">): Promise<void>;
// library.ts
lockWall(storyId: number): { id: number; sourceUrl: string; position: number }[]; // bi-khoa, không gone, theo position
noteStillLocked(chapterId: number): void; // fetched_at = now
```

- Luồng `checkStory`:
  1. Gom mục lục: `source.toc`, phát `check-page` theo từng trang.
     - Abort: return và giữ `check_wanted`.
     - `SourceRefused`/`SourceLayoutChanged`: ghi `fetch_error`, phát `story-error`.
     - `SourceTransient`/`SourceNotFound`: ghi `check_error`, `checked_at = now`, `check_wanted = 0`, phát `check-error`.
  2. Gọi `applyToc`. Nếu `{ untrusted }` thì ghi `fetch_error` = câu đó và phát `story-error`.
  3. `drainPending` tải chương mới, giữ quy tắc chuỗi khoá có sẵn.
  4. Tường khoá: duyệt `lockWall` và mở từng chương.
     - `ok` qua kiểm nội dung: đặt `is_new = 1`. Đặt `auto_audio = 1` nếu truyện bật và còn ngân sách `AUTO_AUDIO_CAP − số cờ đã đặt ở bước 2`; hết ngân sách thì cộng `skippedAudio`. Rồi gọi `storeFetchedText`. Chuỗi khoá về 0.
     - `locked`: gọi `noteStillLocked`, chuỗi khoá +1.
     - Dừng khi chuỗi khoá đạt `LOCKED_STREAK`.
     - Lỗi tạm thời: ghi `check_error`, dừng.
  5. Phát `check-done`.
     - `addedLocked` = số chương mới vẫn `bi-khoa` sau bước 3.
     - `queued` = số `job_items` được thêm trong lần kiểm. Đếm bằng chênh lệch số dòng của job auto trước và sau, hoặc để `storeFetchedText` trả về; người xây dựng chọn.
- `drainPending`: chương `force_open = 1` luôn được mở, không xét chuỗi khoá và không được tính vào chuỗi. Có kết quả thì đặt `force_open = 0`.

- [ ] **Step 1: Chuyển `fakeSource`** sang `fake-source.ts`. Chạy `npx vitest run src/core/library/downloads.test.ts`. Mong đợi: PASS, không đổi hành vi.

- [ ] **Step 2: Viết test hỏng** trong `source-check.test.ts`. Truyện đã tải xong bằng `runDownloads` rồi mới đổi `f.entries` / `f.chapterFn`:
  - `"new chapters are added and downloaded; summary counts them"`;
  - `"the lock wall moved back by 3: 3 + 5 chapter requests, 3 unlocked with text and is_new"`;
  - `"abort while reading the toc changes nothing and keeps check_wanted"`;
  - `"abort after the toc was applied keeps it applied, check_wanted 0, the new chapters stay chua-tai"` (Review Focus 1);
  - `"an untrusted toc stops the story with fetch_error and changes nothing"`;
  - `"a transient toc error writes check_error and checked_at, clears check_wanted, and leaves fetch_error null"`;
  - `"SourceRefused while opening the lock wall stops the story with fetch_error"`;
  - `"auto_audio on: new and unlocked chapters with text are queued, at most 50 per check"`;
  - `"auto_audio off: no job"`;
  - `"force_open: a chapter after the locked streak is opened and does not extend the streak"`;
  - `"a story deleted during the check writes nothing and does not throw"` (Review Focus 3).

- [ ] **Step 3: Chạy** `npx vitest run src/core/library/source-check.test.ts`. Mong đợi: FAIL.

- [ ] **Step 4: Viết** `drainPending` (tách từ `downloadStory`; `downloadStory` gọi nó), `lockWall`, `noteStillLocked`, `checkStory`.

- [ ] **Step 5: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS, kể cả `downloads.test.ts`.

- [ ] **Step 6: Commit** `feat(library): kiểm tra chương mới và tường khoá`.

---

### Task 6: Đồng bộ nội dung và "Khác nguồn"

**Files:**
- Modify: `src/core/library/source-check.ts`, `src/core/library/library.ts`
- Test: `src/core/library/source-check.test.ts`

**Interfaces:**
- Consumes: `syncDecision` (Task 3), `drainPending` events (Task 5).
- Produces:

```ts
// library.ts
syncTargets(slug: string, range?: { from: number; to: number }): number[];       // id: có source_url, fetch_state NULL, không gone, trong khoảng
previewSync(slug: string, range?: { from: number; to: number }): { chapters: number; seconds: number };
requestSync(slug: string, range?: { from: number; to: number }): number;          // đặt sync_wanted, trả số chương
nextSyncChapter(storyId: number): { id: number; sourceUrl: string; textHash: string; sourceHash: string | null } | null;
applySyncedText(chapterId: number, text: string, expectedTextHash: string): Promise<SyncDecision | "skipped">; // "skipped" = người dùng sửa giữa chừng / chương đã xoá
clearSyncWanted(chapterId: number): void;
resolveConflict(chapterId: number, choice: "mine"): void;                         // source_hash = conflict_hash
replaceWithSource(chapterId: number, text: string): Promise<void>;                // ghi đè, source_hash = text_hash, xoá conflict_hash
// source-check.ts
export type SyncSummary = { total: number; updated: number; outdatedAudio: number; conflicts: number; same: number; locked: number; failed: number };
export async function syncStory(lib: Library, source: Source, story: { storyId: number; slug: string }, ctx: SourceCtx, o: Pick<RunOptions, "signal" | "onEvent">): Promise<void>;
export async function takeFromSource(lib: Library, source: Source, chapterId: number, ctx: SourceCtx): Promise<void>; // "Dùng bản từ nguồn"
```

- `range` dùng `position` như `createJob`. Khoảng sai thì `InputError("Khoảng chương phải từ 1 đến N.")`.
- `syncStory` xử lý lần lượt từng chương `sync_wanted`:
  - `locked` → `locked++`;
  - `SourceNotFound`, lỗi tạm thời sau khi client đã thử lại, hay không qua `acceptChapterText` → `failed++`;
  - `SourceRefused`/`SourceLayoutChanged` → `fetch_error` rồi dừng.

  Mỗi chương xong thì xoá `sync_wanted` và phát `sync-chapter`. Abort thì giữ cờ của các chương chưa làm.
- `outdatedAudio` = số chương `update` có `audio_file`.
- `takeFromSource`: kết quả `locked` thì `InputError("Chương này nay bị khoá ở nguồn, không lấy được bản nguồn.")`.

- [ ] **Step 1: Viết test hỏng:**
  - `"sync: same / source changed / edited and source same / edited and source changed"`: một chương cho mỗi dòng bảng 4.5. Kiểm DB và file `text/`; chương `update` có audio thì thành `lech`.
  - `"sync never overwrites a chapter edited while its page was loading"`: trong `chapterFn` gọi `updateChapter`, kết quả `skipped`, văn bản là của người dùng (Review Focus 2).
  - `"a chapter now locked at the source keeps its text"`.
  - `"abort mid-sync keeps sync_wanted on the rest"`.
  - `"resolveConflict mine, then a sync with an unchanged source gives kept-edit"`.
  - `"takeFromSource overwrites and clears the conflict"`.
  - `"previewSync counts only chapters with text from the source; a bad range is refused"`.
  - `"a story deleted mid-sync writes nothing"`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/source-check.test.ts`. Mong đợi: FAIL ở các test mới.

- [ ] **Step 3: Viết** các method và hàm ở phần Interfaces.

- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): đồng bộ nội dung với nguồn, không ghi đè chương sửa tay`.

---

### Task 7: `runDownloads` ba loại việc và các lệnh của truyện

**Files:**
- Modify: `src/core/library/downloads.ts`, `src/core/library/library.ts`
- Test: `src/core/library/downloads.test.ts`, `src/core/library/sourced.test.ts`

**Interfaces:**
- Consumes: `checkStory`, `syncStory` (Task 5–6).
- Produces:

```ts
// library.ts
sourceWork(): { storyId: number; slug: string; source: string; sourceUrl: string; tocDone: boolean; kind: "download" | "check" | "sync" }[]; // sắp theo kind (download, check, sync) rồi created_at, id
requestCheck(slug: string): void;                         // InputError nếu không có source hoặc toc_done = 0
flagDueChecks(now: number, enabled: (sourceId: string) => boolean): number; // spec 4.2, trả số truyện được đặt cờ
stopSourceWork(slug: string): void;                       // check_wanted = 0, mọi sync_wanted = 0
setSourceOptions(slug: string, p: { autoCheck?: boolean; autoAudio?: boolean }): void;
markNewSeen(slug: string): void;                          // is_new = 0 cho cả truyện
retryLocked(chapterId: number): void;                     // bi-khoa → chua-tai, force_open = 1
restoreRemoved(slug: string): number;                     // xoá bia mộ, requestCheck, trả số bia mộ đã xoá
```

- Mọi lệnh dành cho truyện có nguồn mà gọi trên truyện thường thì ném `InputError("Truyện này không lấy từ nguồn.")`.
- `runDownloads`:
  - lấy việc từ `sourceWork()` thay cho `downloadWork()`; `downloadWork` có thể xoá nếu không còn ai dùng;
  - tập `skipped` tính theo khoá `${storyId}:${kind}`;
  - **chọn lại việc sau mỗi lượt truyện** (spec 7);
  - `kind` dẫn tới `downloadStory` / `checkStory` / `syncStory`.

- [ ] **Step 1: Viết test hỏng:**
  - `"download work comes before checks and checks before syncs, across stories"`: dùng thứ tự sự kiện.
  - `"a story downloaded in this run is checked in the same run when check_wanted"`.
  - `"a disabled source keeps check_wanted and sync_wanted and is not called; enabling runs them"` (Review Focus 4).
  - `"flagDueChecks: auto_check, 12 hours, toc_done, enabled source"`: dùng `now` giả; 4 truyện, chỉ truyện quá hạn được đặt cờ.
  - `"stopSourceWork clears the flags"`.
  - `"retryLocked: the chapter is opened even after the locked streak"`.
  - `"restoreRemoved: the deleted chapter comes back at its source place after the check"`.
  - `"commands for a source story refuse a hand-made story"`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/downloads.test.ts src/core/library/sourced.test.ts`. Mong đợi: FAIL.

- [ ] **Step 3: Viết** các method và sửa vòng `runDownloads`.

- [ ] **Step 4: Chạy** `npx vitest run src/core`. Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): hàng việc với nguồn gồm tải, kiểm và đồng bộ`.

---

### Task 8: Controller, IPC và thông báo

**Files:**
- Modify: `src/main/controller.ts`, `src/main/api.ts`, `src/preload/index.ts`, `src/renderer/src/api.ts` (kiểu), `src/main/queue-notify.ts`, `src/main/index.ts`
- Test: `src/main/controller.test.ts`, `src/main/queue-notify.test.ts`

**Interfaces:**
- Consumes: các method ở Task 6–7.
- Produces:
  - IPC (thêm vào danh sách lệnh của controller, dòng ~465):
    - `checkSource(slug)`, `previewSync(slug, range?)`, `syncSource(slug, range?)`;
    - `stopSourceWork(slug)`, `setSourceOptions(slug, opts)`, `markNewSeen(slug)`;
    - `resolveConflict(chapterId, choice: "source" | "mine")`, `retryLocked(chapterId)`, `restoreRemoved(slug)`.
  - Lệnh làm phát sinh việc thì gọi `wakeDownloads()`.
  - `resolveConflict(..., "source")` chạy `takeFromSource` qua `tracked()` với ưu tiên `interactive`.
  - `stopSourceWork`: gọi `lib.stopSourceWork`. Nếu `progress` đang có slug này thì `await stopDownloads({ io: false })` rồi `wakeDownloads()`.
  - Lịch tự kiểm: khi thư viện `ready` và trong `tick()` mỗi `DUE_SCAN_MS`, gọi `lib.flagDueChecks(now, enabled)`. Kết quả > 0 thì `wakeDownloads()`.
  - `progress` có thêm `phase: "check" | "sync"` cùng `page/pages` hoặc `done/total`. `DownloadStatus` mang chúng sang màn Job.
  - `queue-notify.ts`: `export function sourceCheckNotification(batch: { name: string; added: number; unlocked: number }[], o: { windowHidden: boolean }): Notice | null`:
    - `null` khi cửa sổ không ẩn, hoặc tổng `added + unlocked` bằng 0;
    - một truyện: `"<tên>: +N chương mới"`; N = `added + unlocked`;
    - nhiều truyện: `"K truyện có chương mới"`.
  - `index.ts` gom các `check-done` trong 60 giây rồi gọi hàm trên.

- [ ] **Step 1: Viết test hỏng:**
  - `controller.test.ts`:
    - `"checkSource sets check_wanted and wakes the downloads"`;
    - `"the due scan flags an overdue story on ready"` (đồng hồ giả, như các test hẹn giờ có sẵn);
    - `"stopSourceWork aborts the running check of that story and the next run does not redo it"`;
    - `"resolveConflict source takes the source text"`;
    - `"IPC validates input: bad slug, bad chapter id, bad range"`.
  - `queue-notify.test.ts`:
    - ba trường hợp: ẩn / không ẩn, không có gì mới, một truyện / nhiều truyện;
    - câu chữ đúng như trên.

- [ ] **Step 2: Chạy** `npx vitest run src/main`. Mong đợi: FAIL.

- [ ] **Step 3: Viết** controller, api, preload, kiểu renderer, thông báo.

- [ ] **Step 4: Chạy** `npm run check`. Mong đợi: xanh (typecheck, toàn bộ vitest kể cả boundaries, build, smoke).

- [ ] **Step 5: Commit** `feat(main): IPC kiểm tra và đồng bộ với nguồn, tự kiểm định kỳ, thông báo chương mới`.

---

### Task 9: Giao diện

**Files:**
- Modify:
  - `src/renderer/src/view.ts` (`statusOf`, hàm mới `checkLine`, `syncLine`);
  - `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/ChapterDrawer.tsx`;
  - `src/renderer/src/LibraryScreen.tsx`, `src/renderer/src/JobsScreen.tsx`;
  - `src/renderer/src/styles.css`.
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: IPC và các trường `storyInfo`/`ChapterStatus` mới (Task 2, 8).
- Produces:

```ts
export function checkLine(s: { checkedAt: number | null; checkError: string | null; newChapters: number }, last: CheckSummary | null, clock: (ms: number) => string): string | null;
export function syncLine(r: SyncSummary): string;
```

- `statusOf`: các luật sau đặt **trước** luật `co-audio`:
  - `conflict` → `{ tone: "warn", text: "Khác nguồn", action: "open-drawer" }`;
  - `gone` → `{ tone: "warn", text: "Không còn ở nguồn" }`. Chương có audio thì nhãn audio vẫn đứng trước: dùng `notes` hoặc ghép chữ, người xây dựng chọn theo kit.
  - `bi-khoa` thêm `action: "retry-locked"` (nút "Thử mở lại").
- `checkLine`, câu chữ theo spec 4.3 bước 7:
  - `"Đã kiểm 07:10: +3 chương mới (3 bị khoá), 1 chương hết khoá, 1 đổi tiêu đề"`;
  - `"Đã kiểm 07:10: không có gì mới"`;
  - lỗi: `"Lần kiểm 07:10 không xong: <lý do>"`.

  `last` là tóm tắt của sự kiện `check-done` gần nhất trong phiên. Không có thì chỉ hiện `"Đã kiểm <giờ>"`, cộng `" · +N mới"` khi `newChapters > 0`.
- `syncLine`: `"Đồng bộ 20 chương: 2 cập nhật (2 audio lệch), 1 khác nguồn, 17 giống hệt"`. Bỏ phần bằng 0; thêm `", N nay bị khoá ở nguồn, giữ bản đã có"` và `", N lỗi"` khi có.
- Màn hình truyện, theo sketch spec 4.7:
  - hàng nút: "Kiểm tra chương mới" (mờ khi `!tocDone || checkWanted`), "Đồng bộ nội dung ▾" (Tất cả chương / Khoảng chương…);
  - hai ô chọn "Tự kiểm", "Tự tạo audio chương mới";
  - dòng trạng thái, nút "Đã xem", nút "Dừng" khi đang chạy;
  - menu ⋯ có "Thêm lại chương đã xoá (N)" khi `removedCount > 0`.
  - Đồng bộ hỏi xác nhận bằng `previewSync`: `"Đồng bộ N chương, khoảng M phút?"`.
  - Chấm "mới" trên dòng chương có `isNew`.
- Ngăn chương có "Khác nguồn": hai nút "Dùng bản từ nguồn" / "Giữ bản của tôi", kèm câu `"Chương này đã được sửa trong n2a, và bản ở nguồn cũng đã đổi."`.
- Thư viện: nhãn `"+N mới"` trên thẻ khi `newChapters > 0`.
- Màn Job, khối "Tải chương": `"<tên> · Kiểm mục lục 37/182"` / `"<tên> · Đồng bộ 12/20"`.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts` cho `statusOf` (conflict, gone có/không audio, retry-locked), `checkLine` (bốn trường hợp), `syncLine` (đủ phần, bỏ phần 0).

- [ ] **Step 2: Chạy** `npx vitest run src/renderer`. Mong đợi: FAIL.

- [ ] **Step 3: Viết** các hàm view, rồi các màn hình theo kit có sẵn (`kit.tsx`). Chạy `style-guard.test.ts` cùng lúc.

- [ ] **Step 4: Chạy** `npm run check`. Mong đợi: xanh.

- [ ] **Step 5: Commit** `feat(ui): kiểm tra chương mới, đồng bộ nội dung, nhãn khác nguồn và không còn ở nguồn`.

---

### Task 10: E2e, tài liệu

**Files:**
- Modify: `scripts/e2e/lib/fixture-server.mjs`. Thêm trạng thái thay được:
  - `setState({ lastChapter?: number, openUpTo?: number, gone?: number[], changed?: number[] })`;
  - mặc định `lastChapter = 3635`, `openUpTo = 20`.
  - Mục lục trang cuối phải sinh theo `lastChapter`/`gone`. Hiện trang cuối là `toc-last.html` tĩnh; người xây dựng sinh các mục `chapter-item` từ cấu trúc của fixture, chỉ trong máy chủ e2e.
  - Chương thuộc `changed` trả nội dung giả khác.
- Create: `scripts/e2e/flows/source-check.mjs`; thêm `"source-check"` vào `run-all.mjs`.
- Modify:
  - `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `README.md`;
  - `docs/ROADMAP.md`: đánh dấu các mục 6b, link plan.

- [ ] **Step 1: Viết flow** theo spec 4.9:
  1. Lưu truyện, chờ tải xong 20 chương.
  2. `setState({ lastChapter: 3637, openUpTo: 22, gone: [5], changed: [1, 2] })`.
  3. Bấm "Kiểm tra chương mới", chờ dòng "Đã kiểm".
  4. Kiểm:
     - `+2` chương mới;
     - chương 21–22 có văn bản;
     - chương 5 có nhãn "Không còn ở nguồn";
     - nhãn "+N mới" trên thẻ thư viện.
  5. Sửa tay chương 1 qua ngăn chương. "Đồng bộ nội dung" → "Tất cả chương" → xác nhận. Kiểm chương 1 "Khác nguồn", chương 2 có văn bản mới. Bấm "Giữ bản của tôi": nhãn mất.
  6. `server.setDelay(300)`, bấm "Kiểm tra chương mới", đóng app khi đang `Kiểm mục lục`. Mở lại: DB không có thay đổi nửa vời (đếm chương bằng trước), và lần kiểm chạy lại tới "Đã kiểm".

- [ ] **Step 2: Chạy** `npm run build:e2e-tools && npm run build:app && xvfb-run -a node scripts/e2e/flows/source-check.mjs`. Mong đợi: mọi dòng `ok`. Rồi chạy `xvfb-run -a npm run test:e2e:flows`. Mong đợi: mọi flow xanh.

- [ ] **Step 3: Tài liệu:**
  - `thiet-ke-he-thong.md`: `source-sync.ts`, `source-check.ts`, ba loại việc, schema 11, bia mộ.
  - `nghiep-vu.md`: bảng đồng bộ, mục lục tin được, tường khoá, giới hạn 50.
  - `README.md`: kiểm tra chương mới, tự kiểm, đồng bộ, "Khác nguồn", và khuyên đồng bộ trước khi sửa tay chương đã tải ở bản cũ.
  - `ROADMAP.md`: tick các mục 6b có ngày.

- [ ] **Step 4: Chạy** `npm run check` và `npm run test:network`. Mong đợi: xanh. Ghi kết quả `test:network` để đưa vào mô tả PR.

- [ ] **Step 5: Commit** `test(e2e): flow kiểm tra và đồng bộ với nguồn; tài liệu 6b`.
