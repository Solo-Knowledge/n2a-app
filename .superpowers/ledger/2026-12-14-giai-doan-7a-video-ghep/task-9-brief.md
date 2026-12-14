### Task 9: Giao diện tạo video, danh sách video, dòng job

**Files:**
- Create: `src/renderer/src/VideoDialog.tsx`
- Modify: `src/renderer/src/StoryScreen.tsx` (nút "Tạo video"; mục "Video đã tạo"), `JobsScreen.tsx` (dòng và chi tiết job video), `view.ts` (`chapterRuns(positions: number[]): string` → `"7, 12, 18–20"`; `videoButtonLabel(skipped: number): string` → `"Tạo video"` / `"Tạo video (bỏ qua 3 chương)"`; `videoProgressLabel(doneMs, totalMs)` → `"1:12:05 / 4:12:00"`)
- Modify: `src/main/api.ts`, `src/renderer/src/api.ts` (`videoPreview`, `createVideoJob`, `listVideos`, `dropVideo`, `openVideoFolder`)
- Modify: `src/main/queue-notify.ts` (`video-done` và `video-failed` → thông báo khi cửa sổ ẩn: "Đã tạo video <tên>", "Tạo video lỗi: <lý do>")
- Modify: hộp xác nhận xoá truyện (thêm "và N video" khi có)
- Test: `src/renderer/src/view.test.ts`, `src/main/queue-notify.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 4 (`listAssets`, `addAssets`), Task 7, Task 8 (sự kiện).

- [ ] **Step 1: Viết test hỏng:**
  - `chapterRuns([7,12,18,19,20])` cho `"7, 12, 18–20"`;
  - `videoButtonLabel`, `videoProgressLabel`;
  - `queue-notify` cho hai sự kiện mới;
  - `controller.test.ts`: `createVideoJob` qua API rồi chờ sự kiện `video-done`; `listVideos` có một dòng.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer src/main`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt `VideoDialog`** theo bản vẽ ở spec 4.3:
  - đóng qua `useCloseGuard`;
  - gọi lại `videoPreview` khi khoảng đổi (debounce 300 ms) và khi có sự kiện `changed`;
  - "Tạo audio N chương" gọi `createJob` với các id trong `needAudio`;
  - hai danh sách hình và nền: thêm từ kho (menu chọn tài nguyên `san-sang`) hoặc từ file (`addAssets`), nút ↑↓✕;
  - ba thanh trượt `type=range` (0..200, bước 5);
  - tài nguyên đang chuẩn hoá hiện nhãn trạng thái, và nút tạo tắt tới khi mọi tài nguyên `san-sang`;
  - không có nút "Nghe thử" ở 7a.

  Mục "Video đã tạo" và dòng job theo spec 4.4–4.5.
- [ ] **Step 4: Chạy** `npm run typecheck && npx vitest run`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(app): hộp Tạo video và danh sách video đã tạo`.

---

