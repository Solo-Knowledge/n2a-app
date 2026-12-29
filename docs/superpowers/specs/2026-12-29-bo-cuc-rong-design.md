# Bố cục rộng và màn hình so sánh bản đọc

> 2026-12-29. Người dùng đã xem demo và đồng ý với hướng làm. Người dùng đã duyệt bản thiết kế này.
> Demo: [mở bằng trình duyệt](2026-12-29-bo-cuc-rong-mockup.html).
> Thay phần bố cục của [Làm lại giao diện](2026-12-14-lam-lai-giao-dien-design.md) (mục 4.3, ngăn 460px) và phần "Giao diện" của [Bản gửi TTS](2026-12-28-ban-doc-tts-design.md).

## Vì sao

Trên màn hình rộng, app bỏ trống nhiều chỗ và chật ở nơi cần đọc:

- Mọi trang bị giới hạn 1100px. Ở cửa sổ 2560px, mở một chương thì trang bị đẩy sang phải, bỏ trống 812px bên trái.
- Ngăn đọc luôn rộng 460px. Ở cửa sổ 960px, nó ép trang truyện còn khoảng 310px.
- Màn hình so sánh tô đỏ/xanh mọi khác biệt, nên không phân biệt được chỗ app tự chuẩn hoá với chỗ sửa tay. Xung đột nằm ở cuối, xa đoạn liên quan.

## Mục tiêu

- Trang dùng hết chiều ngang còn lại, ở mọi cỡ cửa sổ từ 960px trở lên.
- Đọc chương thoải mái mà vẫn thấy danh sách.
- Nhìn màn hình so sánh là biết đoạn nào đổi, vì sao đổi, và ai đổi.

**Không làm:** đổi quy tắc chuẩn hoá, schema hay cách lưu bản đọc; kéo tay để đổi bề rộng menu và ngăn đọc; giao diện sáng; bố cục cho cửa sổ dưới 960px.

**Hỏng nếu:** mất chữ chưa lưu; hai cột so sánh lệch hàng; ghi sai lý do thay đổi; đóng màn hình so sánh thì danh sách mất trang, bộ lọc hoặc các chương đã chọn.

## Các hướng đã cân nhắc

| Phần | Hướng | Đánh đổi | |
|---|---|---|---|
| Bố cục | **Hai cột co giãn** | Danh sách đổi bề rộng khi mở chương | **Người dùng chọn** |
| | Giữ 1100px, chỉ căn giữa lại | Sửa ít, vẫn trống nhiều và ngăn đọc vẫn chật | |
| | Luôn có ba cột | Không nhảy bố cục, nhưng phải làm lại nhiều và không vừa cửa sổ 1100px | |
| So sánh | **Giữ CodeMirror, gắn chú thích vào từng đoạn** | Phải giữ hai cột thẳng hàng khi có chú thích | **Claude chọn** |
| | Viết lại thành bảng ô nhập như demo | Dễ căn hàng, nhưng mất hoàn tác, chọn chữ qua nhiều đoạn, tách và nối dòng | |
| Lý do thay đổi | **Tính lại bằng một hàm riêng, đối chiếu với kết quả thật** | Có trường hợp chỉ ghi được câu chung | **Claude chọn** |
| | Bắt mọi bước chuẩn hoá ghi lại nguồn gốc | Đầy đủ hơn, nhưng phải sửa phần lõi đang quyết định audio có "lệch" hay không | |

## 1. Khung app

**Menu**

- Rộng 15% cửa sổ, tối thiểu 200px. Ở cửa sổ 1100px là 200px, tức 18%.
- Nút « ẩn menu, nút ☰ hiện lại. Khi menu ẩn, ☰ nằm ở đầu trang của **mọi** màn hình.
- Cửa sổ dưới 1000px: menu tự ẩn. Bấm ☰ thì menu phủ lên trang và có lớp mờ phía sau. Chọn một mục, bấm ra ngoài hoặc Esc thì đóng lại.
- Lựa chọn ẩn/hiện bằng tay được nhớ cho lần mở app sau, lưu trong `localStorage`. Tự ẩn do cửa sổ hẹp không ghi đè lựa chọn này. *(quyết định của Claude)*
- Khi menu ẩn, hàng chờ cũng ẩn theo. Nút ☰ có một chấm khi hàng chờ đang chạy hoặc bị dừng do lỗi. *(quyết định của Claude, chưa có trong demo)*

**Trang**

- Bỏ giới hạn 1100px. Thư viện, Discover, Job, Tài nguyên, Cài đặt và trang truyện đều trải hết phần còn lại.
- Đoạn chữ giải thích dài và ô nhập một dòng vẫn tối đa khoảng 720px để dễ đọc. Màn hình cài đặt ban đầu giữ nguyên. *(quyết định của Claude)*

## 2. Trang truyện và ngăn đọc

