# n2a — Làm lại giao diện: trang truyện (phân trang, ngăn chương), Discover, Job, Cài đặt

Ngày: 2026-12-14
Liên quan: [Giao diện phong cách A](2026-12-01-giao-dien-phong-cach-a-design.md) · [Giai đoạn 6a](2026-12-13-giai-doan-6a-discover-design.md)
Bản xem trước (mở bằng trình duyệt, bấm thử được): [trang truyện](2026-12-14-lam-lai-giao-dien-mockup-trang-truyen.html) · [Discover, Job, Cài đặt](2026-12-14-lam-lai-giao-dien-mockup-cac-tab.html). Dữ liệu trong bản xem trước là minh hoạ.

Ký hiệu: phần không ghi chú là **quyết định của người dùng** (đã duyệt qua bản xem trước); *(quyết định của Claude)* là lựa chọn của người viết spec, người xây dựng có thể đổi nếu có lý do và ghi lại.

## 1. Mục đích

Trang truyện hiện tại rối và nặng với truyện lớn (Huyền Giám Tiên Tộc: 3.635 chương, 99% bị khoá):

- Có 4 cách tạo audio rải rác (nút "chương chưa có", ô từ…đến, "job từ chương đã chọn", "Tạo lại" trên dòng); ô khoảng chương lúc trống vẫn hiện nút "Tạo audio (0 chương)".
- Mỗi dòng mang hai nhãn giống hệt nhau ("Chưa có audio", "Cần tạo TTS mới"), cùng tay kéo và nút xoá đỏ: phần lớn bảng là nhiễu.
- Không lọc được, không nhảy tới chương được; số liệu tiến độ chia làm hai dòng.
- Toàn bộ danh sách chương đi qua IPC mỗi lần tải lại (tối đa 2 lần/giây khi đang tải hay đang chạy job), dù phần vẽ đã chỉ vẽ dòng trong khung nhìn.

Làm lại trang truyện cho gọn và nhanh, rồi đưa Discover, Job, Cài đặt về **cùng một ngôn ngữ bố cục**:

- khung đầu trang nền gradient (`--head-grad`) chứa tiêu đề, thông tin chính và thao tác chính;
- thanh tiến độ nhiều đoạn kèm chú thích số;
- bộ lọc dạng nút phân đoạn có số đếm;
- danh sách dòng "yên lặng": trạng thái mặc định không gắn nhãn, chỉ hiện chấm màu + chữ khi có điều đáng chú ý; thao tác phụ chỉ hiện khi rê chuột;
- chi tiết mở bằng **ngăn bên phải** thay vì hộp thoại giữa màn hình.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- Trang truyện theo bản xem trước v3: một nút "Tạo audio ▾", thanh tiến độ gộp, bộ lọc trạng thái, "Đến chương #", **phân trang 50 chương/trang mặc định** (đổi được 50/100/200), **chỉ danh sách cuộn** (trang không cuộn), thao tác chọn ở đầu bảng, ngăn nội dung chương.
- Phân trang làm ở phía dữ liệu: mỗi lần chỉ lấy một trang chương qua IPC.
- Job: khung đầu với job đang chạy; danh sách job có tên truyện và mô tả phạm vi; lọc job; chi tiết job có thanh tiến độ, lọc và phân trang chương.
- Discover: tìm kiếm trong khung đầu, chip nguồn, kệ ngang, nhãn "Đã lưu", ngăn chi tiết bên phải.
- Cài đặt: mục lục cố định bên trái, provider gộp một khối có bộ lọc, mỗi thiết lập một dòng.
- CLI và các test đang dùng `story()` / `chapterList` không phải đổi.

