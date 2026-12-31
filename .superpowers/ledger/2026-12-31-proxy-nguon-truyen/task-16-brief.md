### Task 16: Script chạy thử, chỉ thử với đồ giả

**Files:**
- Create: `scripts/try-proxy-source.mjs`, `scripts/e2e/flows/try-proxy.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs`

**Interfaces:**
- Consumes: `PoliteClient`, `ProxyPool`, `ProxyStore`, nguồn truyenhh.com, `startProxies` (Task 15).
- Produces, dùng ở kế hoạch chạy thật:

```text
node scripts/try-proxy-source.mjs check --proxies <proxies.txt>
node scripts/try-proxy-source.mjs load  --proxies <proxies.txt> --story <url> [--max 60] [--per-minute 15] [--mode perRequest] --yes
```

- [ ] **Step 1: Viết flow hỏng** `try-proxy.mjs`, với proxy và trang giả:
  - `check`: mỗi dòng một kết quả (id không mật khẩu, IP ra, nước, ms hoặc tên lỗi), cuối cùng là số dòng đạt và **số IP ra khác nhau**. Trang truyện giả nhận 0 lượt.
  - `load` xong 20 chương: mỗi chương in số thứ tự, IP ra, mã HTTP, ms, số ký tự; cuối cùng in số chương, số lượt theo IP, tổng thời gian. Không có mật khẩu, tiêu đề hay nội dung trong đầu ra; không file nào được tạo ngoài thư mục tạm.
  - Trang giả trả 429, rồi lần khác 403: đúng một lượt bị chặn, script dừng, mã thoát 2, in IP và số lượt đã gọi.
  - Thiếu `--yes`: mã thoát 1, in số lượt tối đa sẽ gọi, trang giả nhận 0 lượt. `--max 61` → mã thoát 1.
  - `GITHUB_ACTIONS=true` với địa chỉ truyenhh.com thật → `OutsideBlocked`, mã thoát 1.
- [ ] **Step 2:** `npm run build:e2e-tools && node scripts/e2e/flows/try-proxy.mjs`. Expected: FAIL.
- [ ] **Step 3: Viết script.** Đóng gói phần `core` bằng esbuild vào thư mục tạm, như `build-e2e-tools.mjs`; lịch sử chỉ trong bộ nhớ. Bọc pool bằng một `SourceGate` trả `stop` ngay sau 429 hoặc 403 đầu tiên, nên không có lần thử lại nào.
- [ ] **Step 4:** Chạy lại, rồi `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `chore(proxy): script chạy thử tải qua proxy`.
- [ ] **Step 6: Ghi vào mục "Cần người kiểm tra" của PR**: các task của [kế hoạch chạy thật](2026-12-31-proxy-nguon-truyen-chay-that.md) chưa làm; chưa có gì được thử với proxy hay trang thật.