| Cửa sổ | Menu | Trang truyện khi mở chương | Ngăn đọc |
|---|---|---|---|
| 2560 | 384 | 1306 | 870 |
| 1920 | 288 | 979 | 653 |
| 1366 | 205 | 697 | 464 |
| 1100 | 200 | 900, bị che một phần | 460, phủ lên |
| 960 | ẩn | 960, bị che một phần | 460, phủ lên |

- Ngăn đọc rộng 40% phần còn lại sau menu, từ 460 đến 900px. Chữ bên trong tối đa 720px, căn giữa.
- Phần còn lại dưới 1000px thì ngăn phủ lên trang thay vì ép nó. Trang phía sau vẫn bấm được, không có lớp mờ.
- Ngăn chi tiết truyện ở Discover dùng chung quy tắc này. Dải báo cập nhật không bị ngăn che nút.
- Danh sách chương tách **Trạng thái** và **Dài** thành hai cột có tiêu đề. Các nút thử lại, tạo lại nằm trong cột Trạng thái.
- Chương đã có chữ nhưng chưa có audio hiện nhãn xám "Chưa có audio".
- Đầu trang gộp hai dòng thành một: `Đang tải mục lục 1/104 … · 4 chương lỗi [Thử lại]`. Phần nào không có thì bỏ.
- Đóng ngăn thì dòng vừa xem được tô nhẹ, đến khi mở chương khác hoặc rời trang. Khung cam quanh tên chương chỉ hiện khi dùng bàn phím.
- Giữ nguyên ô chọn chương, "Đến chương #", phân trang, nút trên từng dòng, menu ⋯, kéo đổi thứ tự và phím J/K.

## 3. Màn hình so sánh

**Vị trí.** Không còn là hộp thoại. Màn hình thay chỗ trang truyện và ngăn đọc, menu vẫn ở bên trái. Menu tự ẩn khi cửa sổ dưới 1200px. Đóng lại thì về đúng chương, trang danh sách, bộ lọc và lựa chọn trước đó.

```
← Chương 1: Buổi học đầu tiên                              Huỷ  [Lưu]
↑ Chỗ trước  ↓ Chỗ sau  [Chỉ hiện chỗ khác]  6 tự chuẩn hoá · 2 sửa tay    Bỏ hết sửa tay
 Văn bản gốc                      │ Bản gửi TTS
 5 ...                            │ Không đọc đoạn này
                                  │ Bỏ dòng chỉ có dấu chấm
10 … thanh kiếm số 3, loại A+.    ┃ … thanh kiếm số ba, loại A cộng.
                                  ┃ Sửa tay  [Về bản tự động]
```

**Giữ nguyên:** sửa được cả hai cột; sửa văn bản gốc thì phần đó được chuẩn hoá lại; hoàn tác; cách gộp với bản sửa tay; từ chối lưu khi chương đã đổi ở nơi khác.

**Màu và chú thích**

- Cột trái chỉ tô xám các từ đã đổi. Cột phải: nền xanh tím là app tự chuẩn hoá, nền vàng kèm vạch bên trái là sửa tay.
- Dưới mỗi chỗ khác có một dòng chú thích. Không chỉ dùng màu để phân biệt.
- Đoạn không được gửi đi hiện "Không đọc đoạn này". Nếu do người dùng xoá thì chú thích là "Sửa tay", có nút lấy lại.
- "Về bản tự động" bỏ đúng một chỗ sửa tay và hoàn tác được bằng Ctrl+Z.

**Lý do thay đổi**

| Lý do | Khi nào |
|---|---|
| Cắt dòng rác | Quy tắc cắt, có sẵn hoặc tự thêm |
| Khôi phục từ bị che | Quy tắc chữ che bằng `*` |
| Thay từ theo quy tắc | Quy tắc "thay" của nguồn, truyện hoặc provider |
| Bỏ dòng chỉ có dấu chấm | Dòng `...` |
| Nối dòng bị ngắt giữa câu | Dòng sau bắt đầu bằng chữ thường |
| Nối câu sau dấu hai chấm | Đoạn kết thúc bằng `:` |
| Thêm dấu chấm cuối câu | Đoạn thiếu dấu kết câu |

Một chỗ có nhiều lý do thì ghi hết, cách nhau bằng dấu `·`. Không xác định chắc thì ghi "App tự chuẩn hoá", không đoán.

**Xung đột**

- Hiện trong khung ngay dưới đoạn liên quan, có bản còn lại và hai nút "Giữ bản sửa tay", "Dùng bản mới". Có hai chiều như hiện nay: đang giữ bản sửa tay, hoặc đang dùng bản mới vì nội dung khác hẳn.
- Thanh công cụ ghi thêm "N chỗ cần chọn". Bấm vào thì nhảy tới chỗ đầu tiên.
- Vẫn lưu được khi chưa chọn, và khi đó chốt theo bản đang hiện, như hiện nay.

