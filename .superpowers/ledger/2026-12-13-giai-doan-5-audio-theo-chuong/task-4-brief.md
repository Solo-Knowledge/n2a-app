### Task 4: Bỏ nền video của truyện

**Files:**
- Modify: `src/core/library/store.ts` (bước 9 bỏ `bg_file`, `bg_hash`, `bg_from_thumbnail`)
- Modify: `src/core/library/library.ts` (`addStory`, `setStory`, `previewStory`, `getStory`: bỏ `background`, `backgroundFromThumbnail` và file `background.*`; `previewStory(slug, { provider?, voice?, rate? })`)
- Modify: `src/main/api.ts` (xoá `storyBackground`; `addStory`/`setStory`/`previewStory` bỏ trường nền), `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Modify: `src/renderer/src/StoryDialog.tsx` (bỏ ô nền, ô "dùng thumbnail làm nền", xem trước, `bgHint`), `src/renderer/src/view.ts` (xoá `backgroundShown`, `bgFromThumbSend`, `bgHint`; `storyFormDirty`, `storyPatch`, `previewArgs`, `lagReasons` bỏ `bg`/`background`)
- Modify: `docs/superpowers/specs/2026-12-04-sua-truyen-preview-va-nen-design.md` (một dòng đầu file: phần nền đã bỏ ở giai đoạn 5)
- Test: `src/core/library/library.test.ts`, `src/main/controller.test.ts`, `src/renderer/src/view.test.ts` (xoá test dòng 232–248, 258–277, 350–400 phần nền)

**Interfaces:**
- Produces: `addStory(p: { name; slug?; sourceUrl?; description?; thumbnail?; provider?; voice?; rate? })`, `setStory(slug, { …không còn background… })`, `previewStory(slug, { provider?, voice?, rate? }): { affectedChapters: number }`; `StoryInfo` không còn `background`, `backgroundFromThumbnail`.

- [ ] **Step 1: Write the failing test** `library.test.ts`: `a new story folder has a thumbnail and no background file` (`readdir(storyDir)` không có tên bắt đầu `background`); `previewStory counts only voice/rate changes`.
- [ ] **Step 2:** Run `npx vitest run src/core/library/library.test.ts` → FAIL.
- [ ] **Step 3:** Implement theo Files.
- [ ] **Step 4:** Run `rg -n "bg_|background|Background|bgHint|bgFromThumb" src` → không kết quả (trừ CSS `background:` trong `styles.css` và chữ không liên quan, kiểm từng dòng).
- [ ] **Step 5:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat: bỏ nền video của truyện khỏi lõi, IPC và popup sửa truyện`.

