# Điều khiển việc tải truyện: dừng gọn, tiếp tục, tự kiểm mỗi ngày

> 2026-12-31. Chờ người dùng duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.
> Nối tiếp [Discover](2026-12-13-giai-doan-6a-discover-design.md) và [Đồng bộ nguồn](2026-12-14-giai-doan-6b-dong-bo-nguon-design.md); chỗ nào khác thì theo tài liệu này.

## Vì sao

Các trang truyện giới hạn lượt gọi theo IP nên việc tải hay đứt giữa chừng. Khi đó n2a vẫn chờ rồi gọi tiếp hết chương này sang chương khác, và người dùng gần như không can thiệp được.

Số liệu từ thư viện thật của người dùng (truyenhh.com, ba đợt 28–30/12, đều HTTP 429): tải được 20 chương thì phải chờ khoảng 1 phút, thêm 8 chương chờ 2 phút, thêm 5 chương chờ 4 phút, thêm 2–3 chương chờ hơn 8 phút. `PoliteClient` hiện cắt `Retry-After` còn 120 giây, nên gọi lại khi án chặn chưa hết. Một chương mất khoảng 8 phút mới thành lỗi, và 5 chương lỗi liên tiếp mới dừng.

## Phạm vi

**Mục tiêu**

- Một yêu cầu hỏng được thử lại 2 lần. Vẫn hỏng thì dừng, chờ người dùng.
- Dừng và tiếp tục được toàn bộ quá trình tải của một truyện (mục lục và chương), không mất phần đã có.
- Kiểm tra mục lục bằng tay; có chương mới thì thêm và tải.
- Chọn chương rồi tải nội dung các chương đó.
- Lần mở app đầu tiên trong ngày tự kiểm mục lục của mọi truyện.
- Nói rõ vì sao dừng và nên thử lại lúc nào.

**Giữ nguyên:** tải xen kẽ (một trang mục lục, rồi các chương của trang đó); mỗi trang web một lượt một lúc, cách nhau ít nhất 1 giây; `robots.txt`; user-agent.

**Không làm:** proxy, đổi IP (đợt sau); chọn thứ tự ưu tiên mục lục hay chương; tự chạy lại sau khi dừng vì lỗi; dừng riêng mục lục hoặc riêng chương.

**Hỏng nếu:** gọi tiếp vào trang sau khi đã dừng mà người dùng chưa bấm; mất chương hay nội dung đã tải khi dừng rồi tiếp tục; đánh dấu chương lỗi oan vì trang bị giới hạn; tự kiểm đánh dấu nhầm "không còn ở nguồn"; mục lục dài không bao giờ tải xong vì lần nào cũng đọc lại từ đầu.

## Hướng đã chọn

| Quyết định | Các hướng | Chọn |
|---|---|---|
| Tự kiểm đọc mục lục thế nào | **A.** Chỉ đọc phần cuối: 2–3 lượt mỗi truyện, không thấy chương cũ đổi tên hay bị gỡ. **B.** Đọc toàn bộ: thấy mọi thay đổi, nhưng truyện dài mất vài phút (Huyền Giám Tiên Tộc: 3 phút 40 giây) và dễ bị chặn ngay đầu ngày | **A**, người dùng chọn. Nút kiểm tra bằng tay vẫn đọc toàn bộ |
| Khi trang bị lỗi | **A.** Thử lại 2 lần rồi dừng, chờ người dùng. **B.** Tự nghỉ rồi tự chạy lại | **A**, người dùng chọn |
| Chạy mục lục và chương | **A.** Một luồng, chọn lại việc kế tiếp sau mỗi trang mục lục hoặc mỗi chương. **B.** Hai luồng song song: không nhanh hơn vì mỗi trang web chỉ nhận một lượt một lúc, khó dừng gọn | **A** *(quyết định của Claude)* |

## Thứ tự công việc *(quyết định của Claude)*

