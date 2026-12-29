# Làm sạch văn bản trước khi gửi TTS (đợt 1)

> 2026-12-29. Người dùng đã duyệt.
> Nối tiếp [Bản gửi TTS](2026-12-28-ban-doc-tts-design.md).

## Vì sao

Truyện tải từ truyenhh.com có watermark chèn vào giữa truyện và có chữ bị che bằng `*`. Cả hai đang bị đọc thành tiếng. Người dùng muốn cấu hình việc làm sạch theo nguồn, provider TTS và từng truyện. Chỗ app không chắc thì **vẫn đọc, đánh dấu lại để duyệt sau**.

Số liệu từ 36 chương *Chiến Thần Bất Bại* (2026-12-29):

- 30 watermark, thuộc 8 mẫu câu, tất cả nằm ở **cuối một đoạn văn thật**. Ví dụ: `… chùng xuống. Truyện Sắc Hiệp – http://truyenfull.vn`, `… ảo giác. Bạn đang đọc truyện được lấy tại Truyenyy chấm cơm.`
- 54 cụm bị che, chỉ có 22 cụm khác nhau. Mỗi `*` thay đúng một chữ cái. Bảng 22 cụm dựng tay khớp đủ, mỗi cụm ra đúng một kết quả.
- `đao*` là dấu chú thích, không phải chữ bị che.

## Phạm vi

Cả yêu cầu chia ba đợt, mỗi đợt có thiết kế riêng:

1. **Đợt này:** quy tắc ba cấp, cắt watermark, sửa chữ che, danh sách duyệt.
2. Rút khoảng lặng trong audio, cấu hình theo provider. Bản gửi TTS vốn không còn dòng trống. Khoảng chờ do giọng đọc tự nghỉ ở dấu chấm, nên không chữa được bằng cách sửa văn bản.
3. AI đề xuất cho chữ che khó và lỗi chính tả, kèm danh sách tên riêng không được sửa.

**Mục tiêu**

- Watermark đã biết và chữ che đoán được chắc chắn thì tự sửa, không cần thao tác.
- Chỗ còn lại hiện trong một danh sách theo truyện, sửa được một chỗ hoặc áp dụng cho cả truyện, cả nguồn.
- Đổi quy tắc chỉ làm "lệch" audio của những chương **thật sự đổi chữ**.

**Không làm:** sửa file văn bản gốc; bắt lỗi chính tả; biểu thức chính quy do người dùng nhập; đưa quy tắc vào file xuất/nhập cài đặt; tự tạo lại audio.

**Hỏng nếu:** cắt mất câu truyện thật; mất chỗ sửa tay; chương treo hoặc lỗi vì còn chỗ chưa duyệt; cả truyện bị báo lệch chỉ vì thêm một quy tắc không đụng tới nó.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Lớp quy tắc trên bản gửi TTS** | Giữ bản gốc, áp dụng được cho chương cũ. Phải theo dõi chương nào đổi chữ | **Người dùng chọn** |
| B. Làm sạch lúc tải chương | Đơn giản, nhưng mất bản gốc và không áp dụng cho file tự thêm | |
| C. AI viết lại từng chương | Bắt nhiều lỗi nhất, nhưng tốn một lượt gọi mỗi chương và dễ sửa sai tên riêng | |

## Quy tắc

**Luồng:** văn bản gốc → quy tắc → bản tự động (`autoSpeech`) → gộp với bản sửa tay → gửi TTS. Phụ đề theo bản đã làm sạch.

Quy tắc chạy trên từng dòng của `cleanText(raw)`, không thêm hay nối dòng. Dòng bị cắt hết chữ thì thành dòng trống và biến mất như dòng trống bình thường.

### Ba loại

| Loại | Ý nghĩa | Khớp |
|---|---|---|
| **Cắt** | Bỏ câu rác | Nguyên câu ở **cuối dòng**. Mẫu có sẵn đòi hỏi ngay trước nó là dấu kết câu (có thể kèm ngoặc đóng) hoặc đầu dòng; câu người dùng tự thêm chỉ cần trước nó không phải chữ hay số. Không phân biệt hoa thường và số khoảng trắng |
| **Chữ che** | Khôi phục cụm có `*` | Xem dưới |
| **Thay** | Đổi cụm từ này thành cụm khác | Nguyên từ, phân biệt hoa thường. Ký hiệu không phải chữ thì khớp ở mọi chỗ |

