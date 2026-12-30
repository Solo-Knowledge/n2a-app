# Nguồn truyện xtruyen.vn

> 2026-12-30. Người dùng đã duyệt, gồm đọc chương bằng cửa sổ ẩn và ngoại lệ `robots.txt` cho mục lục. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.

## Vì sao

Người dùng muốn lấy truyện từ xtruyen.vn để tạo audio. Sitemap của trang có khoảng 73.000 truyện (truyenhh.com khoảng 23.000).

Khác hai nguồn cũ: HTML của chương chỉ có khoảng 2.000 ký tự đầu. Cả chương nằm trong `readingChapterConfig.encodedData`, và `reading.js` của trang giải ra khi mở. Không có API nào trả nội dung chương.

## Mục tiêu

- xtruyen.vn có trong Discover: đề xuất, tìm kiếm, chi tiết, lưu vào thư viện. Bật/tắt được trong Cài đặt, mặc định bật.
- Tải chương, kiểm tra chương mới và đồng bộ chạy như hai nguồn cũ, không sửa `core/library`.
- Hai nguồn cũ không đổi cách chạy.

**Không làm lần này** *(quyết định của Claude)*
- Tự viết lại bộ giải mã: `reading.js` bị làm rối, trang đổi là hỏng.
- Sửa chương vỡ chữ, khôi phục chữ bị che (`k*ch th*ch`), tìm nhiều trang kết quả, đăng nhập.

**Hỏng nếu:** lưu đoạn xem trước 2.000 ký tự thành cả chương; đọc chương vỡ chữ thành audio; mã của trang ra được mạng hoặc chạm được vào n2a; ngoại lệ `robots.txt` lan sang đường dẫn khác.

## Đọc nội dung chương

1. `PoliteClient` tải trang chương, rồi `pako.min.js` và `reading.js` theo địa chỉ ghi trong trang. Hai file JS giữ trong bộ nhớ theo địa chỉ, nên thường mỗi chương chỉ tốn một request.
2. Một cửa sổ ẩn nhận HTML và hai file đó từ n2a, chạy chúng và trả lại các đoạn văn.
3. Giải xong là khi `#chapter-reading-content` không còn `data-seo-preview`. Quá 10 giây mà chưa xong thì báo lỗi.

**Cửa sổ không ra mạng:** mọi yêu cầu do n2a trả lời, ngoài ba thứ trên đều là 404. Vì vậy quảng cáo, mã theo dõi và bộ quét DevTools (`disable-devtool`, một file tải riêng) không chạy. Mọi lượt gọi tới trang vẫn qua `PoliteClient`: giãn 1 giây, lùi khi 429/5xx, user-agent `n2a/<phiên bản>`.

Đã thử với Electron của n2a trên 5 chương đã tải sẵn: 46–135 ms mỗi chương, kết quả giống hệt khi mở cả trang.

**Cách ly:** `sandbox`, `contextIsolation`, không preload, không Node, tắt DevTools, phiên riêng không lưu đĩa, từ chối mọi quyền, cửa sổ con và điều hướng. File JS chỉ nhận từ `/assets/js/` của chính xtruyen.vn.

### Chỗ đặt trong code

| Phần | Việc |
|---|---|
| `src/core/sources/types.ts` | `SourceCtx` thêm `render?`: nhận địa chỉ, HTML và các script; trả HTML của phần tử cần đọc. `core` không import Electron |
| `src/main/page-renderer.ts` (mới) | Cửa sổ ẩn. Tạo khi cần, mỗi lúc một chương, đóng sau 60 giây không dùng và khi thoát app |
| `src/main/controller.ts`, `src/main/api.ts`, `RunOptions` trong `src/core/library/downloads.ts` | Chuyển `render` vào `SourceCtx`; không đổi logic tải |

`render` không có thì nguồn báo lỗi, không quay về dùng đoạn xem trước.

## Ngoại lệ `robots.txt`

Trang truyện chỉ in sẵn nhóm chương đầu (100 hoặc 200 chương). Các nhóm sau trang lấy từ `/api/web/chapters`, mà `robots.txt` cấm `/api/`.

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Ngoại lệ cho đúng `/api/web/chapters`** | Đủ tên, địa chỉ và thứ tự chương; n2a có thể bị chặn | **Người dùng chọn** |
| B. Đoán `chuong-N` | Đúng `robots.txt`, nhưng thiếu tên chương và sót địa chỉ lạ | |

Với A, chỉ `toc` của nguồn này dùng `ignoreRobots`. Khác truyenhh.com, ngoại lệ này chạy cả ở nền, khi tải và khi kiểm tra chương mới. Ngoại lệ được ghi trong `AGENTS.md` và `docs/ROADMAP.md` §3.

## Module `src/core/sources/xtruyen-vn.ts`