Một luồng tải cho cả thư viện. Sau mỗi trang mục lục hoặc mỗi chương, luồng nhường cho việc người dùng vừa bấm, kể cả của truyện khác:

1. Chương đã chọn tải.
2. Kiểm tra mục lục bằng tay.
3. Tải mục lục và chương xen kẽ, truyện lưu trước đi trước.
4. Tự kiểm mỗi ngày.
5. Đồng bộ nội dung.

Nếu không, bấm tải 5 chương của truyện này phải chờ hàng nghìn chương của truyện kia. Việc bị nhường làm tiếp đúng chỗ dở. Nguồn đang dừng không chặn việc của nguồn khác.

## Xử lý lỗi

Áp dụng cho mọi yêu cầu tới nguồn, gồm cả `robots.txt`. Số lần thử lại tính riêng cho từng yêu cầu.

| Lỗi | Thử lại | Hết cách thì |
|---|---|---|
| Mất mạng, quá giờ, 5xx | Sau 5 giây, rồi 15 giây | Dừng nguồn |
| 429 | 2 lần, mỗi lần chờ đúng `Retry-After`; không có thì 30 rồi 60 giây *(quyết định của Claude)*. Trang bắt chờ hơn 120 giây thì không thử lại | Dừng nguồn, ghi giờ nên thử lại (theo `Retry-After`; không có thì không ghi giờ) |
| 401/403, đòi đăng nhập, `robots.txt` cấm | Không | Dừng nguồn |
| Trang đổi cấu trúc | Không | Ghi lỗi cho truyện và dừng nguồn |
| 404 ở trang truyện hoặc mục lục | Không | Ghi lỗi cho truyện, các truyện khác chạy tiếp |
| Chương 404, rỗng hoặc quá ngắn | Không | Chương thành `loi-tai`, tải tiếp chương sau |

- Với truyenhh.com, số liệu ở trên cho thấy trang có gửi thời gian chờ 60, 120 rồi 240 giây. Theo bảng này, một lượt bấm tải được khoảng 33 yêu cầu rồi dừng ở mốc 240 giây.
- **Dừng nguồn** được lưu trong thư viện: nguồn, lý do, giờ nên thử lại (nếu có). Khi còn dòng này, việc nền không gọi tới nguồn đó, kể cả sau khi mở lại app.
- **Dừng vì mạng, 429, 401/403:** chương đang dở vẫn `chua-tai`. Không còn đếm 5 chương lỗi liên tiếp, ở cả tải, kiểm tra và đồng bộ nội dung.
- **Trang chương đổi cấu trúc:** chương đó thành `loi-tai` rồi mới dừng, để lần tiếp tục không kẹt lại ở nó. Nguồn truyenhh.com hiện báo "đổi cấu trúc" khi chương rỗng; đổi thành trả văn bản rỗng để rơi vào dòng cuối của bảng.
- **Đang chờ thử lại** thì không giữ chỗ của nguồn: tìm kiếm hay xem truyện không phải xếp hàng sau nó.
- **Tìm kiếm, đề xuất, xem chi tiết, ảnh bìa** *(quyết định của Claude)*: theo cùng bảng, nhưng khi trang bắt chờ hơn 10 giây thì báo ngay kèm giờ nên thử lại, không để màn hình treo. Các việc này không tạo và không xoá dấu dừng nguồn.
- Log vận hành ghi mã HTTP, thời gian chờ trang yêu cầu và lý do dừng (hiện chỉ ghi `loi-tai`).

**Ba loại dừng, độc lập với nhau:**

| Loại | Do đâu | Chặn gì | Bỏ khi |
|---|---|---|---|
| Người dùng dừng | Nút Dừng | Việc tự động của truyện đó | Bấm Tiếp tục ở truyện đó |
| Lỗi của truyện (`fetch_error`) | Trang đổi cấu trúc; 404 ở mục lục; mục lục không đáng tin (6b); lỗi không mong đợi (lỗi code, lỗi ghi đĩa) | Mọi việc của truyện đó | Bấm Tiếp tục, Kiểm tra chương mới hoặc Tải nội dung ở truyện đó |
| Dấu dừng nguồn | Các dòng "Dừng nguồn" | Mọi việc nền của nguồn đó | Người dùng bấm một nút tải ở truyện bất kỳ của nguồn, hoặc sang ngày mới (xem Tự kiểm) |

