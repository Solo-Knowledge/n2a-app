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

