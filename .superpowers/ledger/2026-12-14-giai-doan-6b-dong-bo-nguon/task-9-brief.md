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