**Nhận ra chữ che.** Một từ là bị che khi có `*` nằm giữa hai chữ cái, hoặc có chữ cái mà bỏ hết `*` thì không còn nguyên âm (`ch*`, `th**`, `d***`). Nhờ vậy `đao*` và dòng toàn `*` không tính. Các từ bị che đứng liền nhau, chỉ cách bằng khoảng trắng, là một **cụm**.

**Khôi phục.** Bảng chữ che chỉ gồm các cụm đúng, ví dụ `thở dốc`. Cụm trong bảng khớp khi có cùng số từ, mỗi từ cùng số chữ cái, và mọi chữ không bị che đều giống nhau. So sánh trên dạng NFC, không phân biệt hoa thường, giữ chữ hoa đầu từ của bản gốc. Cụm trong bảng được dò trên mọi đoạn từ liền nhau có ít nhất một từ bị che, kể cả khi từ bên cạnh không bị che (`c**ng cứng`). Cụm nhiều từ được dò trước, phần còn lại dò tiếp.

- Đúng một kết quả: tự sửa.
- Nhiều kết quả hoặc không có: để nguyên, đưa vào danh sách duyệt. Nếu có nhiều kết quả thì hiện làm gợi ý.

### Ba cấp

| Cấp | Gồm | Áp dụng cho |
|---|---|---|
| **Nguồn** | Mẫu có sẵn trong app + quy tắc bạn thêm | Mọi truyện của nguồn. Truyện tự thêm từ file dùng chung một nhóm "Truyện tự thêm" |
| **Truyện** | Quy tắc bạn thêm, công tắc tắt "cắt" và tắt "chữ che" của nguồn | Một truyện |
| **Provider** | Chỉ loại "thay", ví dụ `%` → `phần trăm` | Chương đang dùng provider đó |

Thứ tự: cắt → chữ che → thay của nguồn → thay của truyện → thay của provider. Hai cấp cùng nói về một cụm thì **cấp truyện thắng**, và quy tắc của nguồn cho cụm đó bị bỏ qua. Riêng chữ che, bảng của truyện được dò trước, có kết quả thì không dò bảng của nguồn. Trong cùng cấp, cụm dài khớp trước.

**Có sẵn trong app** (nằm trong code, người dùng xem được nhưng không sửa):

- Bảng chữ che chung cho mọi nguồn: biến thái, giết chết, hiếp, lên đỉnh, chỗ kín, vuốt ve, kích thích, cắm vào, điếm, thở dốc, bắn ra, lột trần, cương cứng, đũng quần, liếm liếm, khủng bố, căng trướng, lỗ mãng, kêu rên, thô tục, trần truồng, thân dưới.
- Mẫu watermark cho truyenhh.com và truyện tự thêm, ghép từ câu dẫn (`Bạn đang đọc truyện được lấy/copy tại`, `Đọc Truyện … tại/:`, `Nguồn:`, `Nguồn truyện:`, `Truyện <thể loại> –`) và tên trang (`truyenfull.vn` có hoặc không có `http://`, `Truyện FULL`, `Truyenyy chấm cơm`). Phải có **cả hai phần** mới cắt.

webnovel.vn giữ bộ lọc đang có lúc tải, đợt này không đổi.

## Danh sách duyệt

App tìm chỗ nghi trên **bản đọc cuối cùng**, sau quy tắc và sau sửa tay. Vì vậy chỗ nào đã sửa bằng cách nào thì cũng tự biến khỏi danh sách. Ba loại nghi:

1. Cụm bị che chưa khôi phục được.
2. Ký tự hỏng `�` trong dòng có chữ.
3. Dòng còn địa chỉ web, `Truyện FULL`, `Truyenyy` hoặc `đang đọc truyện`: có thể là watermark kiểu mới.