**Không làm**
- Khung đầu tự thu gọn khi cửa sổ thấp (đã đề xuất, người dùng không chọn).
- Kệ "Đang đọc dở / có chương mới" ở Discover (cần tính năng kiểm tra chương mới của 6b).
- Tìm bằng cách dán link truyện; thể loại trong ngăn chi tiết Discover; "Xem thêm" kết quả tìm kiếm Discover — chỉ làm nếu nguồn đã có sẵn dữ liệu, không thêm việc cào mới. *(quyết định của Claude)*
- Thời gian còn lại của job (ETA) — chưa có dữ liệu để ước lượng tin cậy; để sau. *(quyết định của Claude)*
- Trình phát audio đầy đủ trong ngăn chương: chỉ cần phát/dừng, thanh vị trí, thời lượng, nút mở file. *(quyết định của Claude)*
- Đổi màn Thư viện (danh sách truyện).
- Đổi pipeline TTS, hàng chờ tải, schema dữ liệu (không cần migration).

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- Trang truyện vẫn gửi toàn bộ danh sách chương qua IPC mỗi lần tải lại.
- Cả trang cuộn, hay thanh trang bị đẩy ra khỏi màn hình.
- Chương đã tick bị mất khi sang trang hay khi dữ liệu tải lại.
- "Chọn tất cả N chương khớp bộ lọc" tạo job khác với con số đã hiện cho người dùng mà không báo (ví dụ chương đổi trạng thái giữa chừng thì phải báo số thực tế, như `jobCreatedMessage` đang làm).
- Mở ngăn chương làm mất trang/bộ lọc đang xem, hay che danh sách khiến không thấy dòng đang mở.
- Thanh tiến độ / số đếm bộ lọc tính trên trang đang xem thay vì cả truyện.
- Màn hình treo khi chuyển trang với truyện hàng nghìn chương.

## 3. Phương án

### 3.1 Phân trang danh sách chương (người dùng chọn A, 2026-12-14)

| Hướng | Đánh giá |
|---|---|
| **A. Phân trang thật, có số trang** ✅ | Mỗi lần lấy một trang (50 chương) từ main, kèm số đếm toàn truyện. Dữ liệu nhỏ, tải lại rẻ; người dùng biết mình ở đâu. Phải xử lý chọn qua nhiều trang và kéo đổi thứ tự giữa trang. |
| B. Cuộn vô hạn, lấy thêm khi cuộn | Liền mạch, nhưng giữ vị trí khi xoá/chèn/tải lại phức tạp; khó biết đang ở chương nào. |
| C. Giữ vẽ theo khung nhìn, chỉ thêm bộ lọc | Rẻ nhất nhưng vẫn gửi cả 3.635 chương mỗi lần tải lại: không chữa gốc. |

### 3.2 Chi tiết: ngăn bên phải hay hộp thoại

Ngăn bên phải (người dùng duyệt qua bản xem trước). Dùng cho nội dung chương (thay `ChapterEditor`) và chi tiết truyện Discover (thay `StoryDetail` dạng `Modal`). Các hộp thoại khác (Sửa truyện, provider, xác nhận) giữ `Modal`. *(phạm vi: quyết định của Claude)*

## 4. Thiết kế

### 4.1 Dữ liệu trang truyện (main / lõi)

Thêm, không sửa hàm cũ *(tên hàm: quyết định của Claude)*:

- `Library.storyPage(slug, { filter, page, size })` → `{ ...storyInfo, thumbnailRev, counts, filterCounts, page, size, total, chapters }`
  - `filter`: `all | todo | ok | attn | locked`.
    - `todo` = đã có nội dung, chưa có audio, không lệch, không lỗi;
    - `ok` = có audio đúng (`co-audio`);
    - `attn` = cần xử lý: lệch, mất file, lỗi TTS (job item `loi`), lỗi tải;
    - `locked` = `fetch_state = 'bi-khoa'`;
    - chương chưa tải / đang tải chỉ nằm trong `all`. *(ánh xạ trạng thái: quyết định của Claude, người xây dựng chỉnh nếu gặp trạng thái chưa liệt kê, nhưng mỗi chương phải thuộc đúng một nhóm ngoài `all`)*
  - `size` ∈ {50, 100, 200}; giá trị khác bị từ chối. `page` vượt quá số trang thì trả trang cuối (để xoá chương ở trang cuối tự lùi trang).
  - `chapters`: các dòng của trang, cùng hình dạng phần tử `chapterList` của `storyView` hiện nay (kể cả `job`).
  - `counts`: số cho thanh tiến độ, **các đoạn cộng lại bằng tổng** *(quyết định của Claude, theo bản xem trước)*:
    - có audio (`co-audio`);
    - đã tải, chưa có audio đúng (không có audio, lệch, mất file, lỗi TTS, đang chờ/chạy job);
    - chưa tải / đang tải;
    - bị khoá;
    - lỗi tải.
  - `filterCounts`: số chương của từng bộ lọc.
