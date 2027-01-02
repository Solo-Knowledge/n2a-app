# Tài liệu nghiệp vụ — n2a

> Cập nhật: 2026-11-30 (bản TypeScript, giai đoạn 1a)
> Xem thêm: [Tài liệu thiết kế hệ thống](thiet-ke-he-thong.md) · [Roadmap](ROADMAP.md)
>
> **[2026-12-13]** Quy tắc chuyển thể (mục 2–7) vẫn giữ. Từ giai đoạn 5, kết quả của một chương là `.mp3` + `.srt` (không còn `.mp4` và nền video của truyện); thư viện tạo bằng bản trước giai đoạn 5 không mở được nữa (mục 6). CLI (các lệnh và mã thoát) đã bị bỏ ở giai đoạn 4: mọi thứ chạy trong app.

## 1. Bài toán

Người đọc có các chương truyện dạng chữ (`.txt`) và muốn **nghe** chúng như sách nói. Kết quả mong muốn là một file audio `.mp3` liền mạch kèm phụ đề `.srt`, có chỗ ngừng tự nhiên giữa các đoạn và các chương.

## 2. Cam kết với người dùng

1. **Không thiếu nội dung.** File mp3 hoặc có đủ toàn bộ truyện, hoặc không được tạo ra. Công cụ không bao giờ trả về một file bị mất đoạn.
2. **Không mất công đã làm.** Nếu bị lỗi mạng hoặc người dùng tự dừng giữa chừng, làm lại chương thì phần đã đọc xong được giữ lại.
3. **Đọc tự nhiên.** Văn bản được dọn sạch trước khi đọc, ngừng ngắn giữa các đoạn và ngừng dài sau tiêu đề chương hoặc dấu ngắt cảnh.

## 3. Dịch vụ đọc

Mặc định, n2a dùng giọng đọc miễn phí của Microsoft Edge:

| Giọng | Mã giọng |
|---|---|
| Nữ (mặc định) | `vi-VN-HoaiMyNeural` |
| Nam | `vi-VN-NamMinhNeural` |

Dịch vụ này không chính thức, nên có thể chập chờn hoặc bị giới hạn bất cứ lúc nào. Phần lớn các quy tắc an toàn trong tài liệu này có là vì lý do đó.

**Dịch vụ đọc khác (provider custom).** Trong app (Cài đặt › Provider đọc (TTS)) người dùng tự khai báo bao nhiêu provider cũng được, mỗi cái là một gateway tương thích OpenAI (ví dụ `http://localhost:20128/v1`): tên, base URL, API key (để trống được), model, danh sách giọng (để trống = giọng mặc định của model) và tham số thêm dạng JSON gộp vào yêu cầu. Edge luôn có, không cần key và không xoá được. Cấu hình lưu trong file cấu hình của người dùng (không nằm trong thư mục thư viện) và app dùng chung với tiến trình nền. Có thêm nhóm **Provider tạo ảnh** (cùng cách khai báo, có nút Tạo ảnh thử) và nhóm **Provider văn bản** (gateway chat `/chat/completions`, có nút Hỏi thử), dùng cho ảnh bìa, tóm tắt truyện và AI đề xuất quy tắc (xem dưới). Azure, Google và OpenAI làm sẵn đã bị bỏ.

**Ảnh bìa và tóm tắt bằng AI (provider custom).** Nút "Tạo bằng AI" dùng một provider tạo ảnh, nút "Tóm tắt từ các chương" dùng một provider văn bản. Provider được dùng là cái người dùng đánh dấu "Dùng cho ảnh bìa" / "Dùng cho văn bản" trong Cài đặt; nhóm chỉ có một provider thì tự dùng cái đó; có từ hai cái mà chưa đánh dấu thì nút báo lỗi và nhắc vào Cài đặt chọn. Xoá provider đang được đánh dấu thì bỏ luôn lựa chọn. Mỗi ảnh là một yêu cầu riêng (`n` = 1), gửi lần lượt, nên huỷ giữa chừng không bị tính tiền các ảnh chưa gửi; tạo ảnh **không bao giờ tự thử lại**, ảnh hỏng sau ảnh đầu thì giữ các ảnh đã có. Ảnh WebP được đổi sang PNG trước khi kiểm tra; thumbnail vẫn chỉ là JPG/PNG/GIF. Tóm tắt chỉ tự thử lại khi chắc chưa tốn tiền (429, hoặc chưa kết nối được), và chỉ gửi một tin nhắn người dùng, không có system prompt.

**Sửa provider custom.** Đổi model hoặc tham số chỉ áp dụng cho chương làm sau: kết quả đã đọc (cache) không được dùng lại với cấu hình mới, nhưng audio đã có **không** bị đánh dấu lệch (lệch chỉ theo cặp provider + giọng và tốc độ). Muốn làm lại cả truyện bằng cấu hình mới thì tạo provider mới rồi đổi giọng truyện. Bỏ một giọng đang được dùng khỏi danh sách vẫn lưu được, sau một cảnh báo.

**Giọng là một cặp: provider + giọng.** Có một giọng mặc định cho cả thư viện, và mỗi truyện có thể chọn giọng riêng thuộc bất kỳ provider nào đã cấu hình, hoặc theo mặc định. Đổi provider, đổi giọng hay đổi tốc độ đều làm audio đã có của truyện bị coi là **lệch** (lý do "giọng/tốc độ"); sửa nội dung chương thì lệch vì "nội dung". Ảnh bìa không làm chương nào lệch.

- **Đổi giọng mặc định.** App hỏi trước: liệt kê các truyện đang theo mặc định, kèm số chương sẽ phải làm lại. Truyện được tích đi theo giọng mới; truyện bỏ tích được **ghim** vào giọng cũ (cả provider lẫn giọng) và không còn theo mặc định.
- **Xoá một provider.** Không xoá được khi giọng mặc định đang thuộc provider đó (hãy chọn giọng mặc định khác trước). Truyện đang ghim giọng của provider bị xoá được chuyển về giọng mặc định (tốc độ riêng giữ nguyên) và audio của chúng bị coi là lệch; app báo số chương trước khi xoá.
- **Provider không còn.** Chương của truyện dùng provider đã bị xoá báo lỗi "Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện."; hàng chờ không dừng và các truyện dùng provider khác vẫn chạy.
- **Dịch vụ không trả lời.** Hai lượt gửi liên tiếp thất bại hẳn (sau khi thử lại) với cùng một provider thì hàng chờ tạm dừng và nói rõ provider nào; đổi sang provider khác giữa hai chương thì tính lại từ đầu.

