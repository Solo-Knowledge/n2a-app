# Tài liệu nghiệp vụ — n2a

> Cập nhật: 2026-11-30 (bản TypeScript, giai đoạn 1a)
> Xem thêm: [Tài liệu thiết kế hệ thống](thiet-ke-he-thong.md) · [Roadmap](ROADMAP.md)
>
> **[2026-12-13]** Quy tắc chuyển thể (mục 2–7) vẫn giữ. Theo roadmap, kết quả của một chương đổi từ `.mp4` thành `.mp3` + `.srt` (giai đoạn 5) và lệnh `n2a convert` bị bỏ cùng CLI (giai đoạn 4).

## 1. Bài toán

Người đọc có các chương truyện dạng chữ (`.txt`) và muốn **nghe** chúng như sách nói. Kết quả mong muốn là một video `.mp4` liền mạch kèm phụ đề `.srt`, có chỗ ngừng tự nhiên giữa các đoạn và các chương.

## 2. Cam kết với người dùng

1. **Không thiếu nội dung.** File mp4 hoặc có đủ toàn bộ truyện, hoặc không được tạo ra. Công cụ không bao giờ trả về một file bị mất đoạn.
2. **Không mất công đã làm.** Nếu bị lỗi mạng hoặc người dùng tự dừng giữa chừng, chạy lại đúng lệnh cũ thì phần đã đọc xong được giữ lại.
3. **Đọc tự nhiên.** Văn bản được dọn sạch trước khi đọc, ngừng ngắn giữa các đoạn và ngừng dài sau tiêu đề chương hoặc dấu ngắt cảnh.

## 3. Dịch vụ đọc

Mặc định, n2a dùng giọng đọc miễn phí của Microsoft Edge:

| Giọng | Mã giọng |
|---|---|
| Nữ (mặc định) | `vi-VN-HoaiMyNeural` |
| Nam | `vi-VN-NamMinhNeural` |

Dịch vụ này không chính thức, nên có thể chập chờn hoặc bị giới hạn bất cứ lúc nào. Phần lớn các quy tắc an toàn trong tài liệu này có là vì lý do đó.

**Dịch vụ đọc khác (provider custom).** Trong app (Cài đặt › Provider đọc (TTS)) người dùng tự khai báo bao nhiêu provider cũng được, mỗi cái là một gateway tương thích OpenAI (ví dụ `http://localhost:20128/v1`): tên, base URL, API key (để trống được), model, danh sách giọng (để trống = giọng mặc định của model) và tham số thêm dạng JSON gộp vào yêu cầu. Edge luôn có, không cần key và không xoá được. Cấu hình lưu trong file cấu hình của người dùng (không nằm trong thư mục thư viện) và dòng lệnh dùng chung; dòng lệnh không có lệnh khai báo provider. Có thêm nhóm **Provider tạo ảnh** (cùng cách khai báo, có nút Tạo ảnh thử) và nhóm **Provider văn bản (tóm tắt)** (gateway chat `/chat/completions`, có nút Hỏi thử), dùng cho ảnh bìa và tóm tắt truyện (xem dưới). Azure, Google và OpenAI làm sẵn đã bị bỏ: truyện đang dùng chúng chuyển về giọng mặc định, giọng mặc định dùng chúng đổi về Edge · vi-VN-HoaiMyNeural, và lần mở thư viện đầu tiên báo một lần chuyện này.

**Ảnh bìa và tóm tắt bằng AI (provider custom).** Nút "Tạo bằng AI" dùng một provider tạo ảnh, nút "Tóm tắt từ các chương" dùng một provider văn bản. Provider được dùng là cái người dùng đánh dấu "Dùng cho ảnh bìa" / "Dùng để tóm tắt" trong Cài đặt; nhóm chỉ có một provider thì tự dùng cái đó; có từ hai cái mà chưa đánh dấu thì nút báo lỗi và nhắc vào Cài đặt chọn. Xoá provider đang được đánh dấu thì bỏ luôn lựa chọn. Mỗi ảnh là một yêu cầu riêng (`n` = 1), gửi lần lượt, nên huỷ giữa chừng không bị tính tiền các ảnh chưa gửi; tạo ảnh **không bao giờ tự thử lại**, ảnh hỏng sau ảnh đầu thì giữ các ảnh đã có. Ảnh WebP được đổi sang PNG trước khi kiểm tra; thumbnail vẫn chỉ là JPG/PNG/GIF. Tóm tắt chỉ tự thử lại khi chắc chưa tốn tiền (429, hoặc chưa kết nối được), và chỉ gửi một tin nhắn người dùng, không có system prompt.

