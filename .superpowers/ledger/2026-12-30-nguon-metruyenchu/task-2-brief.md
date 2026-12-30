### Task 2: Đăng ký, e2e, tài liệu

**Files:**
- Create: `src/core/sources/metruyenchu-com-vn.network.test.ts`, `scripts/e2e/lib/metruyenchu-server.mjs`, `scripts/e2e/flows/discover-metruyenchu.mjs`
- Modify: `src/core/sources/index.ts`, `src/core/sources/index.test.ts`, `scripts/e2e/flows/run-all.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`

**Interfaces:**
- Consumes: `makeMetruyenchuComVn` (Task 1), fixture.
- Produces: `N2A_SOURCE_BASE_METRUYENCHU_COM_VN`; `startMetruyenchuServer(): Promise<{ base, requests, setState, close }>`, `useMetruyenchuEnv(base)` (đặt biến của nguồn này, `N2A_E2E`, `N2A_SOURCE_MIN_GAP_MS`; xoá biến của các nguồn khác).

- [ ] **Step 1:** Sửa `index.test.ts` trước: thứ tự `["webnovel-vn", "truyenhh-com", "metruyenchu-com-vn"]`, và với `N2A_E2E=1` chỉ có biến mới thì chỉ còn `metruyenchu-com-vn`. Chạy `npx vitest run src/core/sources/index.test.ts`, thấy FAIL; đăng ký trong `SOURCES`; chạy lại, PASS.
- [ ] **Step 2:** Viết `metruyenchu-server.mjs` theo `truyenhh-server.mjs`, phát fixture trên 127.0.0.1. `setState({ chapters })`, ban đầu 10, quyết định trang truyện `/tuyet-dau-mua` có bao nhiêu mục (`li` sinh theo mẫu của fixture). Chương cuối trả `chapter-locked.html`, chương 3 trả `chapter-empty.html`, còn lại luân phiên `chapter-p.html` và `chapter-br.html`.
- [ ] **Step 3:** Viết flow theo `discover-truyenhh.mjs` (nút kiểm tra chương mới: xem `source-check.mjs`), kiểm:

```js
// Discover shows "Truyện hot" and "Truyện đã hoàn thành"
// search "tuyết đầu mùa" -> card "Tuyết Đầu Mùa" -> "Lưu vào thư viện"
// 10 chapters: 8 with text starting "Đoạn giả số 1", chapter 3 loi-tai with "Trang không có nội dung chương.", chapter 10 bi-khoa
// setState({ chapters: 12 }), press "Kiểm tra chương mới"
// 12 chapters: 10 and 11 now have text, 12 is bi-khoa, 3 still loi-tai
// jobs table is empty
```

- [ ] **Step 4:** Thêm `"discover-metruyenchu"` sau `"discover-truyenhh"` trong `run-all.mjs`. Chạy `npm run build:app && npm run build:e2e-tools && N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/discover-metruyenchu.mjs`. Expected: mọi dòng ok, mã thoát 0.
- [ ] **Step 5:** Viết `metruyenchu-com-vn.network.test.ts` theo `truyenhh-com.network.test.ts`: đề xuất có hàng không rỗng; tìm "tuyết đầu mùa" có `/tuyet-dau-mua`; mục lục truyện đó có 10 chương; chương 1 `ok` và dài ít nhất 1.000 ký tự; chương 10 `locked`. Địa chỉ chương lấy từ `toc`. Chỉ kiểm bằng `npm run typecheck`, không chạy trên runner.
- [ ] **Step 6:** Tài liệu: sửa mọi chỗ `grep -n truyenhh AGENTS.md README.md docs/ROADMAP.md docs/thiet-ke-he-thong.md` chỉ ra có nói về danh sách nguồn. Riêng:
  - `README.md`: với metruyenchu.com.vn, chương mới nhất của mỗi truyện bị khoá nên truyện đang ra chậm một chương, truyện đã hoàn thành có thể thiếu chương kết; có truyện nhiều chương rỗng, các chương đó hiện lỗi tải.
  - `AGENTS.md`: module, fixture, biến môi trường, flow; `#formcode` là `locked` và không bao giờ lấy mã; văn bản rỗng chỉ dành cho trang thật sự để trống; fixture phải lấy từ máy người dùng vì Cloudflare chặn runner.
  - `docs/ROADMAP.md`: dòng "Đã xong", nhật ký §6, liên kết spec, và §5 ghi đủ các mục "Để lại sau" của spec, cộng: chưa thử tải hàng trăm chương liên tục.
- [ ] **Step 7:** Commit `feat(sources): đăng ký metruyenchu.com.vn, e2e và tài liệu`.

---

