# Cài đặt chung: khởi động khi mở máy, thu nhỏ xuống khay

Ngày: 2027-01-02 · Trạng thái: đã duyệt · Cỡ việc: thay đổi nhỏ

Mục có dấu **(đề xuất)** là chi tiết người viết thêm sau khi thiết kế được duyệt.

## 1. Mục đích

Người dùng tự chọn n2a có chạy khi mở máy không, và nút X ẩn app xuống khay hay thoát hẳn. Trước đây nút X luôn ẩn xuống khay, và app không có phần tự khởi động.

**Không làm:** đổi cách cập nhật; đưa hai cài đặt này vào file xuất cài đặt (chúng thuộc về từng máy).

## 2. Giao diện

Mục đầu tiên của tab Cài đặt:

```
Cài đặt chung

  Khởi động n2a khi mở máy                        [tắt]
  n2a tự chạy ở khay hệ thống, không mở cửa sổ.

  Thu nhỏ xuống khay khi đóng cửa sổ              [bật]
  n2a vẫn chạy và xử lý tiếp hàng chờ. Nếu tắt, đóng cửa sổ sẽ thoát n2a.
```

Ngoài bản đóng gói trên Windows, công tắc đầu bị mờ, chú thích là "Chỉ dùng được trên bản n2a đóng gói cho Windows."

## 3. Hành vi

- **Khởi động khi mở máy** (mặc định tắt): app mở thẳng ở khay. Công tắc đọc trạng thái thật từ Windows, nên tắt trong Task Manager thì ở đây cũng tắt; bật lại ở đây thì Windows cũng bật lại. Mục khởi động gắn với đúng file exe đang chạy.
- Cập nhật hoặc cài đè giữ mục khởi động. Gỡ cài đặt xoá nó, trừ khi nó trỏ tới một bản n2a ở thư mục khác **(đề xuất)**.
- **Thu nhỏ xuống khay** (mặc định bật, như trước): khi tắt, đóng cửa sổ là thoát sạch như lệnh Thoát: việc đang làm quay về hàng chờ, chữ chưa lưu thì mất. "Thoát" ở khay và menu luôn thoát hẳn.
- `config.json` không đọc được thì coi như bật: không thoát ngoài ý muốn **(đề xuất)**.

## 4. Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **Mục Run của Windows qua Electron (đã chọn)** | Có sẵn; Task Manager thấy và tắt được; dùng được cho bản portable | Gắn với đường dẫn exe: dời thư mục portable thì phải bật lại |
| Shortcut trong thư mục Startup | Dễ thấy | Tự tạo và xoá file, khó khớp với Task Manager |
| Lựa chọn trong bộ cài | Không cần giao diện | Bản portable không dùng được, muốn đổi phải cài lại |