Chương có chỗ nghi vẫn tạo audio bình thường và đọc nguyên văn chỗ đó.

Các thao tác trên một chỗ:

- **Sửa, chỉ chỗ này:** lưu thành sửa tay của đoạn đó, dùng cơ chế `saveReading` sẵn có.
- **Sửa, cả truyện** (mặc định với chữ che) hoặc **cả nguồn:** thêm một quy tắc. Với chữ che là thêm cụm đúng vào bảng. Nếu chữ điền không khớp số chữ cái thì thêm quy tắc "thay". Với dòng nghi watermark là thêm quy tắc "cắt" với câu người dùng chọn.
- **Bỏ qua:** không báo lại cụm đó trong truyện này. Bỏ được lựa chọn này ở tab Quy tắc.

## Giao diện

Nút **Làm sạch** trên trang truyện, kèm số chỗ cần xem, mở một hộp thoại có hai tab. Tất cả ba cấp được quản lý ở đây, không thêm mục trong Cài đặt.

```
┌ Làm sạch văn bản · Chiến Thần Bất Bại ─────────────────────┐
│ [Cần xem 2]  [Quy tắc]                                      │
│                                                             │
│ nh*c nh*i                              3 chỗ · chương 12, 31 │
│   "… trong lòng nh*c nh*i không thôi …"                      │
│   Sửa thành [ nhức nhối ]  ( Cả truyện ▾ )  [Sửa] [Bỏ qua]   │
│                                                             │
│ Có thể là watermark                    1 chỗ · chương 20     │
│   "… rời đi. Đọc nhanh tại abc.xyz"                          │
│   Cắt câu [ Đọc nhanh tại abc.xyz ] ( Cả nguồn ▾ ) [Cắt] [Bỏ qua] │
├─────────────────────────────────────────────────────────────┤
│ 26 chương có audio cũ khác bản đọc mới      [Tạo lại audio]  │
└─────────────────────────────────────────────────────────────┘

[Quy tắc]
  Nguồn truyenhh.com (áp dụng cho 2 truyện)
    ☑ Cắt watermark      mẫu có sẵn + 1 câu của bạn   [Xem] [Thêm]
    ☑ Sửa chữ bị che     22 cụm có sẵn + 3 của bạn    [Xem] [Thêm]
      Thay từ            chưa có                            [Thêm]
  Riêng truyện này
      "A Mạc Lí" → "A Mạc Lý"                               [Xoá]
  Provider Edge (áp dụng cho mọi truyện dùng Edge)
      "%" → "phần trăm"                                     [Xoá]
  Đã bỏ qua: "k*n"                                    [Báo lại]
```

- Hai ô tick chỉ tắt cho truyện đang mở.
- Các chỗ giống nhau gộp thành một mục.
- Thêm quy tắc cho nguồn hoặc provider thì ghi rõ số truyện bị ảnh hưởng trước khi lưu.
- "Tạo lại audio" tạo job cho các chương **đã có audio** và đang lệch **nội dung**, không gồm chương chỉ lệch giọng hay tốc độ.
- Màn hình so sánh bản đọc dùng cùng quy tắc: cột trái là gốc, cột phải đã làm sạch, nên thấy rõ chỗ bị cắt.

## Dữ liệu

Schema 14 (13 → 14), trong `library.db`:

- `text_rules(id, scope, scope_key, kind, pattern, replacement, created_at)`. `scope`: `nguon` | `truyen` | `provider`. `scope_key`: id nguồn (`file` cho truyện tự thêm), id truyện, hoặc id provider. `kind`: `cat` | `che` | `thay` | `bo-qua`. Không cho trùng (`scope`, `scope_key`, `kind`, `pattern`). Xoá truyện thì xoá quy tắc của truyện.
- `stories.rules_off`: các nhóm quy tắc của nguồn bị tắt cho truyện.
- `text_issues(chapter_id → chapters ON DELETE CASCADE, line, kind, phrase, key, snippet, suggestions)`, `key` là `phrase` viết thường để gộp chỗ giống nhau: kết quả quét, thay toàn bộ mỗi lần quét chương.
- `chapters.rules_hash`: hash của văn bản sau quy tắc, `NULL` khi quy tắc không đổi chữ nào.
- `chapters.scan_key`: dấu của lần quét gần nhất, gồm bộ quy tắc hiệu lực, `text_hash`, `speech_hash` và phiên bản mẫu có sẵn. Khác giá trị hiện tại nghĩa là cần quét lại.

