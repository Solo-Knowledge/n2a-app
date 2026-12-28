# Cập nhật ngay trong app

Ngày: 2026-12-28 · Trạng thái: đã làm (bước cập nhật thật trên Windows chưa chạy, chờ job `installer`) · Cỡ việc: thay đổi nhỏ

Mục có dấu **(đề xuất)** là chi tiết người viết thêm sau khi thiết kế được duyệt.

## 1. Mục đích

Mở n2a là biết có bản mới; bấm một nút thì app tải, cài và tự mở lại. Thay cho việc lên GitHub tải bộ cài rồi cài đè. Thay quyết định "không tự cập nhật" ở spec 3c và roadmap.

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Tự kiểm tra khi app khởi động, và khi mở lại cửa sổ từ khay nếu lần kiểm trước đã quá 6 giờ.
- Nút "Cập nhật": tải có phần trăm và nút Huỷ, dừng hàng chờ sạch, cài im lặng, tự mở lại.
- Nút "Kiểm tra cập nhật" trong Cài đặt.

**Không làm**
- Tự tải hay tự cài khi người dùng chưa bấm.
- Ký số; kênh beta; quay về bản cũ; cập nhật tại chỗ cho bản portable.
- Tải phần khác biệt **(đề xuất)**: tên bộ cài chứa mã commit nên thư viện không tìm được dữ liệu so sánh của bản cũ. Mỗi lần tải cả bộ cài, khoảng 160 MB.

**Phản mục tiêu**
- Mất chữ đang sửa, mất tiến độ hàng chờ, cấu hình hay thư viện vì cập nhật.
- Báo lỗi làm phiền khi chỉ là mất mạng lúc tự kiểm tra.

## 3. Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **`electron-updater` + GitHub Releases (đã chọn)** | Hợp với `electron-builder` và NSIS đang dùng; có sẵn kiểm SHA-512, tiến độ, cài im lặng, mở lại | Thêm một dependency; CI phải đăng `latest.yml` |
| Chỉ báo và mở trang tải | Ít việc | Vẫn phải tự cài |
| Tự viết phần tải và cài | Không thêm dependency | Làm lại thứ thư viện đã có |

## 4. Hành vi

Dải thông báo ở đầu vùng nội dung, có cả ở màn chọn thư viện:

```
Có bản mới 0.2.0 (đang dùng 0.1.0)     [Xem thay đổi] [Để sau] [Cập nhật]
Đang tải bản 0.2.0… 45%                                           [Huỷ]
Đã tải xong bản 0.2.0                          [Khởi động lại để cập nhật]
Đang cài bản 0.2.0, n2a sẽ tự mở lại…
Không tải được bản cập nhật. Chi tiết có trong log.   [Để sau] [Thử lại]
```

- **Để sau** ẩn dải của đúng phiên bản đó đến lần khởi động app sau; Cài đặt vẫn hiện.
- **Tải xong** thì cài ngay. Riêng khi đang mở một hộp thoại hoặc ngăn chương **(đề xuất)**, app đợi người dùng bấm "Khởi động lại để cập nhật", để không mất chữ đang sửa. Chữ chưa lưu thì hỏi trước, như khi rời màn hình.
- **Cài:** dừng hàng chờ như khi bấm Thoát (chờ tối đa 10 giây) rồi mới chạy bộ cài. Việc đang làm quay về hàng chờ. Không chạy được bộ cài thì app tự mở lại bản cũ.
- **Thoát app khi đã tải xong mà chưa cài:** không tự cài.
- **Bản portable** (cạnh `n2a.exe` không có `Uninstall n2a.exe`): nút là "Mở trang tải".
- **Bản dev và ngoài Windows:** không kiểm tra; Cài đặt ghi "Chỉ bản đóng gói trên Windows mới kiểm tra được cập nhật."
- **Lỗi:** tự kiểm tra hỏng thì chỉ ghi log và giữ trạng thái cũ. Bấm kiểm tra tay hoặc tải hỏng thì báo trên màn hình; bản mới đã tìm thấy trước đó vẫn còn nút để tải. Kiểm tra hỏng không tính vào hạn 6 giờ: lần mở cửa sổ kế tiếp kiểm tra lại.

## 5. Phát hành

Vẫn đẩy tag `vX.Y.Z`. Release có thêm `latest.yml` (phiên bản, tên file, SHA-512). CI thử cập nhật thật: cài bản 0.0.0, trỏ nó tới máy chủ cục bộ, bấm nút trong app, chờ bản mới tự mở lại.

## 6. Giới hạn đã chấp nhận

- 0.1.0 chưa có tính năng này: phải cài tay một lần lên bản đầu tiên có nó.
- Chưa ký số: SHA-512 chỉ chứng tỏ file đúng như trên GitHub, không chứng tỏ ai phát hành. Ai chiếm được quyền phát hành của repo thì đẩy được bản độc hại.
- Bản dựng từ `main` lấy `major.minor` trong `package.json` (đang là `0.0`) cộng số lần chạy CI, nên thấp hơn mọi bản phát hành từ 0.1.0 và vẫn được báo cập nhật. Nếu sau này nâng số trong `package.json` lên bằng bản phát hành thì bản dựng từ `main` có thể cao hơn và không thấy bản phát hành là mới.
- Bộ cài hỏng sau khi app đã thoát (ví dụ bị phần mềm diệt virus chặn): app không tự mở lại; người dùng mở lại tay.
