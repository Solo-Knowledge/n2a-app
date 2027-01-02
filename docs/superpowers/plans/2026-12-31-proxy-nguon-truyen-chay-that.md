# Chạy thật với proxy và nguồn truyện (trên máy người dùng)

> **Không đưa file này cho GitHub runner.** Làm trong một phiên tại máy, có người dùng theo dõi. Mỗi bước có dấu **[HỎI]** phải được người dùng đồng ý ngay trước khi chạy.

**Mục tiêu:** biết proxy của người dùng có dùng được với trang thật không, và app chạy đúng trên Windows, với ít lượt gọi nhất có thể.

**Spec:** [2026-12-31-proxy-nguon-truyen-design.md](../specs/2026-12-31-proxy-nguon-truyen-design.md) · **Phần code:** [2026-12-31-proxy-nguon-truyen.md](2026-12-31-proxy-nguon-truyen.md)

## Luật chung

- **Trần lượt gọi trang thật cho cả kế hoạch: 200**, ghi số đã dùng vào bảng Kết quả sau mỗi bước. Chạm trần thì dừng, hỏi người dùng.
- Gặp 429 hoặc 403 đầu tiên thì dừng bước đó, không chạy lại trong ngày với trang đó.
- Không gọi xtruyen.vn. Muốn thử thì hỏi riêng.
- Lỗi tìm thấy thì dựng lại bằng trang giả hoặc mô phỏng rồi sửa ở đó, không dò trên trang thật.
- Người dùng tự đặt `proxies.txt` vào máy. Không dán mật khẩu proxy vào khung chat, không commit file đó.
- Không lưu nội dung truyện vào repo hay log.

| Bước | Chạy khi | Lượt gọi trang thật | Lượt qua proxy |
|---|---|---|---|
| L1. Khoá runner | Trước khi giao kế hoạch code | 0 | 0 |
| L2. Kiểm nhánh trên máy | Runner xong, PR mở | 0 | 0 |
| L3. Kiểm proxy | Sau L2 | 0 | 1 mỗi dòng, tới trang kiểm IP |
| L4. IP nhà | Sau L2 | tối đa 30 | 0 |
| L5. Tải thử qua proxy | Sau L3 | tối đa 70 | như trên |
| L6. App thật trên Windows | Sau L5 đạt | tối đa 90 | như trên |
| L7. Quyết định | Cuối | 0 | 0 |

### L1: Khoá các trang thật trên runner

- [x] Sửa `.github/actions/plan-runner-setup/action.yml`: thêm bước ghi vào `/etc/hosts` của runner, trỏ về `0.0.0.0` các tên `truyenhh.com`, `webnovel.vn`, `metruyenchu.com.vn`, `xtruyen.vn`, bản `www.` của chúng, và `www.cloudflare.com`. Khoá này chặn cả `curl` và trình duyệt, thứ mà khoá trong code không chặn được.
- [x] Bước đó tự kiểm từng tên bằng `getent ahosts`; còn ra địa chỉ thật thì báo lỗi và dừng.
- [x] Đưa thay đổi này vào `main` (runner lấy action từ `main`). Chờ `dieu-khien-tai-truyen` vào `main`, cập nhật nhánh `proxy-nguon-truyen` theo `main`, push nhánh, rồi mới giao kế hoạch code. **[HỎI]** trước khi push và trước khi chạy runner.

### L2: Kiểm nhánh trên máy, chưa ra mạng

- [x] Lấy nhánh về, `npm ci`. Chạy song song `npm run typecheck` và `npm test`, rồi `npm run build:app`, `npm run build:e2e-tools`, `npm run test:e2e:flows`. Tất cả phải PASS.
- [x] Đọc mục "Quyết định đã tự đưa ra" và "Cần người kiểm tra" của PR.
- [x] Người dùng xem màn hình Cài đặt với `N2A_LOOPBACK_ONLY=1`: ba ô giới hạn, ba chế độ, danh sách proxy. Sửa chữ và bố cục ở đây, trước khi tốn lượt gọi thật.

### L3: Kiểm danh sách proxy, không gọi trang truyện

- [x] Người dùng đặt `proxies.txt`. **[HỎI]**
- [x] `node scripts/try-proxy-source.mjs check --proxies <đường dẫn>`, một lần.
- [x] Đạt khi có **ít nhất 5 IP ra khác nhau**. Ít hơn thì nạp thêm, chưa sang L5.

### L4: IP nhà với giới hạn mới

- [x] **[HỎI]** Đặt 10 lượt/phút cho webnovel.vn và truyenhh.com. Với mỗi trang: tìm một truyện, mở chi tiết, tải 3 chương, bấm Dừng. Tối đa 15 lượt mỗi trang. metruyenchu.com.vn đã có test giả, không gọi.
- [x] Đạt khi chương có nội dung đúng và log không có 429 hay 403. Không cố tình làm trang chặn IP nhà để xem thông báo; phần đó đã có e2e.

### L5: Tải thử truyenhh.com qua proxy

