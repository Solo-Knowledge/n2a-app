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