- `Library.chapterPageOf(slug, position, size)` → số trang chứa chương ở vị trí đó trong bộ lọc `all` (cho "Đến chương #"). Có thể gộp vào `storyPage` bằng tham số `around: position`. *(quyết định của Claude)*
- `Library.chapterIds(slug, filter)` → id mọi chương **chọn được** khớp bộ lọc, cho "chọn tất cả khớp bộ lọc". Renderer thêm các id này vào `Set` lựa chọn như tick tay (không có chế độ "chọn theo bộ lọc" riêng), nên bỏ tick từng dòng, đổi bộ lọc, chọn thêm bằng tay đều hoạt động như lựa chọn thường. Job tạo bằng `createJob(slug, ids)` đã có; số thực tế khác số đã chọn (chương vừa đổi trạng thái, đã nằm trong job khác) được báo bằng `jobCreatedMessage` / `skippedText` như hiện nay. *(quyết định của Claude)*
- **Chương chọn được** = có nội dung (`canSelectForAudio`) **và** không đang chờ / đang chạy trong một job chưa xong (`job.status` là `cho` hoặc `dang-lam`). Theo bản xem trước đã duyệt (dòng "Đang tạo" không có ô tick). Quy tắc này dùng chung cho ô tick, `chapterIds`, số "N chương sẵn sàng". *(quyết định của Claude, theo bản xem trước)*
- Dòng gợi ý "chọn tất cả khớp bộ lọc" chỉ hiện khi bộ lọc còn chương chọn được ngoài trang này; vì vậy không bao giờ hiện ở "Bị khoá". Ở "Có audio" vẫn hiện: chọn chương có audio rồi Tạo audio là tạo lại có chủ đích, giống tick tay hiện nay.
- Xem trước khoảng chương (`rangeJobPreview` đang tính trên renderer) chuyển sang main: `rangePreview(slug, from, to)` → `{ ok, todo, done }`.

Trạng thái chương (`chapterStatus`) vẫn tính trong JS như hiện tại. Cách đơn giản chấp nhận được: tính trạng thái cho cả truyện trong main rồi lọc + cắt trang — chi phí nằm trong main, không qua IPC. Nếu đo thấy chậm với 3.635 chương thì tối ưu sau (ví dụ lọc `locked` bằng SQL trước). *(quyết định của Claude)*

`story()` và `storyView()` giữ nguyên cho CLI, các test và màn khác. Trang truyện trên renderer chuyển sang `storyPage`.

### 4.2 Trang truyện (renderer)

Bố cục theo [bản xem trước](2026-12-14-lam-lai-giao-dien-mockup-trang-truyen.html):

**Khung đầu**
- Ảnh bìa; nút quay lại + tên truyện.
- Dòng meta: tên nguồn, "↗ mở trang gốc" (thay cho chip URL dài), chip giọng, chip tốc độ.
- Thanh tiến độ 5 đoạn theo `counts` (có audio, đã tải chưa có audio, chưa tải/đang tải, bị khoá, lỗi tải; đoạn bằng 0 không vẽ) + chú thích số + tổng số chương. Gộp dòng `sourceHeader` và dòng "x/y có audio" hiện nay.
- Dòng "Đang tải mục lục 12/73…", "Thử lại các chương lỗi" và khung `fetch-alert` giữ nguyên ý nghĩa, đặt dưới thanh tiến độ.
- Nút: **Tạo audio ▾** (chính), Mở thư mục audio, Sửa truyện, menu **⋯** (Thêm chương .txt, Xoá truyện; "Tải lại mục lục" chỉ khi đã có lệnh tương ứng, không thì bỏ).
- Menu "Tạo audio": "Mọi chương chưa có audio (N chương sẵn sàng)" và "Theo khoảng chương" có hai ô + nút Tạo, kèm số xem trước từ `rangePreview`.