## 4. Chức năng

| Chức năng | Cách làm trong app |
|---|---|
| Chuyển một chương thành audio | Thêm chương vào truyện rồi cho vào hàng chờ (job); chương mới có thể tự vào hàng chờ nếu bật job tự động |
| Tạo audio theo khoảng chương | Ở màn hình truyện nhập "Từ chương … đến …" (theo thứ tự đang hiện, bắt đầu từ 1): job gồm các chương trong khoảng chưa có audio đúng; chương đã có audio đúng được bỏ qua và nút ghi rõ số chương bỏ qua |
| Chọn nhiều chương liền nhau | Tích một chương, giữ Shift rồi tích chương khác: chọn (hoặc bỏ chọn) cả dải ở giữa |
| Chọn giọng | Giọng mặc định trong Cài đặt, hoặc giọng riêng của từng truyện (cặp provider + giọng; provider custom do người dùng khai báo) |
| Đổi tốc độ đọc | Hệ số tốc độ mặc định hoặc riêng của truyện (1,2 = nhanh hơn 20%) |
| Số lượt gửi cùng lúc | Mặc định 2; nhiều hơn dễ bị dịch vụ chặn hơn |
| Giữ lại audio của từng lượt | Giữ cache giọng đọc (mặc định 48 giờ, chỉnh trong Cài đặt) |
| Xem danh sách giọng đọc | Cài đặt và hộp sửa truyện liệt kê giọng của mọi provider |

## 5. Quy trình chuyển một chương thành audio

### Bước 1. Kiểm tra yêu cầu
- Tốc độ đọc phải lớn hơn 0, số lượt gửi cùng lúc phải từ 1 trở lên.
- Dịch vụ đọc được chọn phải tồn tại.
- Phải tìm được `ffmpeg`/`ffprobe`, công cụ dùng để ghép âm thanh. n2a có kèm sẵn; có thể chỉ định bằng biến `N2A_FFMPEG`/`N2A_FFPROBE`.
- File ra là `.mp3` trong thư mục `out/` của truyện, tên `<số thứ tự 5 chữ số> - <tiêu đề>` (ví dụ `00001 - Chương 1 Mở đầu.mp3`). File `.srt` có cùng tên gốc, đặt cạnh; đổi thứ tự chương thì cả hai đổi tên.

➜ Sai ở bước này thì n2a báo lỗi ngay và chưa gửi gì đi.

### Bước 2. Đọc file truyện
Văn bản chương phải đọc được và là tiếng Việt UTF-8. Nếu không, n2a báo "Không tìm thấy file" hoặc "File không phải UTF-8".

### Bước 3. Dọn văn bản
- Chuẩn hoá dấu tiếng Việt, để cùng một chữ luôn được mã hoá giống nhau.
- Xoá ký tự ẩn và rác, gộp các khoảng trắng thừa.

Sau đó áp **quy tắc làm sạch** theo thứ tự: cắt câu watermark đã biết (và các câu người dùng thêm), sửa chữ bị che (ví dụ "th* d*c" thành "thở dốc"), rồi thay từ. Bước "dọn ký tự" ở trên luôn chạy; cắt watermark và sửa chữ che có công tắc (xem dưới).

**Cấu hình chung và kế thừa.** Quy tắc có bốn cấp: Chung (cả thư viện) → Nguồn → Giọng đọc → Truyện, cấp sau thắng. Quy tắc dùng chung (ba cấp đầu) đặt ở Cài đặt > Chuẩn hoá văn bản; quy tắc riêng đặt ở tab "Quy tắc" của hộp "Làm sạch".
- Quy tắc cắt cộng dồn từ mọi cấp.
- Chữ che dò bảng của truyện, rồi của nguồn, rồi của Chung cùng bảng có sẵn; bảng nào cho đúng một kết quả thì dừng ở đó.
- Thay từ: cùng một cụm ở nhiều cấp thì cấp cụ thể nhất thắng; mọi quy tắc còn lại chạy trong một lượt, hai cụm chồng nhau thì cấp cụ thể hơn thắng, cùng cấp thì cụm dài hơn thắng; chữ vừa thay không bị thay lần nữa.
- Truyện có thể **ghi đè** một quy tắc thay từ kế thừa (tạo quy tắc riêng cùng cụm) hoặc **tắt** một cụm kế thừa: tắt theo (loại, cụm), nên không cấp dùng chung nào còn tác dụng với cụm đó ở truyện này, kể cả khi quy tắc gốc bị xoá rồi thêm lại.
- Năm công tắc, mặc định đều bật, đặt ở Chung (Bật/Tắt) và ở truyện (Theo chung/Bật/Tắt): **Cắt watermark** và **Sửa chữ bị che** (khi tắt, bảng có sẵn và mọi quy tắc cắt/chữ che kế thừa không chạy; quy tắc cắt/chữ che riêng của truyện vẫn chạy), cùng ba công tắc cách đọc ở bước 4.
- Trước khi đổi cấu hình dùng chung, app hỏi lại và ghi số truyện áp dụng (trừ truyện đã ghi đè hoặc đã tắt).

Quét nền ghi những chỗ còn nghi (chữ che chưa đoán chắc, chữ có thể hỏng, câu giống watermark) để người dùng duyệt trong hộp "Làm sạch". Chỉ bản gửi đi đọc bị đổi, file văn bản gốc không bao giờ bị sửa. Chương nào quy tắc làm đổi chữ thì audio cũ thành "lệch" (đọc từ bản khác); chương quy tắc không đổi chữ nào giữ nguyên audio. Đổi công tắc chỉ làm "lệch" chương có bản đọc cuối (đã gộp sửa tay) thật sự đổi; bật lại như cũ thì audio cũ khớp trở lại. Spec: [làm sạch văn bản](superpowers/specs/2026-12-29-lam-sach-van-ban-design.md), [cấu hình chung](superpowers/specs/2026-12-29-cau-hinh-chung-normalize-design.md).

