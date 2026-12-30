# Nguồn truyện metruyenchu.com.vn

> 2026-12-30. Người dùng đã đồng ý hướng xử lý chương cuối bị khoá, chương rỗng và các mục "để lại sau". Người dùng đã duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.

## Vì sao

Người dùng muốn lấy truyện từ metruyenchu.com.vn để tạo audio. Nội dung chương nằm sẵn trong HTML, nên nguồn này đi theo mẫu truyenhh.com và không cần cửa sổ ẩn như xtruyen.vn.

## Mục tiêu

- metruyenchu.com.vn có trong Discover: đề xuất, tìm kiếm, chi tiết, lưu vào thư viện. Bật/tắt được trong Cài đặt, mặc định bật.
- Tải chương, kiểm tra chương mới và đồng bộ chạy bằng code sẵn có, không sửa `src/core/library`, `src/main`, `src/renderer`.
- Các nguồn cũ không đổi cách chạy.

**Không làm lần này**
- Lấy hay nhập mã để mở chương cuối.
- Cắt watermark, khôi phục chữ bị che, bỏ ký tự ẩn.
- Tìm nhiều trang kết quả *(quyết định của Claude)*.

**Hỏng nếu:** lưu trang đòi mã hoặc trang rỗng thành nội dung chương; lưu mục lục cụt hoặc lặp; một chương rỗng làm dừng cả nguồn.

## Chương cuối bị khoá

Chương mới nhất của mỗi truyện không có chữ. Trang hiện một ô đòi mã, và muốn có mã phải tìm Google rồi bấm vào website quảng cáo. Cả 4 truyện đã thử đều như vậy, kể cả truyện đã hoàn thành.

Đây là chương khoá, không phải rào kỹ thuật được phép vượt: trang không hiện chữ cho khách chưa có mã. Khi `.truyen` có `#formcode`, `chapter` trả `{ kind: "locked" }`.

- **Truyện đang ra:** luôn chậm một chương. Lần kiểm tra chương mới sẽ thử lại chương khoá, như app đang làm, và tải khi trang đã mở nó.
- **Truyện đã hoàn thành:** thiếu chương kết. Người dùng chấp nhận hạn chế này. README ghi rõ.

## Chương rỗng

*Hoa Sơn Tái Khởi* ghi 1.937 chương, nhưng cả 9 chương đã thử trong khoảng 345–1936 đều có `.truyen` trống.

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Báo lỗi từng chương, tải tiếp** | Không bỏ sót chương còn chữ phía sau; có thể mở gần 1.600 trang rỗng, khoảng 35–40 phút | **Người dùng chọn** |
| B. Dừng truyện sau vài chương rỗng liên tiếp | Ít request hơn; phải sửa phần tải dùng chung | |

`chapter` phân biệt ba trường hợp:

| Trang | Kết quả |
|---|---|
| Có `.current-chapter`, `.truyen` không có chữ và không có phần tử nào ngoài `p`, `br`, `div`, `span` trắng | `{ kind: "ok", text: "" }`. Bước kiểm tra sẵn có của app ghi chương là lỗi tải, "Trang không có nội dung chương.", rồi tải tiếp |
| Thiếu `.truyen` hoặc `.current-chapter` | `SourceLayoutChanged` |
| `.truyen` không có `#formcode`, không ra chữ, nhưng có phần tử khác (ảnh, form…) | `SourceLayoutChanged` |

Quy tắc của dự án cấm biến *phần tử bị thiếu* thành chương rỗng. Ở đây phần tử vẫn còn và trang thật sự để trống; chương rỗng cũng không bao giờ được lưu.

## Module `src/core/sources/metruyenchu-com-vn.ts`

`id` là `metruyenchu-com-vn`, tên `metruyenchu.com.vn`. Theo khảo sát 2026-12-30:

| Hàm | Trang | Đọc từ |
|---|---|---|
| `suggestions` | `/` | "Truyện hot" (`#slide .item`); "Truyện đã hoàn thành" (`.item` trong khối `.full-wrapper` có `h2` đó): link, tên ở `h3`, ảnh |
| `search` | `/search?q=` | `.truyen-list .item`: `h3 a`, ảnh, tác giả (link `/tac-gia/`), "Số chương". Không có kết quả: trong `.title-list` có câu "Không có kết quả nào" |
| `story` | `/<slug>` | `h1[itemprop=name]`, `og:image`, `[itemprop=author]`, `.li--genres a`, `[itemprop=description]`, "Số chương" |
| `toc` | Trang truyện, rồi `/get/listchap/<bid>?page=<k>` | `#chapter-list li a`; các trang sau là JSON `{ data: "<html>" }` có cùng cấu trúc |
| `chapter` | `/<slug>/chuong-N-<mã>` | `.truyen`, có cả kiểu `<p>` lẫn `<br>`; tiêu đề ở `.current-chapter` |

