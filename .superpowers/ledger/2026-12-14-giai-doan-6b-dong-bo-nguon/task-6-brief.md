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