**AI đề xuất quy tắc cho truyện.** Tab "AI đề xuất" của hộp "Làm sạch" giúp dựng quy tắc riêng của một truyện; người dùng luôn là người duyệt, không có quy tắc nào được thêm khi chưa chọn.
- App quét mọi chương đã có văn bản trên máy (không tốn tiền) và gom các cụm đáng ngờ mà một quy tắc mới của truyện còn đổi được: chỗ đang ở tab "Cần xem", từ không ghép được thành âm tiết tiếng Việt (các từ viết hoa liền nhau gộp thành một cụm, ví dụ "Arthur Pendragon"), viết tắt ("HP", "NPC"), ký hiệu cạnh chữ hoặc số ("50%", "km/h"), và dòng từ 3 từ trở lên lặp ở ít nhất 5 chương. Chỗ đã bị cắt hoặc đã có quy tắc thay từ xử lý thì không tính. Tên nước ngoài viết giống âm tiết tiếng Việt ("Lan", "Kim") không được gom.
- Trước khi gọi, app hỏi "Gửi N cụm kèm câu trích tới <provider> trong K lượt gọi?". **Dữ liệu gửi đi:** tên truyện, từng cụm kèm tối đa 3 câu trích quanh nó, và các cách đọc đã đề xuất hoặc đang dùng; không bao giờ gửi cả chương. Provider là provider văn bản đánh dấu "Dùng cho văn bản" trong Cài đặt. Một lần chạy xét tối đa 300 cụm, 60 cụm một lượt gọi; còn dư thì bấm "Tìm đề xuất" lần nữa.
- AI trả lời theo số thứ tự của cụm, mỗi cụm một ý: giữ nguyên, cách đọc (thay từ), sửa chữ (chữ che nếu cụm có `*`, còn lại thay từ) hoặc cắt (chỉ cho dòng lặp và cụm giống watermark). App bỏ câu trả lời sai số, trùng, thiếu chữ thay, không đổi được chỗ nào hoặc trùng quy tắc đã có. Mục AI không chắc, và mục "sửa chữ" cho cụm viết hoa đầu từ (có thể là tên riêng), không được chọn sẵn.
- Kết quả lưu ngay sau mỗi lượt gọi: huỷ, đóng hộp thoại hay lỗi giữa chừng chỉ mất lượt đang chạy, và lần sau không gửi lại cụm đã xét. Không tự gọi lại lượt hỏng (đã tính tiền), trừ lỗi chắc chắn chưa tính tiền.
- Người dùng sửa chữ thay, chọn rồi bấm "Thêm N quy tắc": các mục thành quy tắc riêng của truyện trong một lần ghi; một mục sai thì không thêm mục nào. "Bỏ qua mục đã chọn": không đề xuất lại cho truyện này. "Xét lại từ đầu" (có hỏi): gửi lại các cụm đã giữ nguyên hoặc đã bỏ qua ở lần tìm sau, dùng khi đổi model.
- **Phụ đề đổi theo:** quy tắc "Arthur" → "A-thơ" cũng làm `.srt` ghi "A-thơ", như mọi quy tắc thay từ. Thêm quy tắc xong, chương có audio cũ khác bản đọc mới hiện "lệch" như khi thêm quy tắc bằng tay. Spec: [AI đề xuất quy tắc](superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md).

### Bước 4. Nhận diện cấu trúc truyện
Văn bản được chia thành các đoạn. Mỗi đoạn được xếp vào một trong ba loại:

| Loại | Nhận biết | Cách đọc |
|---|---|---|
| **Tiêu đề** | Dòng đầu tiên, hoặc dòng bắt đầu bằng "Chương N" | Đọc, rồi ngừng dài (1,5 giây; xem ghi chú dưới bảng) |
| **Ngắt cảnh** | Dòng chỉ có ký hiệu như `***`, `____` hoặc `————` | Không đọc, chỉ ngừng dài (1,5 giây; xem ghi chú dưới bảng) |
| **Đoạn văn** | Các đoạn còn lại | Đọc, rồi ngừng ngắn (0,6 giây; xem ghi chú dưới bảng) |

Các khoảng ngừng 0,6 và 1,5 giây chỉ đúng khi provider ở chế độ **giữ nguyên**. Ở chế độ rút ngắn (mặc định của Edge) app còn rút các khoảng im dài trong audio xuống mức hết câu, hết đoạn, ngắt cảnh của provider (Edge: 0,45, 0,65, 1,2 giây); xem bước 10.

Truyện chép từ web hay bị xuống dòng giữa câu. Nếu một dòng chưa kết thúc câu và dòng sau bắt đầu bằng chữ thường, công cụ nối hai dòng lại để đọc không bị ngắt giữa chừng. Công tắc **Nối dòng bị ngắt giữa câu** tắt bước này: mỗi dòng của file là một đoạn.

Trước khi gửi đọc, các đoạn được chuẩn hoá thêm (file truyện không bị sửa):
- Dòng chỉ có dấu chấm (`...`, `…`, `“...”`) được bỏ, không tính là ngắt cảnh; chỗ đó chỉ nghỉ như xuống dòng thường.
- Đoạn văn kết thúc bằng `:` được nối với đoạn văn ngay sau (`Hắn nói:` + `“Đi thôi.”`), không bị thêm dấu chấm. Edge nghỉ khoảng 0,3 giây sau `:`, còn sau `:.` là khoảng 1,1 giây.
- Hai bước trên có công tắc **Bỏ dòng chỉ có "..."** (tắt: dòng đó thành ngắt cảnh, nghỉ dài) và **Nối dòng sau dấu ":"** (tắt: `Hắn nói:` thành đoạn riêng và bị thêm dấu chấm).
- Luôn chạy, không có công tắc: thêm dấu chấm cho đoạn thiếu dấu kết câu (bỏ đi thì hai đoạn gộp chung một lượt gửi bị đọc dính vào nhau).