Lỗi không bao giờ bật trạng thái "người dùng dừng".

## Lưu truyện

Khung chi tiết luôn đọc trang truyện trước khi người dùng bấm Lưu, nên khi lưu n2a dùng lại tên, giới thiệu và ảnh bìa vừa xem, không gọi lại trang *(quyết định của Claude)*. Thông tin này do tiến trình chính giữ trong bộ nhớ theo địa chỉ truyện, đến khi tắt app; giao diện chỉ gửi địa chỉ như hiện nay. Không còn thông tin đó thì đọc lại theo bảng lỗi. Ảnh bìa hỏng thì vẫn dùng ảnh tự vẽ như hiện nay.

Lỗi khi lưu hiện trong khung chi tiết, kèm nút **Thử lại**. Nguồn đang dừng thì vẫn lưu được; truyện chờ, và màn hình truyện cho bấm Tiếp tục.

## Dừng và tiếp tục

- **Dừng** (theo từng truyện): cắt ngay yêu cầu đang chạy của truyện, bỏ yêu cầu kiểm tra, đồng bộ nội dung và tải chương đã chọn đang chờ (như nút Dừng hiện nay của kiểm tra và đồng bộ). n2a nhớ trạng thái này sau khi tắt app. Các truyện khác chạy tiếp.
- **Tiếp tục:** bỏ trạng thái dừng và lỗi của riêng truyện đó, xoá dấu dừng của nguồn, rồi chạy. Vì vậy các truyện khác cùng nguồn (không bị người dùng dừng) cũng chạy lại. Bấm trước giờ nên thử lại vẫn được. Không tự tải lại chương `loi-tai`; nút **Thử lại** các chương lỗi vẫn như cũ.
- **Các nút khác** (Kiểm tra chương mới, Tải nội dung, Thử lại chương lỗi) cũng xoá dấu dừng của nguồn.
- **Truyện đang dừng** chỉ chạy việc người dùng yêu cầu sau khi dừng: kiểm tra bằng tay và chương đã chọn. Chương mới tìm thấy được thêm vào danh sách nhưng chưa tải.
- **Mục lục nhớ trang đang dở.** Tiếp tục thì tải nốt chương `chua-tai` của các trang đã đọc, rồi đọc từ trang kế tiếp. Được đọc lại trang 1 để biết số trang. Kiểm tra trang hợp lệ của từng nguồn vẫn giữ.
- **Mục lục dài ra trong lúc dừng** không sao: cả ba nguồn xếp chương cũ trước, chương mới ở cuối, và n2a bỏ qua địa chỉ đã có. Số trang lấy lại từ trang 1. Nếu trang đang nhớ vượt quá số trang mới, hoặc trang đọc được không có chương nào mới mà cũng không phải trang cuối, thì đọc lại từ trang 1. Thay đổi hiếm hơn (trang chèn hay gỡ chương ở giữa) để lần kiểm tra bằng tay xử lý.

## Tải chương đã chọn

- Thanh chọn chương thêm nút **Tải nội dung**, cạnh Tạo audio. Khung chi tiết của chương chưa có nội dung có nút **Tải chương này**.
- Nhận chương `chua-tai`, `loi-tai` và `bi-khoa`. Chương đã có nội dung hoặc không lấy từ nguồn thì bỏ qua và báo số lượng; muốn lấy lại nội dung thì dùng Đồng bộ nội dung.
- Các chương này đi trước mọi việc khác và được mở thật kể cả sau chuỗi 5 chương khoá. Dùng lại cột `force_open` làm dấu "người dùng đã chọn".
- Truyện đang dừng chỉ tải chương có dấu này; không đọc tiếp mục lục.
- Dừng vì lỗi thì giữ dấu, để tiếp tục là tải nốt. Người dùng bấm Dừng thì xoá dấu; các chương đó ở lại `chua-tai` như chương thường.
- Tải nội dung không tạo job audio (BR-12).