**Sửa provider custom.** Đổi model hoặc tham số chỉ áp dụng cho chương làm sau: kết quả đã đọc (cache) không được dùng lại với cấu hình mới, nhưng video đã có **không** bị đánh dấu lệch (lệch chỉ theo cặp provider + giọng và tốc độ). Muốn làm lại cả truyện bằng cấu hình mới thì tạo provider mới rồi đổi giọng truyện. Bỏ một giọng đang được dùng khỏi danh sách vẫn lưu được, sau một cảnh báo.

**Giọng là một cặp: provider + giọng.** Có một giọng mặc định cho cả thư viện, và mỗi truyện có thể chọn giọng riêng thuộc bất kỳ provider nào đã cấu hình, hoặc theo mặc định. Đổi provider hay đổi giọng đều làm video đã có của truyện bị coi là **lệch**.

- **Đổi giọng mặc định.** App hỏi trước: liệt kê các truyện đang theo mặc định, kèm số chương sẽ phải làm lại. Truyện được tích đi theo giọng mới; truyện bỏ tích được **ghim** vào giọng cũ (cả provider lẫn giọng) và không còn theo mặc định. Trên dòng lệnh không có hộp hỏi: mọi truyện theo mặc định đi theo giọng mới, trừ những truyện nêu bằng `--keep <slug>`.
- **Xoá một provider.** Không xoá được khi giọng mặc định đang thuộc provider đó (hãy chọn giọng mặc định khác trước). Truyện đang ghim giọng của provider bị xoá được chuyển về giọng mặc định (tốc độ riêng giữ nguyên) và video của chúng bị coi là lệch; app báo số chương trước khi xoá.
- **Provider không còn.** Chương của truyện dùng provider đã bị xoá báo lỗi "Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện."; hàng chờ không dừng và các truyện dùng provider khác vẫn chạy.
- **Dịch vụ không trả lời.** Hai lượt gửi liên tiếp thất bại hẳn (sau khi thử lại) với cùng một provider thì hàng chờ tạm dừng và nói rõ provider nào; đổi sang provider khác giữa hai chương thì tính lại từ đầu.

## 4. Chức năng

| Chức năng | Lệnh |
|---|---|
| Chuyển truyện thành audio | `n2a convert truyen.txt` |
| Chọn file đầu ra | `-o out/chuong1.mp4` |
| Chọn giọng | `--voice vi-VN-NamMinhNeural` (kèm `--provider <id>` để dùng provider custom; cấu hình lấy từ app, `n2a voices` liệt kê id và giọng) |
| Đổi tốc độ đọc | `--rate 1.2` (nhanh hơn 20%) |
| Đọc nhanh hơn bằng cách gửi nhiều lượt cùng lúc | `--concurrency 3` (dễ bị dịch vụ chặn hơn) |
| Giữ lại audio của từng lượt | `--keep-work` |
| Xem danh sách giọng đọc | `n2a voices --lang vi` |

## 5. Quy trình chuyển truyện thành audio (`n2a convert`)

### Bước 1. Kiểm tra yêu cầu
- Tốc độ đọc phải lớn hơn 0, số luồng phải từ 1 trở lên.
- Dịch vụ đọc được chọn phải tồn tại.
- Phải tìm được `ffmpeg`/`ffprobe`, công cụ dùng để ghép âm thanh. n2a có kèm sẵn; có thể chỉ định bằng biến `N2A_FFMPEG`/`N2A_FFPROBE`.
- Nếu không ghi `-o` thì file ra có cùng tên với file vào, đổi đuôi thành `.mp4`. File `.srt` có cùng tên gốc, đặt cạnh.
- `-o` phải có đuôi `.mp4` (không phân biệt hoa thường).
- Nếu có `--image`, ảnh phải là JPG, PNG hoặc GIF đọc được (kiểm tra theo nội dung file, không theo đuôi). Ảnh sai là lỗi đầu vào, được báo ở bước này, trước khi đọc truyện.

➜ Sai ở bước này thì công cụ báo lỗi ngay và chưa gửi gì đi.

### Bước 2. Đọc file truyện
File phải tồn tại và phải là tiếng Việt UTF-8. Nếu không, công cụ báo "Không tìm thấy file" hoặc "File không phải UTF-8".