**Sửa bản đọc bằng tay.** Nút "So sánh và sửa bản đọc" trong ngăn chương hiện văn bản gốc và bản gửi TTS cạnh nhau, sửa được cả hai:
- Ở bản gửi TTS, mỗi dòng là một đoạn, đọc đúng như đang thấy: không bị nối dòng hay bỏ `...` nữa.
- Sửa văn bản gốc (hoặc nguồn có bản mới) thì phần đó được chuẩn hoá lại, chỗ sửa tay ở đoạn khác giữ nguyên.
- Cùng một đoạn đổi ở cả hai bên thì giữ bản sửa tay và hỏi khi mở màn hình; nếu đoạn mới khác hẳn (dưới nửa số từ chung) thì dùng bản mới, để không bao giờ đọc nội dung cũ của một chương đã được thay.
- Sửa bản đọc làm audio đã có bị "lệch" vì "nội dung". Bỏ hết sửa tay thì audio cũ lại khớp.
- Mỗi dòng mà app đã đổi so với văn bản gốc có một chú thích lý do (cắt dòng rác, khôi phục từ bị che, thay từ theo quy tắc, bỏ dòng chỉ có dấu chấm, nối dòng, nối câu sau dấu hai chấm, thêm dấu chấm cuối câu); đoạn không được đọc có chú thích "Không đọc đoạn này". Dòng sửa tay chỉ có chú thích "Sửa tay" kèm nút "Về bản tự động" (đoạn xoá tay thì nút "Lấy lại"); cả hai nút nằm trong lịch sử hoàn tác của cột phải. Chú thích chỉ để xem, không bao giờ nằm trong văn bản được lưu.
- Đoạn đổi ở cả hai bên hiện thành khung "chọn" ngay dưới đoạn đó, với hai nút "Giữ bản sửa tay" và "Dùng bản mới"; thanh trạng thái ghi `N tự chuẩn hoá · M sửa tay · K chỗ cần chọn`. "Chỉ hiện chỗ khác" gập các dòng giống nhau ở cả hai cột.

### Bước 5. Chia thành các lượt gửi đi đọc
Dịch vụ đọc chỉ nhận tối đa khoảng 1000 ký tự mỗi lần, nên văn bản được chia thành các **lượt gửi**:
- Các đoạn ngắn được gộp chung vào một lượt cho đỡ tốn lượt gửi.
- Đoạn quá dài được cắt ở cuối câu. Nếu câu vẫn quá dài thì cắt ở dấu phẩy hoặc chấm phẩy, để giọng đọc không ngắt ở giữa cụm từ.
- Đoạn nào thiếu dấu chấm cuối thì được thêm vào, để giọng đọc xuống giọng kết câu.

➜ Nếu không còn chữ nào để đọc, công cụ báo "File không có nội dung để đọc."

### Bước 6. Kiểm tra phần đã đọc từ lần trước
- Mỗi chương có một ngăn lưu riêng trong thư mục `.work/` của thư viện.
- Lượt gửi nào đã đọc xong ở lần chạy trước, cùng nội dung và cùng giọng, cùng tốc độ, thì được **dùng lại ngay** mà không gửi lại.
- Nếu đổi giọng hoặc tốc độ, các lượt đó tự động được đọc lại.

### Bước 7. Gửi đi đọc
- Mỗi lần gửi song song 2 lượt (mặc định). Tăng số lượt cùng lúc thì nhanh hơn nhưng dễ bị dịch vụ chặn hơn. Số lượt cùng lúc và giới hạn lượt/giây, phút, giờ đặt riêng cho từng provider trong Cài đặt (BR-23).
- App hiện tiến độ của chương đang làm (đoạn 12/40).
- **Khi dịch vụ lỗi:**
  - Lỗi tạm thời (rớt mạng, quá tải): công cụ chờ 1 giây, 2 giây rồi 4 giây và thử lại, tổng cộng tối đa **4 lần**. Mỗi lần thử lại cũng là một lượt và phải theo giới hạn của provider (BR-23).
  - Lỗi cố định (ví dụ giọng đọc không tồn tại): công cụ dừng ngay, không thử lại.

### Bước 8. Kiểm tra chất lượng từng lượt
Dịch vụ đôi khi trả về audio **bị cụt**: không báo lỗi gì nhưng chỉ đọc được một phần. Công cụ kiểm tra như sau:
- Ước tính thời lượng hợp lý dựa trên số chữ và tốc độ đọc (khoảng 11,5 chữ mỗi giây ở tốc độ bình thường).
- Nếu audio nhận về **ngắn hơn 40%** mức ước tính thì coi như lỗi và đọc lại lượt đó.
- Chỉ những lượt đạt yêu cầu mới được lưu vào ngăn chứa. Vì vậy phần lưu lại để chạy tiếp không bao giờ chứa audio hỏng.

### Bước 9. Quyết định có xuất file hay không
- Nếu **dù chỉ một lượt** vẫn lỗi sau 4 lần thử, công cụ **dừng và không tạo mp3/srt**. Thông báo có dạng: *"Đoạn 17/40 thất bại: …"*; làm lại chương thì tiếp tục từ đoạn đã xong.
- Các lượt đã xong vẫn được giữ lại cho lần chạy sau.

