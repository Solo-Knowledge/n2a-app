### Task 8: Renderer: màn hình truyện, Hàng chờ, Thư viện cho truyện từ nguồn

**Files:**
- Modify: `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/JobsScreen.tsx`, `src/renderer/src/LibraryScreen.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `ChapterStatus.fetch/fetchError/fetchInferred`, `storyInfo.source/tocDone/fetchError/fetchCounts` (Task 1); sự kiện `downloads`, `downloadsStatus`, `retryFetch*`, `resumeFetch` (Task 6).
- Produces (`view.ts`):
  - `fetchBadge(c: { fetch; fetchInferred }, downloadingId: number | null): { label: "Chưa tải" | "Đang tải" | "Bị khoá" | "Lỗi tải"; tone: string } | null`.
  - `sourceHeader(s): string`: "webnovel.vn · 3.635 chương (đã tải 20, 3.615 bị khoá, 0 lỗi)".
  - `canSelectForAudio(c): boolean`: `false` khi `fetch !== null`.
  - `editLockedWhileToc(s): boolean`: `source !== null && !tocDone`.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`:
  - `fetchBadge: the chapter being downloaded shows Đang tải; inferred locks still show Bị khoá`.
  - `sourceHeader formats counts with dots`.
  - `canSelectForAudio is false for chapters without text`.
  - `editLockedWhileToc only for sourced stories with toc not done`.
- [ ] **Step 2:** Chạy `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3:** Cài đặt theo spec 4.8:
  - Nhãn từng chương; nút "Thử lại" trên chương `loi-tai`, lý do hiện ở `title`.
  - Dải lỗi cấp truyện có nút "Tải tiếp"; dòng "Đang tải mục lục 37/182 …"; nút "Thử lại các chương lỗi".
  - Khi `editLockedWhileToc`, các nút xoá/đổi thứ tự/thêm chương bị mờ và ghi "đang tải mục lục".
  - Ô chọn của chương chưa có văn bản bị tắt.
  - Màn Hàng chờ có khối "Tải chương" phía trên các job TTS (bấm vào thì mở truyện). Thẻ ở Thư viện có nhãn tên nguồn và "đang tải".
- [ ] **Step 4:** Danh sách chương với 3.635 dòng: dựng thư viện 3.635 chương bằng `scripts/e2e/lib/lib-tools.ts`, mở màn hình truyện trong `npm run dev`, cuộn hết danh sách. Nếu thời gian vẽ lần đầu > 500 ms hoặc cuộn bị giật thấy rõ, thêm hiển thị theo cửa sổ (chỉ vẽ dòng đang thấy, chiều cao dòng cố định), không dùng thư viện ngoài. Ghi kết quả đo vào commit message.
- [ ] **Step 5:** Chạy `npm run typecheck && npx vitest run && npm run build:app` → PASS.
- [ ] **Step 6:** Commit `feat(ui): trạng thái tải chương, thử lại, khối Tải chương ở Hàng chờ, nhãn nguồn ở Thư viện`.

