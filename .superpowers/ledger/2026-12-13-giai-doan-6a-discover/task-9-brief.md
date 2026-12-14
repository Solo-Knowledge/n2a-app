### Task 9: E2e, smoke, bản đóng gói, tài liệu, ROADMAP

**Files:**
- Create: `scripts/e2e/flows/discover.mjs`, `scripts/e2e/lib/fixture-server.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs` (thêm `"discover"`), `scripts/smoke.mjs` + `scripts/e2e/lib/lib-tools.ts` (thêm `makeV9Library`, kiểm nâng 9 → 10), `scripts/e2e/packaged.mjs` (gọi `discoverSuggestions` với máy chủ fixture: kiểm `node-html-parser` có trong gói)
- Modify: `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `README.md`, `AGENTS.md`, `docs/ROADMAP.md`

**Interfaces:**
- Consumes: mọi thứ ở trên. `fixture-server.mjs`: `startFixtureServer(dir: string): Promise<{ base: string; requests: string[]; close(): Promise<void> }>`. Máy chủ phát fixture `webnovel-vn` theo đường dẫn. Trang mục lục giữa trả `story.html`. Chương ≤ 20 trả `chapter-open.html`, còn lại trả `chapter-locked.html`. Có `robots.txt`. Ảnh bìa là một webp nhỏ.

- [ ] **Step 1:** Viết `discover.mjs`. Chạy app với `N2A_E2E=1`, `N2A_SOURCE_BASE_WEBNOVEL_VN=<base>`, `N2A_PROVIDER=fake`, rồi:
  1. Mở Discover, thấy hai hàng.
  2. Tìm "huyền giám" có kết quả.
  3. Mở chi tiết, thấy câu "Chỉ tải chương miễn phí…".
  4. Bấm "Lưu vào thư viện" → chuyển sang màn hình truyện.
  5. Chờ tới khi chương 1–20 có văn bản và có ít nhất một chương "Bị khoá".
  6. Kiểm không có job audio nào.
  7. Tạo audio "1 đến hết": thông báo có "bỏ qua … chương chưa có nội dung".
  8. Đóng app khi việc tải còn đang chạy. Để làm được, cho máy chủ fixture trả chậm 300 ms mỗi chương ở lượt đầu. Mở lại thì tải tiếp: các chương 1–20 không bị tải hai lần (đếm `requests`).
- [ ] **Step 2:** Smoke: dựng thư viện v9 bằng `makeV9Library`, mở bằng lib-tools, kiểm `user_version === 10` và dữ liệu còn nguyên.
- [ ] **Step 3:** Chạy `npm run check`, `xvfb-run -a npm run test:e2e:app`, `xvfb-run -a npm run test:e2e:flows`, `npm run test:e2e:packaged` → tất cả xanh.
- [ ] **Step 4:** Cập nhật tài liệu theo spec 4.11:
  - `thiet-ke-he-thong.md`: `core/sources`, `runDownloads`, schema 10, luật boundaries.
  - `nghiep-vu.md`: kiểm nội dung, quy tắc 5 chương khoá, nhịp tải.
  - `README.md`: Discover, chỉ chương miễn phí, bật/tắt nguồn.
  - `AGENTS.md`: fixture, `test:network`.
  - ROADMAP: đánh dấu các mục 6a `[x]` kèm ngày, dòng "Spec / plan" trỏ spec + plan.
- [ ] **Step 5:** Commit `test(e2e)+docs: flow Discover, smoke nâng schema 9→10, tài liệu và ROADMAP giai đoạn 6a`.