### Bước 3. Dọn văn bản
- Chuẩn hoá dấu tiếng Việt, để cùng một chữ luôn được mã hoá giống nhau.
- Xoá ký tự ẩn và rác, gộp các khoảng trắng thừa.

### Bước 4. Nhận diện cấu trúc truyện
Văn bản được chia thành các đoạn. Mỗi đoạn được xếp vào một trong ba loại:

| Loại | Nhận biết | Cách đọc |
|---|---|---|
| **Tiêu đề** | Dòng đầu tiên, hoặc dòng bắt đầu bằng "Chương N" | Đọc, rồi ngừng dài (1,5 giây) |
| **Ngắt cảnh** | Dòng chỉ có ký hiệu như `***` hoặc `____` | Không đọc, chỉ ngừng dài (1,5 giây) |
| **Đoạn văn** | Các đoạn còn lại | Đọc, rồi ngừng ngắn (0,6 giây) |

Truyện chép từ web hay bị xuống dòng giữa câu. Nếu một dòng chưa kết thúc câu và dòng sau bắt đầu bằng chữ thường, công cụ nối hai dòng lại để đọc không bị ngắt giữa chừng.

### Bước 5. Chia thành các lượt gửi đi đọc
Dịch vụ đọc chỉ nhận tối đa khoảng 1000 ký tự mỗi lần, nên văn bản được chia thành các **lượt gửi**:
- Các đoạn ngắn được gộp chung vào một lượt cho đỡ tốn lượt gửi.
- Đoạn quá dài được cắt ở cuối câu. Nếu câu vẫn quá dài thì cắt ở dấu phẩy hoặc chấm phẩy, để giọng đọc không ngắt ở giữa cụm từ.
- Đoạn nào thiếu dấu chấm cuối thì được thêm vào, để giọng đọc xuống giọng kết câu.

➜ Nếu không còn chữ nào để đọc, công cụ báo "File không có nội dung để đọc."

### Bước 6. Kiểm tra phần đã đọc từ lần trước
- Mỗi truyện có một ngăn lưu riêng trong thư mục `.n2a/`.
- Lượt gửi nào đã đọc xong ở lần chạy trước, cùng nội dung và cùng giọng, cùng tốc độ, thì được **dùng lại ngay** mà không gửi lại.
- Nếu đổi giọng hoặc tốc độ, các lượt đó tự động được đọc lại.

### Bước 7. Gửi đi đọc
- Mỗi lần gửi song song 2 lượt (mặc định). Tăng `--concurrency` thì nhanh hơn nhưng dễ bị dịch vụ chặn hơn.
- Màn hình hiện tiến độ: `đoạn 12/40`.
- **Khi dịch vụ lỗi:**
  - Lỗi tạm thời (rớt mạng, quá tải): công cụ chờ 1 giây, 2 giây rồi 4 giây và thử lại, tổng cộng tối đa **4 lần**.
  - Lỗi cố định (ví dụ giọng đọc không tồn tại): công cụ dừng ngay, không thử lại.

### Bước 8. Kiểm tra chất lượng từng lượt
Dịch vụ đôi khi trả về audio **bị cụt**: không báo lỗi gì nhưng chỉ đọc được một phần. Công cụ kiểm tra như sau:
- Ước tính thời lượng hợp lý dựa trên số chữ và tốc độ đọc (khoảng 11,5 chữ mỗi giây ở tốc độ bình thường).
- Nếu audio nhận về **ngắn hơn 40%** mức ước tính thì coi như lỗi và đọc lại lượt đó.
- Chỉ những lượt đạt yêu cầu mới được lưu vào ngăn chứa. Vì vậy phần lưu lại để chạy tiếp không bao giờ chứa audio hỏng.

### Bước 9. Quyết định có xuất file hay không
- Nếu **dù chỉ một lượt** vẫn lỗi sau 4 lần thử, công cụ **dừng và không tạo mp4/srt**. Thông báo có dạng: *"Đoạn 17/40 thất bại: … Chạy lại cùng lệnh để tiếp tục từ đoạn đã xong."*
- Các lượt đã xong vẫn được giữ lại cho lần chạy sau.