`robots.txt` của trang không cấm đường dẫn nào ở trên, nên không có ngoại lệ mới.

### Mục lục

- `bid` lấy từ `input[name=bid]`. Số trang là số lớn nhất trong các lệnh `page(<bid>,<k>)` của `.paging`, và được đọc lại ở mỗi trang: trang sau nêu số lớn hơn thì đọc tiếp, nên mục lục không bị cắt khi web bỏ liên kết "Cuối" hay truyện vừa thêm trang. Không có `.paging` là một trang.
- **Xin trang vượt quá trang cuối, web trả lại trang 1.** Mỗi trang sau phải có số ở `.paging a.active` đúng bằng trang đã xin và không trùng địa chỉ nào đã có. Mọi trang trừ trang cuối phải dài bằng trang 1. Sai thì báo `SourceLayoutChanged`.
- Trang đầu có đúng 100 chương mà không có `.paging`: chỉ nhận khi "Số chương" không quá 100, nếu không thì báo `SourceLayoutChanged`.
- `index` là thứ tự trong danh sách, tính từ 1, không phải số chương: *Hoa Sơn Tái Khởi* bắt đầu từ chương 80, và *Phàm Võ Thành Nói* có một mục không đánh số.
- Địa chỉ chương có đuôi ngẫu nhiên, nên luôn lấy từ mục lục. Đuôi của chương đã so không đổi giữa hai lần tải.

### Chi tiết khác

- "Số chương" của trang có thể lệch: *Phàm Võ Thành Nói* ghi 73, mục lục có 74. Vì vậy `chaptersApprox` là `true`, và không bắt số này phải khớp mục lục.
- Tác giả "Đang cập nhật" coi như không có.
- Tiêu đề bỏ tiền tố "Chương N:" như truyenhh.com.
- Thiếu phần bắt buộc thì báo `SourceLayoutChanged`, không trả danh sách rỗng.

## Kiểm thử

- Fixture trong `fixtures/metruyenchu-com-vn/` lấy bằng script chạy tay trên máy người dùng (Cloudflare đã chặn runner GitHub ở xtruyen.vn, và trang này cũng dùng Cloudflare); nội dung chương và giới thiệu thay bằng văn bản giả.
- Test từng hàm. Có ca: chương khoá, chương rỗng, thiếu phần tử, hai kiểu `<p>` và `<br>`, mục lục một trang và nhiều trang, web trả lại trang 1, trang giữa bị cụt, JSON sai dạng, tìm không có kết quả.
- Test với code tải sẵn có: chương rỗng thành lỗi tải và chương sau vẫn tải; chương khoá được mở ở lần kiểm tra sau.
- E2e `discover-metruyenchu.mjs` chạy với máy chủ giả trên máy.
- `metruyenchu-com-vn.network.test.ts` chạy tay với trang thật.

## Rủi ro

- **Chậm:** tìm kiếm đo được 6–13 giây, mỗi trang mục lục 8–11 giây. Giới hạn chờ hiện tại là 30 giây nên vẫn đủ. Mục lục 1.900 chương mất khoảng 3–4 phút, xen kẽ với tải chương.
- Trang có thể đổi cách khoá, ví dụ khoá thêm chương. Nếu vẫn dùng `#formcode` thì n2a nhận ra; nếu không thì báo `SourceLayoutChanged`.
- Chưa thử tải hàng trăm chương liên tục, nên chưa biết giới hạn của trang.

## Để lại sau (ghi vào `docs/ROADMAP.md` §5)

- Watermark trong nội dung (`/tuyet-dau-mua`, chương 1, 6, 9). Trước mắt người dùng thêm được quy tắc cắt cho nguồn này trong app.
- Chữ bị chèn dấu chấm (`/tuyet-dau-mua`) hoặc `·` và ký tự ẩn U+200C (`/ta-lay-dao-qua-chung-truong-sinh`, chương 1, 47, 92).
- Chuỗi dài chương rỗng (`/hoa-son-tai-khoi`, từ chương 345): cân nhắc dừng sớm.
- Tìm nhiều trang kết quả.

## Khi làm

Làm trên nhánh `nguon-metruyenchu`, theo skill `them-nguon-truyen` từ bước 3. Nhánh `nguon-xtruyen` cũng sửa danh sách nguồn, `AGENTS.md` và `docs/ROADMAP.md`, nên nhánh merge sau phải xử lý xung đột.