## Kiểm tra mục lục

**Bằng tay** (nút Kiểm tra chương mới có sẵn): đọc toàn bộ, luật áp dụng như 6b. Các trang đã đọc được giữ trong bộ nhớ theo từng truyện khi bị dừng vì lỗi hoặc nhường việc khác, nên Tiếp tục là đọc nối, kể cả khi truyện khác được kiểm xen vào. Tắt app, bấm Dừng, hoặc để quá 24 giờ thì đọc lại từ đầu; khi đó chỉ mất công đọc, danh sách chương đang có không đổi.

**Tự kiểm mỗi ngày**

- Chạy khi mở app, hoặc khi cửa sổ được mở lại, nếu ngày theo giờ máy khác ngày đã lưu trong thư viện. Lưu ngày ngay khi xếp hàng. Thay cho mốc 12 giờ và lượt quét 10 phút.
- Xếp hàng mọi truyện có nguồn đang bật, mục lục đã xong, "Tự kiểm" bật, không bị người dùng dừng và chưa được kiểm xong trong ngày (theo `checked_at` của truyện). "Tự kiểm" vẫn là lựa chọn của từng truyện, mặc định bật. Truyện đang có yêu cầu kiểm tay thì giữ kiểu kiểm tay.
- Sang ngày mới, dấu dừng nguồn vì mạng hoặc 429 được bỏ, trừ khi có giờ nên thử lại mà chưa tới *(quyết định của Claude)*; nếu không thì một lần lỗi hôm trước làm tự kiểm không bao giờ chạy nữa. Khi đó truyện dở của nguồn cũng tải tiếp. Dừng vì bị từ chối hay trang đổi cấu trúc thì vẫn chờ người dùng.
- Có chương mới thì thêm và tải ngay như 6b, gồm cả "Tự tạo audio chương mới".
- Nguồn dừng giữa chừng: yêu cầu kiểm của các truyện còn lại được giữ. Màn hình thư viện hiện lý do, số truyện chưa kiểm và nút **Tiếp tục kiểm tra** (xoá dấu dừng của nguồn đó).

**Đọc phần cuối**

1. Đọc trang 1 để biết số trang. Chỉ có một trang thì đó là toàn bộ mục lục, áp dụng như kiểm bằng tay.
2. Đọc trang cuối, rồi lùi từng trang đến khi gặp một trang có chương n2a đã biết và còn ở nguồn. Lùi quá 5 trang mà chưa gặp thì chuyển sang đọc toàn bộ *(quyết định của Claude)*.
3. Thêm các chương chưa có trong những trang đã đọc, đúng thứ tự nguồn, bỏ qua chương đã xoá (bia mộ).
4. Luật "mục lục đáng tin" của 6b (khớp ít nhất một nửa) không dùng cho phần cuối; thay vào đó phải gặp chương đã biết ở bước 2 và không có địa chỉ trùng. Kiểm tra trang hợp lệ của từng nguồn vẫn giữ.
5. Không bao giờ đánh dấu "không còn ở nguồn", đổi thứ tự hay đổi tên chương cũ.
6. Chỉ thử mở **một** chương khoá đầu tiên thay vì 5. Mở được thì đi tiếp theo luật tường khoá của 6b *(quyết định của Claude, để giữ mức 2–3 lượt mỗi truyện)*.

## Màn hình

Màn hình truyện:

```
⚠ truyenhh.com giới hạn lượt tải · nên thử lại sau 10:52
Mục lục 3/12 trang · Nội dung 37/150 chương            [Tiếp tục]

[Kiểm tra chương mới]  [Đồng bộ nội dung ▾]   ☑ Tự kiểm mỗi ngày
Đã chọn 5 chương:      [Tạo audio] [Tải nội dung] [Bỏ chọn]
```

