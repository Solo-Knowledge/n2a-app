### Task 14: Màn hình proxy

**Files:**
- Create: `src/renderer/src/ProxySettings.tsx`
- Modify: `SettingsScreen.tsx` (mục `set-proxy` "Proxy" sau `set-sources`, ô **Dùng proxy** ở mỗi nguồn), `SourceBlockedNotice.tsx` (**Chọn proxy khác**), `view.ts`, `styles.css`
- Test: `view.test.ts`

**Interfaces:**
- Consumes: các lệnh của Task 12, `FAULT_NAME` (Task 6).
- Produces, trong `view.ts`: `proxyRowText(r: ProxyRow, clock): { tone: "ok" | "off" | "busy"; text: string; faults: string[] }`.

- [ ] **Step 1: Viết test hỏng** cho `proxyRowText`: `khả dụng · VN · 0,4 giây`; `không khả dụng · Quá giờ · 10:21`; `đang kiểm…`; `chưa kiểm`; `same-ip` → `không khả dụng · Không đổi được IP`; `bad-answer` → `không khả dụng · Trả lời lạ`; dòng lỗi `truyenhh.com: Gọi quá nhanh (429), dùng lại lúc 10:38`; 407 → `Sai tài khoản proxy (407), sửa dòng này để dùng lại`.
- [ ] **Step 2:** `npx vitest run src/renderer`. Expected: FAIL. Cài hàm, chạy lại. Expected: PASS.
- [ ] **Step 3: Dựng màn hình** theo hình trong mục Màn hình của spec:
  - Ba nút tròn chế độ, câu đếm `24 sẵn sàng · 3 bị chặn · 11 hỏng`, từng dòng với **Kiểm tra** và **Xoá**.
  - Lần lượt: nhãn nguồn có ×, và **+ Nguồn** (nguồn chưa bật proxy hiện mờ). Cố định: nút tròn chọn dòng. Mỗi lượt gọi: không có hai thứ đó. Dòng lỗi hiện ở cả ba chế độ.
  - Ô dán, **Thêm**, **Nạp từ file .txt**, **Mở thư mục**, **Kiểm tra tất cả**, **Xoá proxy hỏng** (hỏi lại, nêu số dòng). Dòng sai được liệt kê kèm số dòng.
  - Danh sách trống: hướng dẫn dạng dòng. Mất mạng khi kiểm: `Mất kết nối mạng, chưa kiểm được proxy nào.`
  - Câu cuối: `Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.`
- [ ] **Step 4:** `npm run typecheck && npx vitest run src/renderer && npm run build:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): quản lý proxy trong Cài đặt`.