`contentHash(ch)` thêm `rules_hash`. Khi `rules_hash` là `NULL`, kết quả **phải giống hệt công thức hiện tại**, nên truyện không dính quy tắc nào không bị lệch sau khi nâng cấp.

**Quét** chạy nền trong process chính theo mẫu `scheduleAssetPrep`: khi mở thư viện, sau khi tải hoặc sửa chương, và khi đổi quy tắc, provider hay sửa tay. Quét huỷ được khi đóng thư viện, và chỉ phát một sự kiện `changed` mỗi đợt để giao diện không tải lại liên tục.

**Worker không chờ quét nền.** Trước khi đọc một chương, nó tự quét chương đó nếu `scan_key` đã cũ. Bộ quy tắc và `rules_hash` được chốt trong cùng một snapshot, để audio luôn được ghi đúng với bản đã đọc. Đổi quy tắc trong lúc đang đọc thì chương xong sẽ hiện "lệch".

**Bản sửa tay cũ:** `base` cũ chưa qua quy tắc, nên gộp ba bên sẽ thấy quy tắc như một thay đổi của văn bản. Đoạn sửa tay trùng chỗ quy tắc sửa là xung đột và giữ bản sửa tay, như hiện nay. Nếu đoạn đó còn watermark thì nó hiện trong danh sách duyệt.

## Module

| File | Việc |
|---|---|
| `core/text/rules.ts` | `applyRules`, tìm chỗ nghi, khớp chữ che. Thuần, không dùng `node:*` vì renderer dùng chung |
| `core/text/builtin-rules.ts` | Bảng chữ che và mẫu watermark có sẵn, kèm số phiên bản |
| `core/library/text-rules.ts` | Đọc và ghi quy tắc, tính bộ quy tắc hiệu lực, quét chương |
| `core/library/library.ts`, `worker.ts` | `contentHash`, bản đọc, snapshot |
| `renderer/src/CleanDialog.tsx` | Hộp thoại hai tab |

## Kiểm tra

- Bộ chuỗi mẫu cho cả 8 kiểu watermark và 22 cụm che. Câu văn xung quanh là chữ giả, theo quy tắc fixture hiện có.
- Không được cắt nhầm: câu truyện có "Nguồn:" mà không có tên trang, lời thoại nhắc "truyện", địa chỉ web nằm giữa câu.
- Không được nhận nhầm: `đao*`, dòng toàn `*`, `***` ngắt cảnh.
- Nâng cấp thư viện schema 13: chương không dính quy tắc giữ nguyên trạng thái audio, chương có watermark thành "lệch".
- Thêm quy tắc chỉ khớp một chương thì chỉ chương đó lệch. Xoá quy tắc thì audio cũ khớp lại.
- Sửa tay còn nguyên sau khi thêm và xoá quy tắc.
- Đo thời gian quét truyện 3.649 chương và ghi lại. Trong lúc quét, giao diện vẫn phản hồi.
- E2e: tải truyện từ server giả có watermark và chữ che, duyệt một chỗ, tạo lại audio, kiểm phụ đề không còn watermark.

## Điều cần biết trước

- Sau khi nâng cấp, chương đã có audio mà dính watermark hoặc chữ che sẽ hiện **"lệch"**. App không tự tạo lại.
- Cache giọng được dùng lại cho những lượt gửi không đổi chữ, nên tạo lại không phải đọc hết từ đầu. Mức tiết kiệm tuỳ chỗ cắt.

## Để người làm quyết

Tên hàm, cách chia lô khi quét, bố cục CSS, chữ trên nút và thông báo, miễn đúng giọng văn hiện có của app.
