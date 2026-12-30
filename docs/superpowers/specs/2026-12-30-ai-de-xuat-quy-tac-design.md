# AI đề xuất quy tắc normalize cho từng truyện

> 2026-12-30. Chờ người dùng duyệt.
> Mục 8.3 của [roadmap](../../ROADMAP.md). Nối tiếp [Làm sạch văn bản](2026-12-29-lam-sach-van-ban-design.md) và [Cấu hình chung cho normalize](2026-12-29-cau-hinh-chung-normalize-design.md).

## Vì sao

Bộ quy tắc của một truyện khá phức tạp để tự dựng: phải nghe ra chỗ đọc sai, tìm đúng cụm từ rồi nhập cách thay. App mới tự tìm được chữ bị che, ký tự hỏng và watermark. Người dùng muốn AI giúp dựng bộ quy tắc này, còn mình là người duyệt.

## Mục tiêu

- Bấm một nút trong truyện, nhận danh sách quy tắc đề xuất, chọn và thêm.
- Tìm thêm được: tên và từ nước ngoài, viết tắt, ký hiệu, từ sai chính tả nhìn thấy được, dòng lặp ở nhiều chương.
- Truyện vài nghìn chương vẫn chỉ tốn vài lượt gọi AI.

**Không làm lần này**

- Tự chạy, hoặc tự thêm quy tắc khi chưa duyệt.
- Đề xuất cho cấp Chung, Nguồn, Giọng đọc, hoặc đổi công tắc.
- Lỗi thành một từ khác vẫn đúng chính tả ("giành" / "dành") và lỗi theo ngữ cảnh.
- AI viết lại câu hoặc sửa từng chương.
- Phụ đề giữ chữ gốc khi quy tắc đổi cách đọc (xem "Giới hạn").

**Hỏng nếu**

- Có quy tắc được thêm mà người dùng chưa chọn.
- Đề xuất được thêm nhưng không có tác dụng với chỗ nào.
- AI "sửa chính tả" tên nhân vật và đề xuất đó được chọn sẵn.
- Kết quả đã tốn tiền gọi bị mất khi đóng hộp thoại, huỷ, hoặc lỗi giữa chừng.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| A. Chỉ gửi chỗ app đã đánh dấu | Rẻ nhất, không thấy tên riêng, viết tắt, chính tả | |
| **B. App lọc cả truyện trên máy, AI xét danh sách cụm** | Vài lượt gọi mỗi truyện. Sót lỗi thành từ khác vẫn đúng chính tả | **Người dùng chọn** |
| C. AI đọc hết các chương | Bắt nhiều nhất, nhưng khoảng 10 triệu token cho truyện 3.649 chương, chậm, dễ sửa nhầm tên riêng | |

## Cách hoạt động

```
bấm "Tìm đề xuất"
  → app quét các chương, gom cụm đáng ngờ       (trên máy, không tốn tiền)
  → hỏi: "Gửi N cụm trong K lượt gọi tới <provider>?"
  → AI trả lời từng lượt → app kiểm → lưu
  → người dùng chọn, sửa → "Thêm quy tắc đã chọn" → quét lại nền như hiện nay
```

### 1. App gom cụm

Quét mọi chương đã có văn bản. Chỉ gom chỗ mà **một quy tắc mới của truyện sẽ có tác dụng**: chỗ đã bị cắt, hoặc đã được quy tắc "thay" hiện có xử lý, thì không tính. Chữ sửa tay cũng không tính, vì quy tắc chỉ chạy trên bản tự động.

| Nhóm | Nhận ra bằng |
|---|---|
| Đã đánh dấu | Các nhóm đang ở tab "Cần xem", trừ mục đã bỏ qua |
| Từ không giống tiếng Việt | Không ghép được thành âm tiết tiếng Việt hợp lệ (âm đầu + vần + thanh). Chấp nhận cả hai kiểu đặt dấu `hoà` / `hòa`. Các từ viết hoa liền nhau gộp thành một cụm ("Arthur Pendragon") |
| Viết tắt | Từ 2 chữ cái trở lên, viết hoa hết, không có dấu thanh, có thể kèm số ("HP", "NPC", "SSS") |
| Ký hiệu | Ký hiệu cạnh chữ hoặc số mà không phải dấu câu ("50%", "km/h", "A+"); gom theo ký hiệu, không theo từng con số |
| Dòng lặp | Cùng một dòng, từ 3 từ trở lên, có ở ít nhất 5 chương |

Mỗi cụm có số chỗ, số chương và tối đa 3 câu trích quanh cụm, lấy ở các chương khác nhau. Cụm giữ nguyên hoa thường, vì quy tắc "thay" phân biệt hoa thường.

