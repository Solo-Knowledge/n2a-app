### Task 3: Trang truyện và ngăn đọc

**Files:**
- Modify: `src/renderer/src/styles.css`, `StoryScreen.tsx`, `ChapterDrawer.tsx`, `kit.tsx`, `main.tsx`, `view.ts`, `view.test.ts`, `scripts/e2e/flows/layout.mjs`, và các flow dựa vào chữ hoặc cấu trúc dòng

**Interfaces — Consumes:** `--menu`, class `menu-hidden` / `menu-over` (Task 2). **Produces:** biến `--drawer`; `statusOf(...)` trả `ChapterStatusView`, không còn `null`.

- [ ] **Step 1: Sửa test `statusOf`** trước: chương có chữ, không audio, không job → `{ tone: "none", text: "Chưa có audio" }`. `co-audio` → `text: "Có audio"`, kèm `durationS` thì vẫn vậy; thêm `chapterLength(c): string | null` trả `"12:35"` cho `754.6` khi trạng thái là `co-audio` hoặc `lech`, còn lại `null`. `co-audio` và `gone` → `"Có audio · Không còn ở nguồn"`. Chạy, thấy hỏng, rồi làm. Ngăn đọc vẫn hiện `Có audio · 12:35`.
- [ ] **Step 2: Thêm vào `layout.mjs`** (chạy, thấy hỏng). Mở chương 1, sai số 1px:

| Cửa sổ | `.drawer` | `main` |
|---|---|---|
| 2560 | 870 | 1306 |
| 1920 | 653 | 979 |
| 1366 | 464 | 697 |
| 1100 | 460 | 900, ngăn phủ lên |
| 1000, đã bấm "Ẩn menu" | 460 | 540 |
| 960 | 460 | 960, ngăn phủ lên |

  Thêm: `.drawer-text` rộng nhất 720px; ở 1000px tên chương rộng ít nhất 120px; ở 1100px vẫn bấm được chương 2 bên cạnh ngăn; ngăn chi tiết ở Discover có cùng bề rộng (thêm vào `discover.mjs`, chỉ cỡ 1920); `.update-banner` không bị ngăn che ở 1100px.
- [ ] **Step 3: Làm CSS.** `--drawer: clamp(460px, calc((100vw - var(--menu)) * .4), 900px)`. Ngăn đẩy trang bằng `margin-right: var(--drawer)`; khi phủ thì không đẩy: menu `docked` và cửa sổ ≤ 1199px, hoặc menu ẩn và cửa sổ ≤ 999px. Dải cập nhật luôn chừa `--drawer`. Nội dung ngăn tối đa 720px, căn giữa.
- [ ] **Step 4: Danh sách chương.** Tiêu đề cột: `#`, `Tên chương`, `Trạng thái`, `Dài`. Đầu và dòng dùng chung một mẫu cột, thẳng nhau kể cả khi có thanh cuộn (`scrollbar-gutter: stable`). Trạng thái cố định 170px, các nút thử lại nằm trong cột này và được xuống hàng. Nút sửa, xoá, kéo hiện đè ở mép phải khi rê chuột hoặc có tiêu điểm, không chiếm cột riêng. Bỏ số "1–50 / 100" ở đầu bảng, vì chân bảng đã có.
- [ ] **Step 5: Gộp dòng trạng thái đầu truyện:** `Đang tải mục lục 1/104 … · 4 chương lỗi [Thử lại]`. Tên truy cập của nút vẫn là "Thử lại các chương lỗi". Thiếu phần nào thì bỏ phần đó và dấu `·`.
- [ ] **Step 6: Dòng vừa xem.** Đóng ngăn thì dòng đó có class `last` (nền `--accent` 8%), theo id chương; mở chương khác thì bỏ. Ghi cách nhập gần nhất vào `document.documentElement.dataset.input` (`"mouse"` khi `pointerdown`, `"key"` khi `keydown`, đặt trong `main.tsx`); với `"mouse"` thì `.chapters .title:focus-visible` không có viền. Kiểm trong `layout.mjs`: đóng bằng chuột → có `last`, không viền; mở và đóng bằng Enter, Esc → có viền.
- [ ] **Step 7: Kiểm** `npm run typecheck && npm test`, build, rồi `layout`, `paging`, `discover`, `discover-truyenhh`, `source-check`, `clean`, `cache`, `update` và `test:e2e:app`: đều OK.
- [ ] **Step 8: Commit** `feat(ui): ngăn đọc co giãn, danh sách có cột trạng thái và độ dài`

---