**Thanh công cụ** (không cuộn): bộ lọc Tất cả / Chưa có audio / Có audio / Cần xử lý / Bị khoá có số; ô "Đến chương #" (Enter).
- Đến chương: chuyển bộ lọc về Tất cả, sang trang chứa chương, cuộn dòng vào giữa, nháy sáng ~1,5 giây.

**Danh sách** chiếm phần còn lại của chiều cao (`main` là flex cột cao 100%, chỉ phần thân danh sách `overflow: auto`):
- Đầu bảng: ô tick "chọn cả trang", cột #, tên chương, khoảng đang hiện ("51–100 / 3.635").
- Khi có chương được tick, đầu bảng đổi thành thanh thao tác: "N chương đã chọn [· trên K trang] · Tạo audio · Bỏ chọn". Bỏ thanh nổi `selbar`.
- Khi đã tick hết chương chọn được trên trang và bộ lọc còn chương chọn được ở trang khác: dòng gợi ý "Chọn tất cả N chương khớp bộ lọc …". Bấm thì lấy `chapterIds` và thêm vào lựa chọn (4.1).
- Dòng: ô tick (chỉ chương chọn được, định nghĩa ở 4.1), số thứ tự, tên, trạng thái yên lặng, công cụ khi rê chuột.
  - Không nhãn khi chương có nội dung mà chưa có audio, không job.
  - Nhãn chấm màu: có audio (xanh), lệch / mất file (vàng, kèm "Tạo lại"), đang chờ / đang chạy job (cam, bấm mở job), lỗi TTS / lỗi tải (đỏ, kèm "Thử lại"), bị khoá (xám, dòng mờ, không ô tick), đang tải / chưa tải (xám).
  - Nhãn giọng đọc cache (`voiceCacheBadge`, "Cần tạo TTS mới") **bỏ khỏi dòng**, chuyển vào ngăn chương. *(quyết định của Claude)*
  - Công cụ khi rê chuột: tay kéo (ẩn hẳn với truyện có nguồn), sửa (mở ngăn ở thẻ Sửa), xoá.
- Bấm vào dòng (ngoài ô tick/nút) mở ngăn chương.

**Thanh trang** ở đáy khung danh sách, luôn thấy: "Hiển thị 51–100 / 3.635", ‹ 1 … 3 [4] 5 … 73 ›, chọn 50/100/200 mỗi trang (mặc định **50**).

**Hành vi**
- Đổi bộ lọc hoặc cỡ trang: về trang 1. Chuyển trang: thân danh sách cuộn về đầu.
- Lựa chọn (`Set` id) giữ qua chuyển trang, đổi bộ lọc và tải lại; chương bị xoá thì rơi khỏi lựa chọn. Shift+click chỉ chọn dải trong trang đang xem.
- Trang, bộ lọc, cỡ trang nhớ theo từng truyện trong phiên (state ở `App`, không lưu đĩa). *(quyết định của Claude)*
- Tải lại trực tiếp (`useLive`) chỉ lấy trang đang xem. Chương đang được tải (`downloadingId`) giữ như hiện nay.
- Kéo đổi thứ tự chỉ trong trang. Phím ↑/↓ ở dòng đầu/cuối trang được phép; sau khi chuyển, danh sách đi theo chương sang trang mới. Chuyển xa dùng "Chuyển đến vị trí…" trong ngăn chương (gọi `moveChapter(id, to)` đã có).
- Khoá sửa khi đang tải mục lục (`editLockedWhileToc`) áp dụng như cũ cho kéo, xoá, thêm .txt và các nút tương ứng trong ngăn.
- Thả file .txt vào trang để thêm chương: giữ.
- Bỏ phần vẽ theo khung nhìn (`visibleWindow`, `WINDOW_FROM`, `CHAPTER_ROW_HEIGHT` và test của chúng) vì một trang tối đa 200 dòng.