**Chỉ hiện chỗ khác.** Gập các đoạn giống nhau thành "N dòng giống nhau", chừa một dòng trên và dưới mỗi chỗ khác, bấm vào thì mở ra. Mặc định tắt, không nhớ giữa các lần mở. *(quyết định của Claude)*

**Đóng và lưu**

- ←, Huỷ, Esc và chuyển sang mục khác trong menu đều hỏi lại nếu có thay đổi chưa lưu.
- Lưu xong thì đóng màn hình và báo như hiện nay. Cạnh nút Lưu vẫn có câu "Lưu sẽ làm audio hiện có thành lệch" khi cần.
- Lỗi khi mở chương hiện trong màn hình, vẫn có nút quay lại.

## Ghi chú cho người xây dựng

| File | Việc |
|---|---|
| `styles.css`, `App.tsx`, `Sidebar.tsx` | Biến CSS cho bề rộng menu và ngăn đọc, trạng thái ẩn/hiện, nút ☰ dùng chung |
| `StoryScreen.tsx`, `ChapterDrawer.tsx`, `kit.tsx`, `view.ts` | Cột danh sách, dòng trạng thái, dòng vừa xem, mở màn hình so sánh |
| `SpeechEditor.tsx`, `speech-merge.ts` | Chuyển từ hộp thoại sang trang, màu, chú thích, xung đột tại chỗ, gập đoạn |
| `core/text/speech.ts` | Trả về từng chỗ sửa tay kèm vị trí để hoàn tác riêng (đã có `editsOf` nội bộ) |
| `core/text/explain.ts` (mới) | Tính lý do. Thuần, không dùng `node:*` |

- **Tự cập nhật.** `UpdateBanner` tự khởi động lại app khi tải xong nếu không thấy `[role="dialog"]`. Màn hình so sánh hết là hộp thoại nên phải được tính vào điều kiện này, nếu không sẽ **mất chữ chưa lưu**.
- **Rời trang.** `useLeaveGuard` chỉ có một chỗ giữ. Khi ngăn đọc đóng và màn hình so sánh mở, chỗ đó phải thuộc về màn hình so sánh.
- **Trang truyện phía sau** phải còn giữ trạng thái, nhưng không nhận phím J/K, Tab hay file .txt thả vào khi đang so sánh.
- **Hộp thoại nằm trong ngăn đọc.** `.modal` và ngăn đọc dùng `position: fixed`. Không đặt `transform`, `contain` hay `container-type` lên phần tử bọc chúng nếu chưa kiểm tra.
- **Thẳng hàng** từng là rủi ro lớn nhất, đã làm thử với `@codemirror/merge` 6.13: hơn 120 dòng, đo ở mọi vị trí cuộn, không dòng nào lệch, kể cả khi gập đoạn và sau khi sửa. Điều kiện: chú thích chiếm chỗ phải nằm **trong** khối khác nhau; đoạn bị bỏ hẳn thì chú thích nằm đè lên vùng bù và không chiếm chiều cao.
- **Chú thích không phải nội dung.** Chúng không được lọt vào văn bản lưu, bản copy hay số chỗ khác nhau. CSS vẫn nằm trong shadow root và CSP giữ nguyên.
- **Lý do phải kiểm chứng được.** Quy tắc làm sạch chạy theo từng dòng nên tách riêng được; các bước nối và bỏ dòng thì dò lại từ kết quả thật. Chỉ nêu lý do khi kết quả trùng với bản tự động; nếu không thì dùng câu chung.
- `autoSpeech` không đổi kết quả, nên không tăng `CHUNKER_VERSION` và audio cũ không bị "lệch".

## Kiểm tra

- **Unit:** từng lý do, nhiều lý do cùng lúc và câu chung; hoàn tác một chỗ sửa tay khi có sửa, thêm, xoá dòng; nhãn "Chưa có audio".
- **E2e bố cục:** các cỡ 2560, 1920, 1366, 1100 và 960, có và không mở chương. Trang không cuộn ngang, khoảng trống không quay lại, menu ẩn/hiện đúng và được nhớ sau khi mở lại app.
- **E2e so sánh:** giữ phép đo thẳng hàng trong `flows/speech.mjs`, chạy thêm khi có chú thích, có xung đột và khi gập đoạn. Thêm hoàn tác một chỗ và rời trang khi chưa lưu.
- **Tự cập nhật:** tải xong trong lúc đang so sánh thì app không tự khởi động lại.
- Sửa các e2e đang tìm hộp thoại "So sánh và sửa bản đọc" (`speech.mjs`, `clean.mjs`) và `app.mjs`, vốn thu cửa sổ về 960px nên menu sẽ ẩn.
- Cập nhật `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` và `docs/ROADMAP.md`.

## Thứ tự làm

1. Phần lõi: lý do thay đổi và hoàn tác từng chỗ.
2. Khung app và menu.
3. Trang truyện và ngăn đọc.
4. Chuyển màn hình so sánh thành trang.
5. Màu, chú thích, xung đột tại chỗ và gập đoạn.