### Bước 10. Ghép thành sách nói
- Nối audio của các lượt theo đúng thứ tự, chèn khoảng lặng đã định ở bước 4 (0,6 giây hoặc 1,5 giây).
- **Rút khoảng nghỉ:** nếu provider đang ở chế độ rút ngắn, ngay trước khi ghép, mỗi lượt đọc được tìm các chỗ im (ô 10 ms dưới -45 dBFS, liên tục từ 120 ms) và rút ngắn chỗ nào dài hơn mức đã đặt; chỉ rút, không kéo dài, không cắt chỗ có tiếng, lượt im hoàn toàn giữ nguyên. Mốc phụ đề dời theo phần đã rút. Cache giọng không đổi nên đổi mức nghỉ không phải đọc lại và không làm chương "lệch". Spec: [khoảng nghỉ](superpowers/specs/2026-12-29-khoang-nghi-design.md).
- Audio ghép được giữ dưới dạng PCM 24 kHz mono. Vị trí bắt đầu của từng đoạn đọc được tính chính xác từ số byte PCM đã ghi (1 ms = 48 byte), không đo bằng ffprobe.
- **Phụ đề:** mỗi chunk đọc được chia thành câu. Nếu provider trả mốc thời gian theo câu và chữ-số của chúng khớp với văn bản của chunk thì dùng mốc đó (mỗi câu của provider "ăn" đúng số chữ-số của nó trong văn bản chunk). Ngược lại (không có mốc, hoặc edge đổi số thành chữ...) thì **tự chia**: tách văn bản chunk bằng regex ranh giới câu của chunker, chia thời lượng audio thật của chunk theo số code point từng câu. Văn bản hiển thị luôn là văn bản chunk, không phải văn bản provider trả về.
- Mỗi câu thành một hoặc nhiều cue; một cue không chứa hai câu, tối đa 2 dòng × 42 code point (câu dài hơn 84 được tách tại `, ; :` rồi tại khoảng trắng). Cue kết thúc lúc câu đọc xong, hiện ít nhất 1 giây nhưng không chồng cue sau và không quá hết audio. Tiêu đề chương là một cue riêng; dấu `***` không có phụ đề.
- Mp3 được mã hoá trong một lượt ffmpeg từ PCM: MP3 mono 24 kHz, 64 kbit/s. Độ dài bằng đúng độ dài PCM.
- Ghi file kết quả theo thứ tự: ghi `<tên>.part.srt` → ffmpeg ghi `<tên>.part.mp3` → xoá `.srt` cũ → đổi tên `.part.mp3` → đổi tên `.part.srt`. Không bao giờ có mp3 mới đi cùng srt cũ; ngắt rất hẹp giữa hai lần đổi tên có thể chỉ còn mp3 (làm lại chương sẽ làm lại cả hai từ cache).

### Bước 11. Hoàn tất
- Ngăn lưu tạm được giữ theo thời hạn giữ cache giọng (0 giờ = xoá ngay).
- Chương chuyển sang trạng thái "Có audio"; `.mp3` + `.srt` nằm trong `out/` của truyện (nút "Mở thư mục audio").

## 6. Các tình huống ngoại lệ

| Tình huống | Hệ thống xử lý |
|---|---|
| Văn bản sai, không phải UTF-8, rỗng, thiếu ffmpeg, tham số sai | Báo lỗi ngay, chưa gửi gì đi |
| Rớt mạng, dịch vụ quá tải | Tự thử lại tối đa 4 lần cho mỗi lượt |
| Audio trả về bị cụt | Phát hiện qua thời lượng và đọc lại |
| Vẫn lỗi sau khi đã thử lại | Không xuất file, báo rõ lượt nào lỗi |
| Lỗi khi ghi file hoặc ghép audio | Báo lỗi, giữ phần đã đọc xong |
| Người dùng tạm dừng hoặc thoát app | Dừng, giữ phần đã xong |
| Làm lại chương sau khi bị lỗi | Chỉ đọc những lượt còn thiếu |
| Mở thư viện tạo bằng bản trước giai đoạn 5 | Báo "thư viện cũ", không ghi gì vào `library.db`, cho chọn hoặc tạo thư mục thư viện khác |

## 7. Quy tắc nghiệp vụ

| Mã | Quy tắc |
|---|---|
| BR-01 | Chỉ nhận file văn bản UTF-8 |
| BR-02 | Không bao giờ xuất file mp3/srt thiếu nội dung |
| BR-03 | Mỗi lượt gửi được thử tối đa 4 lần với lỗi tạm thời; lỗi cố định thì không thử lại |
| BR-04 | Audio ngắn hơn 40% mức ước tính thì coi là hỏng (chỉ áp dụng với lượt có từ 20 chữ trở lên) |
| BR-05 | Ngừng 0,6 giây sau đoạn văn; ngừng 1,5 giây sau tiêu đề và ngắt cảnh (chế độ giữ nguyên; ở chế độ rút ngắn, các khoảng im dài bị rút xuống mức của provider) |
| BR-06 | Kết quả đã đọc chỉ được dùng lại khi trùng cả nội dung, dịch vụ, giọng và tốc độ (với provider custom: cả base URL, model và tham số thêm) |
| BR-07 | Mỗi lượt gửi tối đa 1000 ký tự với Edge; provider custom theo cấu hình (mặc định 4000, cho phép 200–10000) |

### Tải chương từ nguồn (giai đoạn 6a)