### 4.3 Ngăn nội dung chương

Thay `ChapterEditor`. Ngăn rộng ~460px trượt từ phải; `main` chừa lề phải tương ứng để danh sách không bị che; dòng đang mở được tô.

- **Đầu ngăn**: ‹ › chương trước/sau (theo vị trí trong truyện, bất kể bộ lọc), "Chương 7 / 3.635", menu ⋯, ✕.
  - Phím J/K chuyển chương, Esc đóng; phím không có tác dụng khi con trỏ đang ở ô nhập.
  - Chuyển sang chương ở trang khác thì danh sách đổi trang theo. Nếu chương không thuộc bộ lọc đang chọn: giữ bộ lọc, danh sách không tô dòng nào. *(quyết định của Claude)*
- **Thông tin**: tên chương; trạng thái; số chữ; nguồn và lúc tải (nếu có); tình trạng cache giọng đọc (thay nhãn trên dòng).
- Theo trạng thái:
  - có audio / lệch: trình phát (phát/dừng, vị trí, thời lượng, mở file);
  - đang chạy: tiến độ đoạn + "Xem job #N";
  - lỗi: lý do lỗi.
- **Thẻ Đọc / Sửa**.
  - Đọc: văn bản chương.
  - Sửa: tiêu đề + nội dung (như `ChapterEditor`), Huỷ / Lưu. Ghi chú "Lưu nội dung mới sẽ làm audio hiện có thành lệch" khi chương có audio. Chặn đóng / chuyển chương khi có thay đổi chưa lưu (`useCloseGuard`).
- **Chân ngăn**: một nút chính theo trạng thái: "Tạo audio chương này" / "Tạo lại audio" / "Thử lại" / "Xem job #N".
- **Menu ⋯**: Upload lại file .txt, Tải lại từ nguồn (chỉ truyện có nguồn; dùng `retryFetch`), Chuyển đến vị trí…, Xoá chương.
- **Chương bị khoá**: không có thẻ Đọc/Sửa; hiện giải thích, nút "Mở trên trang gốc" (nếu có URL chương, không thì URL truyện), gợi ý upload .txt.

Phát audio trong renderer cần đường đọc file audio được CSP cho phép. Người xây dựng chọn cách (ví dụ một protocol riêng chỉ phục vụ file trong thư mục thư viện, hoặc IPC trả `data:`/blob). Không mở rộng CSP ra `file://` toàn máy. *(quyết định của Claude)*

### 4.4 Job

Theo [bản xem trước các tab](2026-12-14-lam-lai-giao-dien-mockup-cac-tab.html), màn Job.

- **Khung đầu**:
  - tiêu đề, trạng thái hàng chờ, nút Tạm dừng / Tiếp tục hàng chờ (cùng lệnh với thanh bên);
  - dòng mô tả job đang chạy: "Job #14 · tên truyện · chương 5/20" (không ETA);
  - thanh tiến độ gộp mọi job chưa xong: xong / đang làm / chờ / lỗi.
- **Đang tải chương từ nguồn**: danh sách dòng gọn thay `DownloadsBlock` (tên truyện, pha, số đã tải / bị khoá / lỗi, thanh nhỏ). Ẩn khi trống.
- **Bộ lọc job** — lọc và đếm **trong main**, vì danh sách chỉ tải từng 50 job *(quyết định của Claude)*:
  - Đang hoạt động = `cho`, `dang-chay`, `tam-dung`; Xong = `xong`; Có lỗi = `xong-co-loi`; Tất cả = mọi job (kể cả `da-huy`, chỉ có ở đây). Các nhóm không chồng nhau;
  - `listJobs({ filter, limit, offset })` trả `{ jobs, filterCounts, active }`, trong đó `active` là tổng xong / đang làm / chờ / lỗi của mọi job chưa xong, cho thanh tiến độ ở khung đầu;
  - mặc định "Đang hoạt động"; nếu nhóm đó trống thì mặc định "Tất cả". *(quyết định của Claude)*