`id` là `xtruyen-vn`, tên `xtruyen.vn`. Theo khảo sát 2026-12-30:

| Hàm | Trang | Đọc từ |
|---|---|---|
| `suggestions` | `/` | "Truyện hot" (`#hot-stories-grid .xt-card`), "Truyện full" (`.xt-shelf-section` có `#heading-full`): `a.xt-card-link[title]`, ảnh |
| `search` | `/?s=` (`robots.txt` cho phép) | `.xt-archive-list .xt-archive-item`: `.xt-archive-title a`, ảnh, tác giả (link `/tacgia/`). Không có kết quả: `.xt-search-count` là "0 truyện" |
| `story` | `/truyen/<slug>/` | `h1.xt-story-title`, `og:image`, tác giả và thể loại trong `.xt-meta-list`, `#xtSynopsisBody`, số chương từ nhóm cuối |
| `toc` | Trang truyện, rồi `/api/web/chapters` | Nhóm đầu: `.chap-group` đầu tiên. Các nhóm sau: gọi với `post_id`, `slug`, `offset`, `limit` ghi trên trang |
| `chapter` | `/truyen/<slug>/chuong-N/` | Phần đã giải của `#chapter-reading-content`; tiêu đề ở `.xt-read-chap-title` |

- `index` của mục lục là thứ tự trong danh sách, không phải số chương: *Hoa Sơn Tái Khởi* bắt đầu từ chương 80 và có 265 chương.
- Số mục của mỗi nhóm phải khớp khoảng ghi ở `summary` ("Chương 201 - 265"). Thiếu, trùng địa chỉ hoặc `ok` khác `true` thì báo `SourceLayoutChanged`, không trả mục lục cụt.
- Nhóm có `data-volume-id` từ 0 trở lên (chia theo quyển) chưa gặp: gọi bằng `volume_id` như trang làm nếu lấy được mẫu, nếu không thì báo lỗi.
- Tiêu đề bỏ tiền tố "Chương N:" như truyenhh.com.
- Thiếu phần bắt buộc thì báo `SourceLayoutChanged`.

## Chương hỏng

- **Vỡ chữ:** chương 3974 *Vạn Cổ Đệ Nhất Thần* bị tách rời từng chữ cái. Nếu hơn 40% số từ chỉ có một chữ cái (chương từ 200 từ), chương đó báo lỗi và không được lưu. Chương hỏng đo được 77%, các chương thường trong mẫu dưới 4%.
- Lỗi này và lỗi giải chữ (quá giờ, cửa sổ hỏng) chỉ tính cho chương đó; các chương sau tải tiếp. Nhưng **3 chương liên tiếp không giải được** thì báo `SourceLayoutChanged` và dừng nguồn: nhiều khả năng trang đã đổi `reading.js`, chạy tiếp chỉ làm cả truyện thành lỗi. Chương vỡ chữ không tính vào 3 chương này.
- **Chương khoá:** chưa thấy ở các chương đã mở. Nếu có, chương báo lỗi thay vì bị lưu sai.

## Kiểm thử

- Fixture trong `fixtures/xtruyen-vn/` lấy bằng script chạy tay; nội dung và giới thiệu thay bằng văn bản giả, `encodedData` thật bị bỏ. Không đưa `reading.js` của trang vào repo.
- Test từng hàm với `render` giả. Có ca: chưa giải xong, quá giờ, vỡ chữ, mục lục cụt, thiếu `render`, và chỉ `toc` bỏ qua `robots.txt`.
- E2e `discover-xtruyen.mjs`: máy chủ nhỏ trên máy phát trang giả và một `reading.js` giả, nên cửa sổ ẩn được chạy thật. Kiểm cả việc cửa sổ không gọi ra ngoài.
- `xtruyen-vn.network.test.ts` chạy tay cho các hàm không cần cửa sổ. Phần giải chữ với trang thật kiểm bằng cách lưu một truyện trong app.

## Rủi ro

- Trang đổi `reading.js`, API hay giao diện thì nguồn ngừng tải và báo lỗi cho đến khi cập nhật n2a.
- Chưa thử tải hàng trăm chương liên tục, nên chưa biết giới hạn của trang.

## Để lại sau (ghi vào `docs/ROADMAP.md` §5)

- Watermark trong nội dung (ví dụ `/truyen/tuyet-dau-mua/chuong-1/`) và chữ bị che (`/truyen/phan-no-thao-quan-phuc-pho-hoang-do-bao-quan-khong-chong-do-noi/chuong-367/`). Trước mắt người dùng thêm được quy tắc cắt cho nguồn này trong app.
- Nhận diện chương khoá, tìm nhiều trang kết quả.

## Khi làm

Làm trên nhánh `nguon-xtruyen`, theo skill `them-nguon-truyen` từ bước 3.