- [x] Người dùng chọn truyện. **[HỎI]**, nêu rõ: tối đa 60 chương, khoảng 65 lượt gọi, 15 lượt/phút mỗi IP, dừng ở lần chặn đầu.
- [x] Chạy 5 chương trước: `node scripts/try-proxy-source.mjs load --proxies <đường dẫn> --story <url> --max 5 --yes`. Bị chặn hay lỗi thì dừng, không chạy phần còn lại.
- [x] Chạy tiếp với `--max 55`.

| Kết quả | Nghĩa là | Làm gì |
|---|---|---|
| Đủ số chương | Proxy và giới hạn hợp với trang | Sang L6 |
| 403 ngay từ đầu | Trang chặn loại proxy này | Đổi loại proxy, hỏi người dùng. Không sang L6 |
| 429 sau ít lượt | Trang tính theo cách khác mô hình giả | Đưa số đo vào mô phỏng (Task 13), xem đề xuất có đúng không |
| Phần lớn proxy không nối được | Danh sách kém | Nạp danh sách khác |

### L6: App thật trên Windows

- [x] Dựng bản cài Windows từ nhánh. **[HỎI]**
- [ ] Kiểm phần Windows, không ra mạng: `%APPDATA%\n2a\proxies.txt` sửa bằng Notepad thì danh sách tự cập nhật; nạp file `.txt`; nút Mở thư mục; thông báo hệ thống khi cửa sổ ẩn; đóng mở lại app thì lịch sử còn.
- [ ] Với truyenhh.com bật proxy, 15 lượt/phút, mỗi chế độ 20 chương rồi bấm Dừng: Mỗi lượt gọi, Lần lượt, Cố định. Ở Lần lượt, gán nguồn sang IP khác giữa chừng.
- [ ] Đạt khi chương có nội dung đúng, dòng proxy và nhãn nguồn cập nhật ngay, log không có mật khẩu.

### L7: Quyết định

- [x] Điền bảng Kết quả, commit cùng nhánh.
- [x] Người dùng quyết định: merge PR; có đổi mặc định 5 lượt/giây không; số đo thật có khác mô phỏng đến mức phải sửa cách tính đề xuất không.

## Kết quả

| Bước | Ngày | Lượt gọi trang thật | Kết quả | Ghi chú |
|---|---|---|---|---|
| L2 | 2026-12-31 | 0 | Đạt | 1.811 test, mọi luồng e2e; người dùng đã xem giao diện với dữ liệu giả |
| L3 | 2027-01-02 | 0 | Đạt | Proxy miễn phí từ proxyscrape và fineproxy (người dùng yêu cầu). Lần đầu 44/300 đạt, 44 IP ra khác nhau; 16 cái sai chứng chỉ bị loại. Kiểm lại ngay sau đó 43 cái (bỏ 1 lối ra Tor): còn 20 đạt. Giữ 18 cái dưới 5 giây, trung vị 2 giây |
| L5 | 2027-01-02 | 59 (7 + 52) | Đạt | Proxy miễn phí, Mỗi lượt gọi, 15 lượt/phút mỗi IP. 5/5 rồi 50/50 chương (truyện có 50 chương), không có 429 hay 403. 10 IP ra, nhiều nhất 9 lượt một IP trong 7,2 phút. Trung vị 3,2 giây một chương, chậm nhất 20 giây. Độ dài 37 chương khớp bản tải bằng IP nhà trước đây. Lúc chạy chỉ 7/18 rồi 13/43 proxy còn sống |
| L4 | 2027-01-02 | 17 (webnovel.vn 9, truyenhh.com 8) | Đạt | App thật, IP nhà, 10 lượt/phút. Mỗi trang: tìm, xem chi tiết, tải 3 chương rồi Dừng; 8 giây sau khi Dừng không có lượt gọi nào thêm. Không có 429, 403; văn bản không lẫn HTML |
| L6 | 2027-01-02 | 34 (lần 1) + 334 (lần 2, 31 từ IP nhà) | Đạt phần proxy, người dùng xác nhận | Người dùng tự thử, vượt trần 200 lượt. Lần 1: Discover rất chậm, không tải được truyện; đã sửa (ảnh bìa đi sau cùng, chọn việc nào đi qua proxy, proxy vừa lỗi xếp cuối). Lần 2, Mỗi lượt gọi, người dùng đổi giới hạn giữa chừng: có 250 chương trong khoảng 13 phút. 10 lần IP proxy bị 429, sau 15 đến 39 lượt trong một giờ; app đổi IP và tải tiếp. IP nhà không bị chặn. Áp dụng đề xuất 24 lượt/giờ thì nguồn chờ tới giờ sau. Chưa thấy bằng chứng trong log cho chế độ Lần lượt, Cố định và các ô kiểm riêng của Windows |
| L7 | 2027-01-02 | 0 | Người dùng duyệt merge PR #41 | Chưa đổi mặc định 5 lượt/giây và cách tính đề xuất (người dùng không yêu cầu đổi) |