- **Danh sách job** (trái):
  - dòng 1: tên truyện và trạng thái;
  - dòng 2: #id, mô tả phạm vi, x/y và thời điểm;
  - thanh nhỏ khi đang chạy;
  - "Xem thêm" ở cuối, mỗi lần 50 job.
- **Dữ liệu mới cho danh sách job**: `jobSummary` thêm `stories: { slug, name }[]` (một job có thể gồm nhiều truyện) và `scope`: chuỗi mô tả do main dựng ("ch. 1–20", "7 chương đã chọn", "8 chương mới · tự động"). Nếu job nhiều truyện: "Kiếm Lai và 2 truyện khác". Cách dựng `scope` từ dữ liệu sẵn có (kind, vị trí min/max, số chương) là việc của người xây dựng. *(quyết định của Claude)* `listJobs` nhận `limit/offset`.
- **Chi tiết job** (phải):
  - tiêu đề, trạng thái, các nút hiện có (Chạy lại job, Tạo job từ chương lỗi, Đưa lên đầu, Huỷ, Xoá);
  - dòng mô tả: truyện, phạm vi, tạo tay/tự động, lúc tạo, giọng nếu có;
  - thanh tiến độ 4 màu;
  - bộ lọc Tất cả / Lỗi / Chưa xong;
  - danh sách chương dòng yên lặng: xong = chấm xanh + giờ; đang làm = thanh đoạn; lỗi = lý do + "Chạy lại".
- **Phân trang chương trong chi tiết job**: `getJob(id, { filter, page, size })` cùng thanh trang như trang truyện (mặc định 50). `getJob(id)` không tham số giữ hình dạng cũ cho CLI/test.

### 4.5 Discover

- **Khung đầu**:
  - tiêu đề, một dòng giới thiệu;
  - ô tìm lớn + nút Tìm;
  - chip nguồn: bấm để bỏ/thêm nguồn **cho lượt tìm và đề xuất trên màn này**, không đổi cài đặt bật/tắt nguồn. *(quyết định của Claude)*
  - "↻ Làm mới đề xuất".
- **Kệ đề xuất**: mỗi hàng là một kệ cuộn ngang; tiêu đề kệ là tên hàng, tên nguồn đặt bên phải. Nguồn lỗi: một dòng tiêu đề kệ với lỗi + "Thử lại".
- **Nhãn "✓ Đã lưu"** trên thẻ của truyện đã có trong thư viện. So khớp theo URL nguồn với `source_url` các truyện trong thư viện, làm trên renderer từ `overview`, hoặc main trả sẵn cờ. *(quyết định của Claude)*
- **Kết quả tìm**: khối theo nguồn như hiện nay, cùng kiểu thẻ.
- **Ngăn chi tiết truyện** thay `StoryDetail` dạng hộp thoại. Nội dung:
  - ảnh bìa, tên, tác giả, tình trạng;
  - các dòng thông tin (nguồn, số chương; thể loại chỉ khi nguồn trả sẵn);
  - khung lưu ý "chỉ tải chương miễn phí";
  - mô tả;
  - nút "Lưu vào thư viện" hoặc "Đã lưu · Mở truyện".

### 4.6 Cài đặt

Không đổi hành vi, chỉ đổi bố cục:

- **Khung đầu**: tiêu đề + đường dẫn thư viện.
- **Mục lục trái cố định**: Đọc mặc định · Provider · Nguồn truyện · Thư viện & bộ nhớ · Sao lưu & chuyển máy. Từ 2026-12-31: mục đầu là Tất cả cài đặt, bấm mục khác thì chỉ hiện mục đó ([spec](2026-12-31-cai-dat-theo-muc-design.md)).
- **Mỗi khối là một thẻ, mỗi thiết lập một dòng**: tên + giải thích bên trái, điều khiển bên phải.
  - **Đọc mặc định**: giọng (nút "Đổi giọng…" mở provider đang là mặc định); tốc độ (ô + Lưu, vẫn hỏi khi chương bị đánh dấu lệch); "Tự tạo job cho chương mới" (công tắc).
  - **Provider**: một khối, bộ lọc Đọc (TTS) / Tạo ảnh / Văn bản có số, nút "＋ Thêm" theo loại đang chọn. Dòng provider: tên, ★ đang dùng (giọng mặc định / ảnh bìa / tóm tắt) hoặc nút chọn, trạng thái chấm màu, Sửa / Giọng / Xoá khi rê chuột. Ghi chú nhóm (`aiGroupNote`) hiện dưới danh sách.
  - **Nguồn truyện**: công tắc từng nguồn, kèm số truyện trong thư viện dùng nguồn đó (đếm từ `overview` hoặc trả từ main).
  - **Thư viện & bộ nhớ**: thư mục + "Đổi…"; giữ file tạm (giờ); cache (dung lượng, số chương, nút "Dọn X").
  - **Sao lưu & chuyển máy**: Xuất… / Nhập….

### 4.7 Thành phần dùng chung (renderer)

Tách khi dùng từ hai chỗ trở lên *(tên: quyết định của Claude)*:

- `PageHead`: khung gradient.
- `SegmentBar`: thanh tiến độ nhiều đoạn + chú thích.
- `FilterTabs`: bộ lọc có số.
- `StatusDot`: chấm + chữ, các tông `ok / warn / run / err / lock / none`.
- `Pager`: thanh trang + chọn cỡ.
- `Drawer`: ngăn phải, Esc, chặn đóng khi bẩn, đẩy lề `main`.

Màu lấy từ biến CSS hiện có trong `styles.css`; không thêm màu mới ngoài nền tô dòng đã chọn và nền gợi ý cam nhạt (dùng `color-mix` trên `--accent`).

## 5. Thứ tự làm

Mỗi phần chạy được và test được riêng. *(quyết định của Claude)*

1. **Thành phần dùng chung + dữ liệu trang truyện** (4.1, 4.7).
2. **Trang truyện** (4.2) — bỏ vẽ theo khung nhìn.
3. **Ngăn nội dung chương** (4.3), kể cả phát audio.
4. **Job** (4.4) — dữ liệu `stories/scope`, phân trang chi tiết.
5. **Discover** (4.5) — ngăn chi tiết dùng lại `Drawer`.
6. **Cài đặt** (4.6).

## 6. Kiểm thử

- **Lõi**:
  - `storyPage`: lọc đúng nhóm; mỗi chương thuộc đúng một nhóm ngoài `all`; tổng các nhóm bằng tổng chương;
  - cắt trang đúng; trang vượt quá trả trang cuối; cỡ trang sai bị từ chối;
  - `counts` / `filterCounts` tính trên cả truyện;
  - tạo job theo bộ lọc lấy đúng chương chọn được lúc tạo; `rangePreview` khớp kết quả cũ của `rangeJobPreview`;
  - `getJob` phân trang; `listJobs` limit / offset; `stories` / `scope`.
- **Renderer (view.test)**: hàm thuần cho dải số trang (‹ 1 … 3 [4] 5 … 73 ›), giữ lựa chọn qua trang, ánh xạ trạng thái → `StatusDot`.
- **e2e**: sửa các luồng đang chạm trang truyện (`range-job.mjs`, `story-dialog.mjs`, `discover.mjs` …). Thêm luồng:
  - truyện > 50 chương → sang trang 2 → tick → sang trang 1 → tạo job đúng số chương;
  - "Đến chương #";
  - mở ngăn chương, J/K, sửa và lưu;
  - trang không cuộn, chỉ danh sách cuộn.
- **Thủ công**: với Huyền Giám Tiên Tộc (3.635 chương), chuyển trang và tải lại khi đang tải chương không giật.

## 7. Để lại cho người xây dựng

- Tên hàm / IPC / thành phần, cách dựng `scope`, cách phục vụ file audio cho trình phát (trong giới hạn ở 4.3).
- Biểu tượng (lucide), khoảng cách, cỡ chữ chi tiết — bám bản xem trước và `styles.css`.
- Cách nhớ trạng thái trang theo truyện trong phiên.
