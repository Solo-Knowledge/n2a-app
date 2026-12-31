### Task 15: E2e proxy và tài liệu

**Files:**
- Create: `scripts/e2e/lib/proxy-server.mjs`
- Modify: `scripts/e2e/flows/source-limit.mjs`, `scripts/e2e/packaged.mjs`; `docs/ROADMAP.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `AGENTS.md`, `docs/superpowers/specs/2026-12-13-dinh-huong-moi-design.md`, `.claude/skills/them-nguon-truyen/SKILL.md` (nếu nhắc nhịp 1 giây)

**Interfaces:**
- Consumes: `setLimitPerIp` (Task 7), màn hình (Task 14).
- Produces: `startProxies(n): Promise<{ lines: string[]; checkUrl: string; kill(i): void; close(): void }>`. Proxy thứ `i` nối tới trang đích từ địa chỉ `127.0.0.(10+i)` (`localAddress`), nên máy chủ giả thấy mỗi proxy là một IP; trang kiểm trả `ip=<remoteAddress>` và `loc=VN`.

- [ ] **Step 1: Viết các bước e2e:**
  1. Năm proxy, Mỗi lượt gọi, trang chặn sau 20 lượt mỗi IP: 60 chương xong trong dưới một phút, không có thông báo dừng, không lượt nào tới từ `127.0.0.1`.
  2. Lần lượt: gán nguồn sang dòng 2, nhãn chuyển và lượt kế đến từ IP đó; `kill` proxy đó: nhãn sang dòng 3, có dòng báo nhỏ, tải tiếp.
  3. Cố định, mặc định 5 lượt/giây: dừng, thông báo và Cài đặt cùng ghi `16 lượt/phút`, có **Chọn proxy khác**.
  4. Sửa `proxies.txt` bằng tay khi app đang mở: dòng mới hiện ra.
  5. Danh sách 500 dòng giả: gõ dở trong ô dán, danh sách cập nhật, chữ đang gõ còn nguyên.
  6. Mật khẩu của proxy giả không có trong DOM và trong thư mục log.
- [ ] **Step 2:** `npm run build:app && npm run build:e2e-tools`, rồi `xvfb-run -a npm run test:e2e:flows` và `xvfb-run -a npm run test:e2e:packaged`. Expected: PASS; bản đóng gói tải được một chương qua proxy giả (chứng tỏ `undici` có trong gói).
- [ ] **Step 3: Tài liệu.** `nghiep-vu.md`: BR-11 viết lại (giới hạn, bảng lỗi, dừng, không tự chạy lại), BR mới cho đề xuất và cho proxy. `thiet-ke-he-thong.md`: gate, pool, history, đường hầm và lý do không dùng `ProxyAgent`. `ROADMAP.md`: §3 và dòng "Tải dồn dập". Spec định hướng dòng 37 thành: "Vượt khoá, giả mạo user-agent hay trình duyệt. Được đổi IP qua proxy khi người dùng bật cho nguồn đó." `AGENTS.md`: các dòng nguồn truyện, `proxies.txt`, `source-history.json`, biến e2e mới. `git grep -n "minGapMs\|MIN_GAP\|tối thiểu 1 giây"` chỉ còn ra trong `docs/superpowers/`.
- [ ] **Step 4:** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `test(e2e): tải qua proxy; docs: giới hạn tải và proxy`.