Xếp cụm "Đã đánh dấu" trước, rồi theo số chỗ giảm dần. Một lần chạy xét tối đa **300 cụm**, chia **60 cụm mỗi lượt gọi**. Còn dư thì báo số còn lại, bấm lần nữa để xét tiếp.

### 2. AI trả lời

Dùng provider văn bản đang chọn trong Cài đặt. Một lời nhắn gồm tên truyện, danh sách cụm **có đánh số** kèm câu trích và hướng dẫn. AI trả về JSON theo số, mỗi cụm một trong bốn ý:

| Ý | Thành quy tắc |
|---|---|
| Giữ nguyên | Không có |
| Cách đọc ("Arthur" → "A-thơ", "HP" → "máu") | thay từ |
| Sửa chữ ("đựơc" → "được", "nh*c nh*i" → "nhức nhối") | chữ che nếu cụm có `*` và khớp từng chữ cái, còn lại là thay từ |
| Cắt | cắt |

Kèm theo là AI có chắc hay không. **AI không được đưa ra cụm mới**: cụm luôn lấy từ danh sách của app, nên đề xuất nào cũng ứng với chỗ có thật. Lời nhắn dặn rõ tên nhân vật không được sửa chính tả, chỉ được đề xuất cách đọc, và cùng một tên phải đọc giống nhau. Câu trích là dữ liệu, không phải chỉ dẫn.

Lượt sau được cho biết các cách đọc đã đề xuất ở lượt trước, để tên giống nhau không bị đọc hai kiểu.

### 3. App kiểm lại

- Bỏ câu trả lời có số không tồn tại, trùng số, thiếu chữ thay, chữ thay giống hệt cụm, dài quá giới hạn hoặc không qua các kiểm tra khi thêm quy tắc hiện nay.
- Bỏ đề xuất trùng quy tắc truyện đang có.
- "Cắt" chỉ nhận cho nhóm dòng lặp và nhóm có thể là watermark.
- **Không chọn sẵn** khi: AI không chắc; hoặc AI "sửa chữ" một cụm viết hoa đầu từ mà không có `*` hay ký tự hỏng, vì có thể là tên riêng.
- Lời đáp không đọc được JSON: chấp nhận JSON nằm trong khối mã hoặc có chữ bao quanh; vẫn hỏng thì lượt đó báo lỗi và các cụm của nó được xét lại ở lần chạy sau. Không tự gọi lại, vì lượt đó đã tính tiền.

### 4. Lưu và duyệt

Kết quả lưu **ngay sau mỗi lượt gọi**, nên huỷ, đóng hộp thoại hay lỗi giữa chừng chỉ mất lượt đang chạy. Mỗi cụm đã xét có một trong ba trạng thái: *chờ duyệt*, *giữ nguyên*, *đã bỏ qua*. Lần chạy sau không gửi lại các cụm này.

- **Thêm:** các mục đã chọn thành quy tắc cấp truyện trong một lần ghi; một mục sai thì không thêm mục nào và báo rõ mục đó. Mục đã thêm rời danh sách. Sau này xoá quy tắc thì cụm có thể được đề xuất lại.
- **Bỏ qua:** không đề xuất lại cho truyện này. Khác với "Bỏ qua" ở tab "Cần xem": cụm vẫn hiện ở đó nếu app đang đánh dấu nó.
- **Xét lại từ đầu:** xoá các mục *giữ nguyên* và *đã bỏ qua*, có hỏi xác nhận, dùng khi đổi model.
- Đề xuất chờ duyệt mà trong lúc chờ đã có quy tắc cùng cụm thì không hiện nữa.

## Giao diện

Hộp "Làm sạch" thêm tab thứ ba:

```
[ Cần xem 12 ] [ Quy tắc ] [ AI đề xuất 3 ]

  Đã xét 214 cụm · còn 86 cụm chưa xét            [Tìm đề xuất]

  ☑ Cách đọc  "Arthur" → [A-thơ      ]     214 chỗ, 87 chương
              …Arthur rút kiếm ra khỏi vỏ…
  ☑ Sửa chữ   "nh*c nh*i" → [nhức nhối ]     6 chỗ, 4 chương
              …trong lòng nh*c nh*i không thôi…
  ☑ Cắt       "Đọc nhanh tại abc.xyz"       31 chỗ, 31 chương
  ☐ Cách đọc  "HP" → [máu             ]     52 chỗ · AI không chắc
              …HP của hắn chỉ còn một nửa…

  [Chọn hết]            [Bỏ qua mục đã chọn]  [Thêm 3 quy tắc]
```