### Bước 10. Ghép thành sách nói
- Nối audio của các lượt theo đúng thứ tự, chèn khoảng lặng đã định ở bước 4 (0,6 giây hoặc 1,5 giây).
- Audio ghép được giữ dưới dạng PCM 24 kHz mono. Vị trí bắt đầu của từng đoạn đọc được tính chính xác từ số byte PCM đã ghi (1 ms = 48 byte), không đo bằng ffprobe.
- **Phụ đề:** mỗi chunk đọc được chia thành câu. Nếu provider trả mốc thời gian theo câu và chữ-số của chúng khớp với văn bản của chunk thì dùng mốc đó (mỗi câu của provider "ăn" đúng số chữ-số của nó trong văn bản chunk). Ngược lại (không có mốc, hoặc edge đổi số thành chữ...) thì **tự chia**: tách văn bản chunk bằng regex ranh giới câu của chunker, chia thời lượng audio thật của chunk theo số code point từng câu. Văn bản hiển thị luôn là văn bản chunk, không phải văn bản provider trả về.
- Mỗi câu thành một hoặc nhiều cue; một cue không chứa hai câu, tối đa 2 dòng × 42 code point (câu dài hơn 84 được tách tại `, ; :` rồi tại khoảng trắng). Cue kết thúc lúc câu đọc xong, hiện ít nhất 1 giây nhưng không chồng cue sau và không quá hết audio. Tiêu đề chương là một cue riêng; dấu `***` không có phụ đề.
- Mp4 được ghép trong một lượt ffmpeg từ PCM: H.264 `yuv420p` 1280×720, audio AAC mono. Ảnh tĩnh và nền tối mặc định chạy khoảng 1 hình/giây; GIF lặp suốt video, tối đa 5 hình/giây. Độ dài video bằng đúng độ dài PCM.
- Ghi file kết quả theo thứ tự: ghi `<tên>.part.srt` → ffmpeg ghi `<tên>.part.mp4` → xoá `.srt` cũ → đổi tên `.part.mp4` → đổi tên `.part.srt`. Không bao giờ có mp4 mới đi cùng srt cũ; ngắt rất hẹp giữa hai lần đổi tên có thể chỉ còn mp4 (chạy lại cùng lệnh sẽ làm lại cả hai từ cache).

### Bước 11. Hoàn tất
- Xoá ngăn lưu tạm, trừ khi có `--keep-work`.
- Báo kết quả, ví dụ: `Đã xong: truyen.mp4 + truyen.srt (13:05, 12 đoạn lấy từ cache)`.

## 6. Các tình huống ngoại lệ

| Tình huống | Hệ thống xử lý | Mã thoát |
|---|---|---|
| Sai tên file, file không phải UTF-8, file rỗng, thiếu ffmpeg, tham số sai | Báo lỗi ngay, chưa gửi gì đi | 2 |
| Rớt mạng, dịch vụ quá tải | Tự thử lại tối đa 4 lần cho mỗi lượt | — |
| Audio trả về bị cụt | Phát hiện qua thời lượng và đọc lại | — |
| Vẫn lỗi sau khi đã thử lại | Không xuất file, báo rõ lượt nào lỗi | 1 |
| Lỗi khi ghi file hoặc ghép audio | Báo lỗi, giữ phần đã đọc xong | 1 |
| Người dùng bấm Ctrl+C | Dừng, giữ phần đã xong | 130 |
| Chạy lại sau khi bị lỗi | Chỉ đọc những lượt còn thiếu | — |

## 7. Quy tắc nghiệp vụ

| Mã | Quy tắc |
|---|---|
| BR-01 | Chỉ nhận file văn bản UTF-8 |
| BR-02 | Không bao giờ xuất file mp4/srt thiếu nội dung |
| BR-03 | Mỗi lượt gửi được thử tối đa 4 lần với lỗi tạm thời; lỗi cố định thì không thử lại |
| BR-04 | Audio ngắn hơn 40% mức ước tính thì coi là hỏng (chỉ áp dụng với lượt có từ 20 chữ trở lên) |
| BR-05 | Ngừng 0,6 giây sau đoạn văn; ngừng 1,5 giây sau tiêu đề và ngắt cảnh |
| BR-06 | Kết quả đã đọc chỉ được dùng lại khi trùng cả nội dung, dịch vụ, giọng và tốc độ (với provider custom: cả base URL, model và tham số thêm) |
| BR-07 | Mỗi lượt gửi tối đa 1000 ký tự với Edge; provider custom theo cấu hình (mặc định 4000, cho phép 200–10000) |

## 8. Hiệu năng tham khảo

Một chương khoảng 16.000 ký tự cho ra khoảng 13 phút audio, mất khoảng 8–9 phút để chạy với `--concurrency 2`.
