### Task 3: Schema 17 và trạng thái dừng

**Files:**
- Create: `src/core/library/source-stop.ts`, `src/core/library/source-stop.test.ts`
- Modify: `src/core/library/store.ts`, `src/core/library/library.ts`
- Test: `src/core/library/sourced.test.ts`, `src/core/library/open.test.ts`

**Interfaces:**
- Consumes: `SourceLimited`, `SourceTransient.status` (Task 1).
- Produces, trong `source-stop.ts`:

```ts
export type StopKind = "limited" | "network" | "refused" | "layout";
export type SourceStop = { kind: StopKind; message: string; retryAt: number | null };
/** null = not an error that stops a source (404, a local write error). */
export function sourceStopOf(e: unknown): (SourceStop & { status: number | null }) | null;
```

- Produces, trong `Library`:
  - `setSourceStop(source: string, stop: SourceStop): void`, `clearSourceStop(source: string): void`
  - `sourceStops(): (SourceStop & { source: string; waitingChecks: number })[]`, với `waitingChecks` là số truyện của nguồn có `check_wanted > 0`
  - `reopenStory(slug: string): void`: xoá `fetch_error` của truyện và dấu dừng của nguồn
  - `pauseStory(slug: string): void`: `paused = 1`, `check_wanted = 0`, mọi `sync_wanted = 0`, mọi `force_open = 0`
  - `resumeFetch(slug: string): void`: `paused = 0` và `reopenStory`; **không** đụng chương `loi-tai`
  - `selectForDownload(slug: string, ids: number[]): { queued: number; skipped: number }`
  - `setTocProgress(storyId: number, next: number, pages: number): void`; `markTocDone` đặt `toc_next = NULL`
  - `queueDailyChecks(now: Date, enabled: (sourceId: string) => boolean): number`
  - `sourceWork()` trả thêm `tocNext: number | null` và `kind: WorkKind`, với `export type WorkKind = "selected" | "check" | "download" | "tail" | "sync"`
  - `storyInfo` thêm `paused: boolean`, `tocNext: number | null`, `tocPages: number | null`, `sourceStop: SourceStop | null`, `selectedPending: number`
- `check_wanted`: 0 không, 1 toàn bộ, 2 phần cuối.

- [ ] **Step 1: Thêm bước di chuyển 16 → 17** vào `MIGRATIONS`:

```sql
ALTER TABLE stories ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stories ADD COLUMN toc_next INTEGER;
ALTER TABLE stories ADD COLUMN toc_pages INTEGER;
ALTER TABLE settings ADD COLUMN daily_check TEXT;
CREATE TABLE source_stops (
  source TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  retry_at INTEGER,
  at INTEGER NOT NULL
);
UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, fetched_at = NULL
  WHERE fetch_state = 'loi-tai' AND instr(fetch_error, 'tạm thời không phản hồi') > 0;
```

- [ ] **Step 2: Viết test hỏng.**
  - `open.test.ts`, `step 16 -> 17 puts chapters lost to 429 back and keeps the rest`: ba chương `loi-tai` với lỗi `"truyenhh.com tạm thời không phản hồi (HTTP 429)."`, `"Trang không có nội dung chương."` và lỗi 404; chỉ chương đầu thành `chua-tai`. `fetch_error` của truyện giữ nguyên.
  - `source-stop.test.ts`: `SourceLimited` → `limited` kèm `retryAt`; `SourceTransient` → `network`; `SourceRefused` → `refused`; `SourceLayoutChanged` → `layout`; `SourceNotFound` và `new Error("EPERM")` → `null`.
  - `sourced.test.ts`:
    - `sourceWork orders selected, check, download, tail, sync`: năm truyện mỗi truyện một loại việc, `map(kind)` bằng đúng thứ tự đó.
    - `a paused story gives only selected and check work`, và việc `sync` yêu cầu sau khi dừng vẫn có.
    - `a stopped source gives no work, another source does`; `a story with fetch_error gives none`.
    - `pauseStory keeps chua-tai chapters and drops requests`.
    - `resumeFetch clears only this story's pause and error, and the stop of its source; loi-tai stays`.
    - `selectForDownload takes chua-tai, loi-tai and bi-khoa, skips chapters with text, from a file, gone, or of another story`: kiểm `queued`, `skipped`, `fetch_state = 'chua-tai'`, `force_open = 1`.
    - `selectForDownload, requestCheck, requestSync, retryFetch, retryFetchFailed, retryLocked, restoreRemoved reopen the story and its source` (`test.each`).
    - `requestCheck over a waiting tail check makes it a full one`.
    - `queueDailyChecks runs once a day`: lần 1 trả số truyện, lần 2 cùng ngày trả 0, ngày sau lại chạy. Truyện bị bỏ qua: đã dừng, `auto_check = 0`, `toc_done = 0`, `fetch_error` khác null, `checked_at` trong ngày, nguồn tắt. Truyện `check_wanted = 1` giữ 1.
    - `queueDailyChecks clears limited and network stops unless retryAt is still ahead; refused and layout stay`.
- [ ] **Step 3:** `npx vitest run src/core/library/sourced.test.ts src/core/library/open.test.ts src/core/library/source-stop.test.ts`. Expected: FAIL.
- [ ] **Step 4: Cài các hàm.** Ngày là `YYYY-MM-DD` theo giờ máy; "trong ngày" là `checked_at >=` nửa đêm giờ máy. `queueDailyChecks` ghi ngày và xếp hàng trong một giao dịch. Bỏ `flagDueChecks` và `CHECK_INTERVAL_MS` cùng test của chúng; ở controller tạm bỏ lời gọi trong `scanDueChecks` và test "the due scan flags…" (Task 7 thay bằng lượt theo ngày). `downloads.ts` tạm coi `check` và `tail` như nhau, `selected` như `download`. `stopSourceWork` giữ tới Task 7.
- [ ] **Step 5:** `npx vitest run src/core src/main && npm run typecheck`. Expected: PASS; các test cũ của `resumeFetch` sửa theo hành vi mới.
- [ ] **Step 6: Commit** `feat(library): schema 17, trạng thái dừng của truyện và nguồn`.