| Mã | Quy tắc |
|---|---|
| BR-08 | Chỉ tải chương miễn phí. Chương bị khoá không bao giờ được mở khoá hay đoán nội dung |
| BR-09 | Kiểm nội dung trước khi nhận: chương không có chữ nào, hoặc dưới 300 ký tự (không tính khoảng trắng), thành "Lỗi tải" kèm lý do, không ghi file; thử lại được từng chương hoặc cả truyện |
| BR-10 | Mục lục và chương được tải xen kẽ: xong một trang mục lục thì tải các chương của trang đó rồi mới sang trang sau. Gặp 5 chương khoá liên tiếp thì phần còn lại của truyện được coi là khoá, không mở thêm trang chương nào; mục lục vẫn tải tiếp và chương mới từ mục lục cũng được coi là khoá. Mục lục nhớ trang đang dở (và tổng số trang): làm tiếp (sau khi tắt app, sau Dừng hay sau lỗi) thì tải nốt chương `chua-tai` của các trang đã đọc, đọc lại trang 1 để biết số trang rồi đọc từ trang kế tiếp; trang đang nhớ vượt quá số trang mới, hoặc trang đọc lại không có chương nào mới mà không phải trang cuối, thì đọc lại từ trang 1. Chuỗi khoá vẫn được đếm tiếp |
| BR-11 | Giới hạn tải ([spec](superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md)): mỗi trang web một lượt một lúc (xong lượt này mới gọi lượt kế), user-agent `n2a/<phiên bản>`, theo `robots.txt`. Mỗi nguồn có **giới hạn tải** tính cho từng IP: lượt/giây (rải đều, 1–100), lượt/phút (60 giây bất kỳ, 1–6.000), lượt/giờ (60 phút bất kỳ, 1–360.000); ô trống là không giới hạn. Mặc định 5 lượt/giây, phút và giờ để trống; mặc định là một hằng số của app, `config.json` chỉ lưu số người dùng tự đặt. **Chỉ người dùng sửa giới hạn** (Cài đặt, hoặc nút trên thông báo dừng); n2a không bao giờ tự đổi. Đổi giới hạn có hiệu lực từ lượt gọi kế tiếp, kể cả khi đang chờ. Chạm giới hạn không phải lỗi: chờ (hoặc sang IP khác nếu chế độ proxy cho phép, BR-22) và hiện "Đã đạt giới hạn tải, tiếp tục lúc …"; chờ bao lâu cũng không dừng nguồn, và trong lúc một nguồn chờ thì các nguồn khác vẫn tải. Mỗi lượt gọi (kể cả `robots.txt` và bước chuyển hướng) được ghi vào lịch sử của IP đó (`source-history.json`, giữ 24 giờ). Bảng lỗi: thử lại là thử **ngay** theo nhịp của giới hạn giây, không chờ `Retry-After`, không lùi; 3 lần gọi lỗi liền trên một IP ở một trang (kể cả thuộc các yêu cầu khác nhau) thì IP đó **lỗi**, một lần thành công thì đếm lại. 429: thử lại 2 lần, IP lỗi ở trang đó đến hết `Retry-After`, tối đa 24 giờ (không có hoặc đã qua thì 10 phút); giờ hết lỗi còn cách hơn 24 giờ là do đồng hồ máy bị chỉnh lùi, coi như đã qua. Không nối được, quá giờ: thử lại 2 lần, IP lỗi ở mọi trang 30 phút. Sai chứng chỉ: không thử lại, 30 phút. Proxy đòi tài khoản (407): không thử lại, lỗi đến khi sửa dòng đó. 401/403: không thử lại, IP lỗi ở trang đó 24 giờ. 5xx: thử lại 2 lần rồi **dừng nguồn** ngay, không tính IP lỗi. `robots.txt` cấm, đòi đăng nhập: dừng nguồn ngay. IP lỗi rồi thì đi đâu là do chế độ proxy (BR-22); nguồn không dùng proxy đi bằng IP nhà và dừng khi IP nhà lỗi, kèm đề xuất (BR-21). Không chế độ nào đứng chờ vì lỗi. **Dừng nguồn** nghĩa là không gửi thêm yêu cầu nền nào tới nguồn đó, các nguồn khác vẫn tải, và n2a báo người dùng; nguồn **không tự chạy lại** cho tới khi người dùng bấm (đổi giới hạn, đổi chế độ, gán IP hay nạp thêm proxy cũng không tự chạy lại), trừ dừng vì mạng hoặc 5xx được bỏ khi sang ngày mới (BR-19); trang đổi cấu trúc thì ghi lỗi cho truyện và dừng nguồn (nếu là trang chương thì chương đó thành `loi-tai` trước); 404 ở trang truyện hoặc mục lục thì ghi lỗi cho riêng truyện đó; chương 404, rỗng hoặc quá ngắn thì chương thành `loi-tai`, tải tiếp chương sau. Dừng vì mạng, 429 hay bị từ chối thì chương đang dở vẫn `chua-tai`, không chương nào bị đánh dấu lỗi oan. Không còn đếm 5 chương lỗi liên tiếp. Tìm kiếm, đề xuất, xem truyện, ảnh bìa theo cùng bảng nhưng phải chờ hơn 10 giây (giới hạn tải hay hết IP dùng được) thì báo ngay; các việc này không tạo hay xoá dấu dừng nguồn. **Ba loại dừng, độc lập:** người dùng dừng (nút Dừng; chặn việc tự động của truyện đó; bỏ bằng Tiếp tục), lỗi của truyện (`fetch_error`: trang đổi cấu trúc, 404 ở mục lục, mục lục không đáng tin, lỗi không mong đợi; chặn mọi việc của truyện; bỏ bằng Tiếp tục, Kiểm tra chương mới hoặc Tải nội dung), dấu dừng nguồn (chặn mọi việc nền của nguồn đó, kể cả sau khi mở lại app; bỏ khi người dùng bấm một nút tải ở truyện bất kỳ của nguồn, hoặc sang ngày mới theo BR-19). Lỗi không bao giờ bật "người dùng dừng". Dừng (theo truyện) cắt ngay yêu cầu đang chạy của truyện và bỏ các yêu cầu kiểm tra, đồng bộ, tải chương đã chọn đang chờ; truyện đang dừng chỉ chạy việc người dùng yêu cầu sau khi dừng (kiểm tra, đồng bộ, chương đã chọn), chương mới tìm thấy được thêm nhưng chưa tải. Bấm Tiếp tục trước giờ nên thử lại vẫn gửi yêu cầu ngay. Tiếp tục bỏ trạng thái dừng và lỗi của truyện, xoá dấu dừng của nguồn (các truyện khác cùng nguồn cũng chạy lại), không tự tải lại chương `loi-tai` |
| BR-12 | Tải chương không tạo job audio. Job audio theo khoảng bỏ qua chương chưa có nội dung và báo "Bỏ qua N chương chưa có nội dung" |
| BR-20 | Tải nội dung: chọn chương trong danh sách (hoặc "Tải chương này" trong khung chi tiết) rồi bấm **Tải nội dung**. Chỉ nhận chương `chua-tai`, `loi-tai` và `bi-khoa`; chương đã có nội dung hoặc không lấy từ nguồn bị bỏ qua và được báo số lượng (muốn lấy lại nội dung thì dùng Đồng bộ nội dung). Chương đã chọn đi trước mọi việc tải khác, kể cả của truyện khác, và được mở thật kể cả sau chuỗi 5 chương khoá. Truyện đang dừng chỉ tải các chương này, không đọc tiếp mục lục. Dừng vì lỗi thì giữ lựa chọn để Tiếp tục tải nốt; bấm Dừng thì bỏ lựa chọn. Không tạo job audio (BR-12) |
| BR-21 | Đề xuất giới hạn khi IP bị chặn: tính ngay ở lần 429 đầu tiên của yêu cầu bị chặn (kể cả khi thử lại sau đó thành công). `m`, `h` là số lượt thành công của IP đó ở trang đó trong 60 giây và 60 phút trước lần 429 ấy (lần thử lại không tính), `v` là tốc độ thật trong 10 giây cuối. Xét lần lượt, dừng ở dòng đầu tiên đúng: 403 thì giữ nguyên (trang từ chối IP, giảm tốc có thể không giúp); từ 3 IP bị chặn trong 10 phút mà mỗi IP mới gọi dưới 4 lượt thì trang có thể giới hạn cả nguồn: ô phút = 80% tổng lượt của mọi IP trong phút cuối ÷ số IP dùng được; `h` dưới 4 thì giữ nguyên; trong 24 giờ có IP khác gọi từ 1,5 × `h` lượt trong một giờ mà không bị chặn thì giữ nguyên (IP có thể đang có người dùng chung); đã có giới hạn phút, `m` còn dưới 80% giới hạn đó và ít nhất 80% của `m` nằm trong 10 giây cuối thì ô giây = 80% của `v`; `m` ≥ 80% `h` hoặc ô phút trống thì ô phút = 80% của `m`; còn lại ô giờ = 80% của `h`. Làm tròn xuống, ít nhất 1, luôn thấp hơn giới hạn đang đặt (không thấp hơn được nữa thì đề xuất giữ nguyên và nạp thêm proxy), mỗi lần chỉ một ô. Giới hạn và đề xuất luôn viết theo **mỗi IP**. Đề xuất nằm ở một chỗ (bản ghi bị chặn gần nhất của nguồn), nên thông báo và Cài đặt luôn ghi cùng một số; **Áp dụng** chỉ lưu đúng số người dùng đã thấy. Đề xuất mất khi được áp dụng, khi bấm Bỏ qua, khi giới hạn đang đặt đã bằng hoặc thấp hơn, hoặc khi có đề xuất mới. Thông báo dừng: một cho mỗi nguồn, hiện ở Thư viện, màn hình truyện và Cài đặt, còn sau khi mở lại app; nút **Áp dụng và tiếp tục**, **Tự chỉnh…**, **Giữ nguyên, tiếp tục**, và **Chọn proxy khác** ở chế độ Cố định; cửa sổ đang ẩn thì thêm thông báo hệ thống. IP không kết nối được thì thông báo không có đề xuất |
| BR-22 | Proxy cho nguồn: mặc định tắt ở mọi nguồn. Với nguồn bật **Dùng proxy**, ba công tắc chung ở Cài đặt > Proxy chọn việc nào đi qua proxy: **Discover** (tìm kiếm, đề xuất, trang truyện, ảnh bìa kể cả ở tên miền khác; mặc định tắt), **Tải mục lục** (cả khi kiểm chương mới; mặc định tắt) và **Tải chương** (cả khi đồng bộ nội dung; mặc định bật). Việc tắt thì gọi thẳng bằng IP nhà, cùng giới hạn tải của nguồn. Việc bật thì mọi lượt gọi của nó (kể cả `robots.txt`) đi qua proxy và **không bao giờ gọi thẳng** bằng IP nhà, kể cả khi danh sách trống hay mọi proxy đều lỗi (khi đó nguồn dừng và báo). Danh sách là file `proxies.txt` trong thư mục cấu hình, mỗi dòng một proxy `http` hoặc `socks5` (không ghi giao thức là `http`), tối đa 500 dòng; dòng sai hoặc SOCKS4 bị bỏ qua và liệt kê kèm số dòng; dòng trùng chỉ tính một; `{session}` được thay bằng mã ngẫu nhiên, mỗi mã là một IP. Nạp bằng ô dán, file `.txt` hoặc sửa thẳng file (app đọc lại ngay); thêm hay xoá trong app giữ nguyên các dòng khác và ghi chú. Kiểm proxy (khi danh sách đổi, lần đầu có nguồn cần proxy, khi hết 30 phút bị loại, khi bấm Kiểm tra): 20 cái một lúc, 8 giây mỗi cái, qua trang kiểm IP, không gọi trang truyện; đạt khi chứng chỉ đúng, có IP ra và IP đó khác IP nhà; hỏng thì loại 30 phút, n2a không tự xoá dòng nào (có nút Xoá proxy hỏng). Lỗi, lịch sử và giới hạn tính theo **IP ra** (nhiều proxy chung một IP ra được đếm chung) và theo từng trang. Ba chế độ, chung cho các nguồn bật proxy: **Cố định** (một dòng người dùng chọn; IP lỗi thì dừng; chưa chọn dòng thì dừng và báo "chưa chọn proxy"), **Lần lượt** (mỗi nguồn bám một IP, người dùng gán được nguồn cho từng dòng; IP lỗi thì sang dòng kế và làm lại đúng yêu cầu đó, hết danh sách thì vòng về đầu; dừng khi vòng lại gặp IP đã lỗi; chạm giới hạn thì chờ), **Mỗi lượt gọi** (mặc định; mỗi lượt lấy dòng kế, chạm giới hạn thì bỏ qua dòng đó; dòng vừa không trả lời thì xếp sau các dòng khác trong 10 phút, trừ khi nó trả lời được hoặc kiểm lại đạt; dừng khi một yêu cầu đã thử đủ 3 lần trên mọi IP mà vẫn lỗi). "Kế tiếp" bỏ qua dòng hỏng, dòng đang bị nguồn đó chặn và dòng có cùng IP ra với IP vừa bị chặn; dòng bị loại vì riêng nó (sai tài khoản, kiểm không đạt) không kéo theo các dòng cùng IP ra. IP hết giờ lỗi thì dùng lại như thường. Một IP bị chặn mà nguồn vẫn tải tiếp thì có dòng báo nhỏ ("… chặn IP …, chuyển sang …"). Nối qua proxy tối đa 5 giây, cả lượt 30 giây. Proxy chỉ mở đường hầm (`CONNECT`), n2a nói TLS thẳng với trang và **không bao giờ tắt kiểm tra chứng chỉ**. Hai proxy liền nhau không nối được thì n2a thử trang kiểm IP bằng đường thẳng; cũng không được thì là mất mạng ở máy: dừng nguồn, báo "mất kết nối mạng", không proxy nào bị đánh dấu lỗi. Mật khẩu proxy không bao giờ có trong giao diện, log, thông báo lỗi hay file xuất cài đặt (file xuất không mang giới hạn hay cài đặt proxy). Không tự thu thập proxy từ trang danh sách, không giả trình duyệt |
| BR-23 | Giới hạn tốc độ của provider TTS ([spec](superpowers/specs/2027-01-02-gioi-han-tts-design.md)): mỗi provider TTS có bốn ô trong Cài đặt. **Đoạn cùng lúc**: Edge 1–8, provider tự thêm 1–32, mặc định 2, không để trống. **Lượt/giây** 1–100, **lượt/phút** 1–6.000, **lượt/giờ** 1–360.000: mặc định trống, trống là không giới hạn. Một **lượt** là một lần gửi một đoạn tới provider; đoạn lấy từ cache không tính. Lượt/giây rải đều (đặt 5 thì hai lượt bắt đầu cách nhau ít nhất 0,2 giây); lượt/phút và lượt/giờ đếm trong 60 giây và 60 phút bất kỳ, tính từ lúc bắt đầu lượt; có nhiều ô thì theo ô phải chờ lâu nhất. **Thử lại cũng là một lượt và phải theo đủ cả ba ô** (nguồn truyện chỉ giữ nhịp ô giây khi thử lại; ở đây chặt hơn để con số đặt ra luôn đúng); khoảng chờ 1, 2, 4 giây của BR-03 giữ nguyên. Chạm giới hạn thì chờ, không phải lỗi: không tính vào 4 lần thử, không tính vào bộ đếm dừng hàng chờ, không tính vào hạn 60 giây của một lượt; tạm dừng, huỷ hay tắt app cắt được ngay lúc đang chờ. **Chỉ người dùng đổi số.** Đổi khi đang chạy: ba ô giới hạn áp dụng từ lượt kế tiếp (lượt đang chờ nhận số mới trong khoảng 1 giây); đoạn cùng lúc áp dụng khi có một đoạn vừa xong, giảm số thì các đoạn đang chạy vẫn chạy nốt. Nghe thử giọng và kiểm tra kết nối không bị chặn và không tính vào giới hạn. Giới hạn không nằm trong khoá cache và không ảnh hưởng tới lý do "audio cũ". Khi phải chờ hơn 1 giây, chương đang làm hiện "Đã đạt giới hạn của <tên provider>, tiếp tục lúc …", mất khi có lượt được gửi đi |