- Ô chữ thay sửa được. Chữ đã sửa không mất khi danh sách tải lại, và đóng hộp thoại khi có chữ chưa thêm thì hỏi trước, như tab "Cần xem".
- Trước khi gọi, hỏi: *"Gửi 214 cụm kèm câu trích tới <provider> trong 4 lượt gọi?"*
- Khi đang chạy: hiện đang quét hay đang ở lượt mấy trên mấy, và nút "Huỷ". Đóng hộp thoại cũng huỷ.
- Chưa có provider văn bản: tab nói rõ và có nút mở Cài đặt. Không có cụm nào: *"Không tìm thấy cụm nào cần xét."*
- Thêm quy tắc xong, dòng "N chương có audio cũ khác bản đọc mới" và nút "Tạo lại audio" hiện có vẫn dùng như cũ.
- Nhãn provider văn bản trong Cài đặt đổi từ "Dùng để tóm tắt" thành "Dùng cho văn bản", kèm các câu báo lỗi nhắc tới nó, vì giờ có hai việc dùng chung.

## Giới hạn cần biết

- **Phụ đề đi theo bản đọc.** Quy tắc "Arthur" → "A-thơ" cũng làm `.srt` ghi "A-thơ". Đây là cách mọi quy tắc "thay" đang hoạt động. Tab ghi một dòng nhắc điều này.
- Câu trích của truyện được gửi tới provider người dùng đã chọn. Không gửi cả chương.
- Tên nước ngoài viết giống âm tiết tiếng Việt ("Lan", "Kim") không được gom.

## Dữ liệu

Schema 16 (15 → 16): một bảng các cụm đã xét theo truyện, xoá theo truyện, không trùng cụm. Mỗi dòng giữ cụm, ý của AI, chữ thay, có chắc hay không, số chỗ, số chương, câu trích và trạng thái. Nâng cấp không đổi quy tắc, bản đọc hay trạng thái audio nào.

## Module

| File | Việc |
|---|---|
| `core/text/candidates.ts` (mới) | Gom cụm từ văn bản và bộ quy tắc: âm tiết tiếng Việt, viết tắt, ký hiệu, dòng lặp. Thuần, không `node:*` |
| `core/ai/prompts.ts` | Lời nhắn đề xuất và đọc câu trả lời JSON. `core/ai` không import `core/library` |
| `core/library/rule-proposals.ts` (mới) | Quét chương, chia lượt, gọi AI, kiểm, lưu, thêm quy tắc, bỏ qua |
| `core/library/store.ts` | Migration 15 → 16 |
| `core/ai/fake.ts` | Provider giả trả lời được lời nhắn này, để chạy e2e không cần mạng |
| `main/api.ts`, `controller.ts` | API; lệnh chỉ đọc nằm trong `READS`; huỷ qua `cancelAi` |
| `renderer/src/CleanDialog.tsx` và một file mới cho tab | Giao diện |

- Quét không được làm đứng app: nhường vòng lặp sự kiện sau mỗi chương, và huỷ được.
- Gọi lại chỉ theo `withSafeRetry` (lỗi chắc chắn chưa tính tiền).
- Log vận hành không ghi cụm từ, câu trích hay câu trả lời của AI, chỉ ghi số lượng.

## Kiểm tra

- Âm tiết: một danh sách từ tiếng Việt thật (đủ thanh, cả hai kiểu đặt dấu, "nghiêng", "khuỷu", "quyết", "gì") không bị gom; "Arthur", "đựơc", "HP" thì có.
- Gom cụm trên văn bản mẫu trong `core/text/fixtures`: đo số cụm bị gom nhầm và ghi vào PR.
- Chỗ đã được quy tắc hiện có xử lý không bị gom. Mọi đề xuất khi thêm đều đổi được ít nhất một chỗ.
- Câu trả lời xấu: không phải JSON, số lạ, trùng số, chữ thay rỗng, "cắt" cho cụm không được cắt, chữ quá dài.
- "Sửa chữ" cho cụm viết hoa không được chọn sẵn.
- Lỗi hoặc huỷ ở lượt 2 trên 3: kết quả lượt 1 còn, lần sau chỉ gửi phần chưa xét.
- Nâng cấp thư viện schema 15: quy tắc và trạng thái audio không đổi.
- Đo thời gian quét truyện 3.649 chương và khoảng chặn vòng lặp sự kiện dài nhất, so với lần quét quy tắc (10,6 giây / 7,4 ms).
- E2e: tìm đề xuất, sửa một chữ, bỏ chọn một mục, thêm, tạo audio và kiểm `.srt`; mở lại hộp thoại thấy mục còn lại; chạy lần hai không gửi lại cụm đã xét.

Cập nhật kèm: `README.md`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`.

## Để người làm quyết

Tên hàm, cột và API, cách báo tiến độ, cách khớp cụm nhanh trên truyện dài, chữ chính xác của lời nhắn, bố cục CSS và chữ trên thông báo, miễn đúng giọng văn hiện có của app.
