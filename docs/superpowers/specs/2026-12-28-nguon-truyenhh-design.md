# Nguồn truyện truyenhh.com

> 2026-12-28. Người dùng đã duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.

## Vì sao

Người dùng muốn lấy truyện từ truyenhh.com (ví dụ `/truyen/tien-nhiem-deu-la-alpha/`) để tạo audio, như đang làm với webnovel.vn. Kho có khoảng 23.000 truyện.

## Mục tiêu

- truyenhh.com xuất hiện trong Discover: hàng đề xuất, tìm kiếm, chi tiết truyện, lưu vào thư viện. Bật/tắt được trong Cài đặt, mặc định bật.
- Tải chương, kiểm tra chương mới và đồng bộ nội dung chạy như với webnovel.vn, không sửa `core/library`.

**Không làm lần này** *(quyết định của Claude)*
- Dán link vào ô tìm: tìm theo tên đã ra đúng truyện.
- Khôi phục chữ bị trang che (`ph*t t*nh`): giữ nguyên như nguồn, vì đoán có thể sai.
- Đăng nhập, tính năng VIP, tìm nhiều trang kết quả.

**Hỏng nếu:** lưu trang lỗi, trang chặn hay phần quảng cáo thành nội dung chương; ngoại lệ `robots.txt` lan sang đường dẫn hay nguồn khác.

## Các hướng tìm kiếm đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| A. Chỉ dán link | Gọn nhất, nhưng không tìm được theo tên | |
| B. Tìm trên máy qua sitemap | Đúng `robots.txt`, nhưng lần đầu chờ khoảng 35 giây, tên không dấu, không bìa | |
| **C. Dùng trang tìm kiếm `/?s=`** | Nhanh (khoảng 1 giây), đủ tên, bìa, tác giả, số chương. `robots.txt` của trang cấm; n2a có thể bị chặn | **Người dùng chọn**, chấp nhận rủi ro vì dùng cá nhân |

## Ngoại lệ `robots.txt`

- `PoliteClient.getText` nhận thêm `ignoreRobots?: true`. Chỉ `search` của nguồn này dùng, cho đúng `/?s=<từ khoá>`, và chỉ khi người dùng bấm Tìm.
- Mọi yêu cầu khác vẫn theo `robots.txt`. Giãn cách, lùi khi 429/5xx và user-agent `n2a/<phiên bản>` giữ nguyên, kể cả với tìm kiếm.
- Trang trả 401/403 thì báo "từ chối n2a" như hiện nay, không lách.
- `robots.ts` hiện coi `*` là ký tự thường nên bỏ sót các luật như `/?s=*`. Sửa để hiểu `*` và `$` cuối dòng. Nhờ vậy ngoại lệ là chủ ý ghi trong code, không phải do lỗi.
- `docs/ROADMAP.md` §3 ghi ngoại lệ này và lý do.

## Module `src/core/sources/truyenhh-com.ts`

`id` là `truyenhh-com`, tên `truyenhh.com`. Theo khảo sát 2026-12-28:

| Hàm | Trang | Đọc từ |
|---|---|---|
| `suggestions` | `/` | "Đề cử hôm nay" (`.shelf .shelf-item`), "Truyện hot" (`.home-hot .truyen-col`) |
| `search` | `/?s=` | `.sr-list .sr-item`: `.sr-title a`, ảnh, tác giả và số chương trong `.sr-meta`. Không có kết quả: `.empty-search-state` |
| `story` | `/truyen/<slug>/` | `h1`, `og:image`, tác giả (link `/tac-gia/`), `.truyen-detail-genre a`, `.truyen-intro-body`, số chương ở `.truyen-detail[data-total]` (chính xác) |
| `toc` | `/truyen/<slug>/?tc=N` | `.js-chap-list .chuong-row`: số ở `data-o`, 50 chương mỗi trang. Số trang là `data-page` lớn nhất trong `.chuong-pager`; không có phân trang là 1 trang |
| `chapter` | `/truyen/<slug>/chuong-N/` | `.chuong-content`; tiêu đề ở `.rh-chuong` |

- Bỏ phần ẩn `.screen-reader-text` khỏi tên truyện ("(đã hoàn thành)").
- Tiêu đề mục lục bỏ tiền tố "Chương N:". Chương chỉ có số thì giữ "Chương N" trong mục lục, còn `chapter` không trả tiêu đề.
- Chỉ lấy kết quả trong `.sr-list`, vì cột bên có bảng xếp hạng cũng chứa link truyện.
- Thiếu phần bắt buộc, hoặc `.chuong-content` rỗng, thì báo `SourceLayoutChanged`, không trả danh sách hay chương rỗng.
- **Chương khoá:** chưa thấy ở ba chương đã mở, nên chưa biết HTML của nó. Nếu có, chương báo lỗi thay vì bị lưu sai; khi gặp thật thì thêm nhận diện.

## Kiểm thử

- Fixture trong `fixtures/truyenhh-com/`, lấy bằng một script chạy tay như với webnovel.vn. Nội dung chương, giới thiệu và `.sr-intro` thay bằng văn bản giả.
- Test cho từng hàm ở trên, cho `*` và `$` trong `robots.ts`, và cho việc chỉ tìm kiếm mới bỏ qua `robots.txt`.
- Địa chỉ giả `N2A_SOURCE_BASE_TRUYENHH_COM`, chỉ có tác dụng khi `N2A_E2E=1`. Khi `N2A_E2E=1`, `builtinSources` bỏ khỏi danh sách mọi nguồn không có biến địa chỉ gốc (`N2A_SOURCE_BASE_WEBNOVEL_VN`, `N2A_SOURCE_BASE_TRUYENHH_COM`), nên e2e không bao giờ gọi trang thật và các flow webnovel cũ không phải sửa. Flow riêng `scripts/e2e/flows/discover-truyenhh.mjs` chỉ đặt biến của truyenhh.com.
- Một `.network.test.ts` chạy tay với trang thật.

## Khi làm

- Làm trên nhánh riêng `nguon-truyenhh`. Thay đổi này không cần đụng `src/main` hay `src/renderer`.
- Cập nhật `AGENTS.md` và `docs/ROADMAP.md`.