### Kiểm tra và đồng bộ với nguồn (giai đoạn 6b)

| Mã | Quy tắc |
|---|---|
| BR-13 | Mục lục chỉ được tin khi không trống, không có địa chỉ trùng và còn khớp ít nhất một nửa số chương đang có ở nguồn. Mục lục không đáng tin thì không ghi gì và báo lỗi cho truyện |
| BR-14 | Chương mới (địa chỉ chưa có và không nằm trong bia mộ) được thêm đúng chỗ theo thứ tự nguồn; chương không còn trong mục lục chỉ bị đánh dấu "Không còn ở nguồn", không bao giờ bị xoá; có lại thì bỏ dấu. Tiêu đề do người dùng sửa được giữ |
| BR-15 | Tường khoá: sau mỗi lần kiểm, các chương `bi-khoa` liền nhau được thử mở lại từ đầu; gặp 5 chương còn khoá liên tiếp thì dừng (tự kiểm mỗi ngày chỉ thử **một** chương khoá đầu tiên; mở được thì đi tiếp theo luật 5 chương). Chương nay miễn phí được tải và đánh dấu mới. Chương trả 404 thì thành `loi-tai`, lần mở tường đi tiếp và chương đó được tính vào chuỗi |
| BR-16 | Tự tạo audio chương mới (tuỳ chọn của từng truyện) chỉ lấy tối đa 50 chương mỗi lần kiểm; phần vượt quá không tạo và được nói trong tóm tắt. Tắt tuỳ chọn thì các chương đang chờ có chữ cũng thôi được tạo audio |
| BR-17 | Đồng bộ nội dung so hash `h` của bản nguồn với `text_hash` (bản trong thư viện) và `source_hash` (bản nguồn lần trước): `h = text_hash` thì giống hệt; `h = source_hash` thì nguồn không đổi, giữ bản đã sửa; `text_hash = source_hash` thì ghi bản mới (audio cũ thành "lệch", không tự tạo lại); còn lại thì "Khác nguồn", không ghi đè. Chọn "Dùng bản từ nguồn" hoặc "Giữ bản của tôi" để giải quyết |
| BR-18 | Chương nay bị khoá ở nguồn khi đồng bộ thì giữ bản đã có. Đồng bộ không đọc mục lục |
| BR-19 | Tự kiểm mỗi ngày: lần mở app đầu tiên trong ngày (theo giờ máy), hoặc khi cửa sổ được mở lại sang ngày mới, xếp hàng kiểm mọi truyện có nguồn đang bật, mục lục đã xong, "Tự kiểm mỗi ngày" bật, không bị dừng, không có lỗi và chưa được kiểm xong trong ngày; ngày được lưu ngay khi xếp hàng nên hai lần mở cùng ngày chỉ chạy một lần. Tự kiểm chỉ đọc phần cuối mục lục: trang 1 (để biết số trang), trang cuối, rồi lùi từng trang tới khi gặp chương đã biết còn ở nguồn (lùi quá 5 trang thì đọc toàn bộ); chỉ thêm chương mới đúng thứ tự nguồn, bỏ qua bia mộ, không bao giờ đánh dấu "Không còn ở nguồn", đổi thứ tự hay đổi tên chương cũ (Kiểm tra chương mới bằng tay vẫn đọc toàn bộ). Sang ngày mới, chỉ dấu dừng nguồn vì mạng hoặc trang hỏng (5xx) được bỏ; dừng vì IP bị chặn (429, 403), hết proxy dùng được hay trang đổi cấu trúc vẫn chờ người dùng. Nguồn dừng giữa chừng thì yêu cầu kiểm của các truyện còn lại được giữ; Thư viện hiện thông báo dừng của nguồn (BR-21) kèm "Còn N truyện chưa kiểm." Lỗi khi kiểm không ghi `checked_at`. Đóng app giữa chừng không để lại thay đổi nửa vời: mục lục chỉ được ghi trong một giao dịch; trang mục lục đã đọc của lần kiểm bằng tay được giữ trong bộ nhớ (tối đa 24 giờ, mất khi tắt app hay bấm Dừng) nên Tiếp tục đọc nối |

## 8. Hiệu năng tham khảo

Một chương khoảng 16.000 ký tự cho ra khoảng 13 phút audio, mất khoảng 8–9 phút để chạy với 2 lượt gửi cùng lúc.
