### Task 4: Màn hình so sánh thành một trang

**Files:**
- Modify: `src/renderer/src/SpeechEditor.tsx`, `StoryScreen.tsx`, `ChapterDrawer.tsx`, `UpdateBanner.tsx`, `ui.tsx` (bỏ `full` của `Modal`), `styles.css`, `scripts/e2e/flows/speech.mjs`, `clean.mjs`, `update.mjs`

**Interfaces:**
- Consumes: `useNarrowLimit(1200)`, `MenuToggle` (Task 2).
- Produces: `SpeechEditor` là `<main className="compare" aria-label="So sánh và sửa bản đọc" data-holds-text>`, nhận `{ chapterId, position, title, hasAudio, onClose }`. `ChapterDrawer` nhận `chapterId?: number` (ghim chương lúc mở) và `onCompare(c: { id; position; title; hasAudio })`.

- [ ] **Step 1: Sửa e2e trước.** Trong `speech.mjs` và `clean.mjs`, tìm màn hình bằng `getByRole("main", { name: "So sánh và sửa bản đọc" })`. Thêm vào `speech.mjs`:
  - Truyện có 60 chương, trang 2, lọc "Chưa có audio", chọn hai chương, cuộn danh sách. Mở so sánh rồi ←: trang, bộ lọc, hai ô chọn, vị trí cuộn và ngăn của đúng chương còn nguyên.
  - Sửa một chữ, bấm "Thư viện" → hộp "Xác nhận"; Huỷ → vẫn ở lại, chữ còn. Làm lại với nút Huỷ và với Esc.
  - Ở 1366px menu còn hiện; ở 1100px menu ẩn, có "Hiện menu"; mở menu rồi Esc chỉ đóng menu.
  - Không còn phần tử `.drawer` hay danh sách chương nào nhận Tab.

  Trong `update.mjs`: mở so sánh, sửa một chữ, đẩy `ready` → `installUpdate` **không** được gọi; bấm "Khởi động lại để cập nhật" → hỏi trước.
- [ ] **Step 2: Chạy ba flow, thấy hỏng.**
- [ ] **Step 3: Làm.** `StoryScreen` giữ `compare` trong state; khi có thì đóng ngăn, ẩn `main` của truyện bằng `hidden` và hiện `SpeechEditor` bên cạnh. Ẩn làm mất vị trí cuộn, nên lưu và đặt lại `.chapters-body.scrollTop`. Đóng thì mở lại ngăn đúng chương theo id. `SpeechEditor` dùng `useLayer`, Esc, `useCloseGuard` và `useLeaveGuard`.
- [ ] **Step 4: Bố cục.** Hàng 1: `MenuToggle`, ← ("Quay lại chương"), `Chương 1: <tên>`, câu "Lưu sẽ làm audio hiện có thành “lệch”." khi cần, Huỷ, Lưu. Hàng 2: các nút hiện có và "Bỏ hết sửa tay". Phần soạn thảo chiếm hết chỗ còn lại. Khi lỗi vẫn có hàng 1.
- [ ] **Step 5: `UpdateBanner`** không tự cài khi có `[role="dialog"], [data-holds-text]`.
- [ ] **Step 6: Kiểm** `npm run typecheck && npm test`, build, `speech`, `clean`, `update`, `layout`: đều OK.
- [ ] **Step 7: Commit** `feat(ui): so sánh bản đọc thành một trang cạnh menu`

---

