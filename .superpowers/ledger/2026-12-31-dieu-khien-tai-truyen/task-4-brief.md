### Task 4: Bộ lập lịch, dừng ngay khi hết lượt thử

**Files:**
- Modify: `src/core/library/downloads.ts`, `src/core/library/chapter-fetch.ts`, `src/core/library/source-check.ts`
- Test: `src/core/library/downloads.test.ts`, `src/core/library/source-check.test.ts`

**Interfaces:**
- Consumes: `TocReader` (Task 2); `sourceStopOf`, `WorkKind`, các hàm `Library` (Task 3); `SourceWait` (Task 1).
- Produces:
  - `type TocCache = Map<number, { at: number; pages: number; read: Map<number, TocEntry[]> }>` (khoá là `storyId`), `TOC_CACHE_MS = 24 * 60 * 60 * 1000`, trong `source-check.ts`.
  - `RunOptions` thêm `tocCache: TocCache`.
  - `DownloadEvent` thêm `{ type: "source-stop"; source: string; slug: string; kind: StopKind; message: string; retryAt: number | null; status: number | null }` và `{ type: "wait"; slug: string; attempt: 1 | 2; until: number; status: number | null }`.
  - `downloadStory`, `downloadSelected`, `checkStory`, `syncStory` là `AsyncGenerator<void, void>`: `yield` sau mỗi trang mục lục và mỗi chương; lỗi dừng nguồn thì **ném ra**, bộ lập lịch xử lý một chỗ.

**Bộ lập lịch** (phần chữ ký và test không tự quyết được):

```text
active = Map<`${storyId}:${kind}`, generator>; idle = Set<key>
loop:
  if aborted: return
  candidates = active ∪ (lib.sourceWork() \ idle), source enabled, story exists
  pick lowest rank (selected, check, download, tail, sync), then sourceWork order
  none → emit idle, return
  step = await generator.next()
  done    → drop from active; if it never yielded, add its key to idle (no progress, no endless loop)
  throws  → aborted: return
            SourceNotFound from a toc → setStoryFetchError, "story-error", drop this story's generators
            stop = sourceStopOf(e) → setSourceStop, "source-stop", drop every generator of that source;
                   kind "layout" also → setStoryFetchError + "story-error"
            otherwise → "story-error" as today, drop the generator, add its key to idle
```

Khi bị cắt (`return`), gọi `generator.return()` cho mọi generator còn lại.

- [ ] **Step 1: Viết test hỏng** trong `downloads.test.ts`. Bỏ các test `TRANSIENT_STREAK`; sửa test chương gặp `SourceTransient`.

```ts
test("a chapter that hits the limit stops the source at once and stays chua-tai", async () => {
  // chapterFn: chapter 3 throws new SourceLimited("Fake", 5_000)
  expect(src.calls.chapter).toEqual([1, 2, 3]);
  expect(states(id).slice(0, 3)).toEqual([null, null, "chua-tai"]);
  expect(c.lib.sourceStops()).toMatchObject([{ source: "fake-src", kind: "limited", retryAt: 5_000 }]);
  expect(c.lib.storyById(id).fetch_error).toBeNull();
  await run(); // a second run without a click
  expect(src.calls.chapter).toEqual([1, 2, 3]);
});
```

  Và:
  - `a toc page that fails stops the source; resuming reads on from that page`: hỏng ở trang 3; sau `resumeFetch`, `order` có `toc:1` rồi `toc:3`, không có `toc:2`.
  - `resuming finishes the pending chapters before the next toc page`.
  - `a remembered page past the end, or a middle page with nothing new, reads again from page 1`: không có chương trùng.
  - `the last remembered page with nothing new just ends`.
  - `a chapter page with a changed layout: loi-tai, fetch_error on the story, source stopped; resuming goes past it`.
  - `404 on the toc sets the error of that story only; the next story of the source goes on`.
  - `404 and empty chapters are loi-tai and the download goes on`.
  - `one source stopped, the other finishes all its work` (Review Focus 5).
  - `selected chapters of story B run between two chapters of story A, then A goes on without repeating a page`: kiểm `order`.
  - `a selected chapter is opened while its story is paused, and nothing else of that story`.
  - `a selected chapter keeps force_open when the source stops, and loses it once done, locked or failed`.
  - `selected chapters or a story deleted while waiting are skipped and the run ends with idle` (Review Focus 4).
  - `an abort while a request waits writes no stop and leaves the chapter chua-tai` (Review Focus 1): `chapterFn` treo tới khi `ctx.signal` abort.
  - `onWait of a request becomes a wait event with the slug`.
- [ ] **Step 2: Viết test hỏng** trong `source-check.test.ts`:
  - `a limit while reading the toc keeps check_wanted and the pages read; the next run reads only the rest`: 5 trang, hỏng ở trang 4; lần sau `order` là `toc:1, toc:4, toc:5`; mục lục áp dụng đủ.
  - `cached pages older than 24 h, or a new page count, are handled`: quá 24 giờ thì đọc lại hết; số trang đổi thì đọc lại trang cuối cũ, các trang giữa dùng lại.
  - `a limit while syncing keeps sync_wanted of the chapters not done, including the one in hand`.
  - `404 on the toc of a check sets fetch_error`.
  - `a manual check of a paused story adds the new chapters and leaves them chua-tai`: không tải chương mới, không mở tường khoá, vẫn có `check-done`.
  - Thay test `a transient toc error writes check_error…`: không còn ghi `check_error`, không đổi `checked_at`.
- [ ] **Step 3:** `npx vitest run src/core/library/downloads.test.ts src/core/library/source-check.test.ts`. Expected: FAIL.
- [ ] **Step 4: Cài đặt.** `downloadStory`: nếu `tocNext > 1` thì tải hết `chua-tai` trước, `openToc`, rồi đọc từ `tocNext`; sau `appendTocEntries` gọi `setTocProgress(id, page + 1, pages)`; tải các chương của trang; hết trang thì `markTocDone`. Bỏ `TRANSIENT_STREAK`, `memo.transient`, `setCheckError`. `checkStory` xoá mục trong `tocCache` khi `applyToc` xong. Nguồn dừng ở bước mở tường khoá, sau khi mục lục đã áp dụng, thì phần tường còn lại để lần kiểm sau.
- [ ] **Step 5:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(library): dừng nguồn ngay khi thử lại không được, việc người dùng chọn chen lên trước`.