| Tình trạng | Dòng trạng thái | Nút |
|---|---|---|
| Đang tải, kiểm hoặc đồng bộ | Đang tải mục lục 3/12, chương 38/50… | Dừng |
| Đang chờ thử lại | truyenhh.com giới hạn lượt tải · thử lại lần 1/2 lúc 10:41 | Dừng |
| Đang xếp hàng sau truyện khác | Đang chờ tới lượt | Dừng |
| Người dùng đã dừng, còn việc dở | Đã dừng · Mục lục 3/12 trang · Nội dung 37/150 chương | Tiếp tục |
| Dừng vì lỗi | Lý do, giờ nên thử lại nếu có | Tiếp tục |
| Xong hết | Dòng kiểm tra gần nhất như hiện nay | |

Câu báo phân biệt: giới hạn lượt tải, mất kết nối, bị từ chối, trang đổi giao diện. Màn hình thư viện đánh dấu truyện đang dừng.

## Dữ liệu

Schema 17, một bước di chuyển từ 16:

- Trạng thái dừng của truyện; trang mục lục kế tiếp; tổng số trang (để hiện 3/12 sau khi mở lại app).
- Loại kiểm đang chờ, giữ qua lần tắt app: toàn bộ hay phần cuối. `check_wanted = 1` đang có được hiểu là toàn bộ.
- Bảng dấu dừng theo nguồn; ngày tự kiểm gần nhất.
- Chương `loi-tai` do mạng hoặc 429 trước đây (câu lỗi có "tạm thời không phản hồi", câu chung của `SourceTransient`) được trả về `chua-tai`. Truyện đang có `fetch_error` giữ nguyên, nên không tự chạy sau khi nâng cấp.
- Truyện cũ đang tải mục lục dở chưa có số trang thì đọc lại từ trang 1.

## Kiểm thử

- Client: từng dòng của bảng lỗi, số lần gọi thật, chờ đúng `Retry-After`, quá 120 giây thì không gọi lại, lượt tương tác không kẹt sau lượt nền đang chờ.
- Tải: 429 ở mục lục, ở chương, khi kiểm và khi đồng bộ đều dừng nguồn, không có chương `loi-tai` oan, không có yêu cầu nào tới nguồn sau đó; tiếp tục đi đúng từ trang dở; mở lại app không tự chạy.
- Thứ tự công việc: chương đã chọn của truyện B chen vào giữa lúc tải truyện A, rồi A làm tiếp đúng chỗ.
- Dừng/tiếp tục, chương đã chọn khi truyện đang dừng, truyện khác cùng nguồn.
- Phần cuối: không có gì mới, chương mới trong trang cuối, tràn nhiều trang, quá 5 trang, một trang, bia mộ, không đánh dấu gone.
- Tự kiểm: hai lần mở cùng ngày chỉ chạy một lần, qua nửa đêm, nguồn dừng hôm trước.
- E2e với máy chủ giả trả 429: dừng, hiện giờ, Tiếp tục, Tải nội dung, Tiếp tục kiểm tra.
- Không test nào gọi trang thật.

## Tài liệu cần sửa kèm

`docs/nghiep-vu.md` (BR-10, BR-11, BR-15, BR-19), `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`, `AGENTS.md`.

## Để người làm tự quyết

Tên cột và hàm, cách `Source.toc` nhận trang bắt đầu và đọc trang cuối, cách chia module, câu chữ chi tiết và vị trí chính xác của nút theo phong cách sẵn có.

## Rủi ro

- Ngưỡng của truyenhh.com chỉ suy ra từ ba đợt tải. Truyện dài vẫn sẽ bị dừng nhiều lần và phải bấm Tiếp tục, cho đến khi có proxy.
- Tự kiểm không thấy chương cũ bị gỡ hay đổi tên; phải bấm kiểm tra bằng tay.
