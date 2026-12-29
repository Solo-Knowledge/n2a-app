# Cấu hình chung cho normalize: kế thừa và ghi đè

> 2026-12-29. Người dùng đã duyệt.
> Nối tiếp [Bản gửi TTS](2026-12-28-ban-doc-tts-design.md) và [Làm sạch văn bản](2026-12-29-lam-sach-van-ban-design.md). Chỗ nào khác hai bản đó thì theo bản này.

## Vì sao

Quy tắc normalize tự thêm hiện phải gắn với một nguồn, một truyện hoặc một giọng đọc, và chỉ thấy được khi mở một truyện. Các bước chuẩn hoá cách đọc thì cố định trong code. Người dùng muốn đặt một lần cho toàn bộ, mọi truyện tự kế thừa, truyện nào khác biệt mới ghi đè, thay vì chỉnh lại cho từng bộ.

## Mục tiêu

- Một chỗ đặt mặc định cho cả **làm sạch** lẫn **cách đọc**, áp dụng cho mọi truyện.
- Truyện mới dùng được ngay mà không phải chỉnh gì.
- Truyện ghi đè hoặc tắt được từng thứ nó kế thừa, và luôn thấy thứ đó đến từ cấp nào.
- Chưa đặt gì thì kết quả giống app hiện nay.

**Không làm lần này**

- AI đề xuất quy tắc (có thiết kế riêng, làm sau; bản này là nền cho nó).
- Quy tắc có sẵn để đọc số, ngày tháng, chữ viết tắt.
- Biểu thức chính quy do người dùng nhập.
- Tự tạo lại audio.
- Đưa quy tắc vào file xuất/nhập cài đặt.
- Bật/tắt từng cụm chữ che có sẵn (vẫn bật/tắt cả nhóm).

**Hỏng nếu**

- Nâng cấp xong mà audio của truyện không có quy tắc tự thêm bị báo lệch.
- Đổi cấu hình chung làm lệch cả những chương không đổi bản đọc.
- Truyện đã ghi đè mà vẫn bị cấp chung chi phối.
- Mất sửa tay hoặc quy tắc đã có.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Thêm cấp Chung, giữ nguồn và giọng đọc làm lớp giữa** | Đặt đúng chỗ cho từng loại quy tắc. Phải ghi rõ mỗi quy tắc đến từ đâu | **Người dùng chọn** |
| B. Chỉ còn Chung → Truyện | Dễ hiểu nhất, nhưng watermark riêng của một trang phải đặt cho mọi truyện hoặc lặp lại ở từng truyện | |
| C. Nhiều bộ cấu hình có tên, mỗi truyện chọn một bộ | Linh hoạt nhất, nhưng phải tự gán và quản lý các bộ | |

## Cấu hình gồm gì

**Năm công tắc**, mặc định đều bật:

| Công tắc | Khi tắt |
|---|---|
| Cắt watermark | Không chạy mẫu có sẵn và mọi quy tắc "cắt" được kế thừa |
| Sửa chữ bị che | Không dùng bảng có sẵn và mọi quy tắc "chữ che" được kế thừa |
| Bỏ dòng chỉ có `...` | Dòng đó thành ngắt cảnh, nghỉ dài |
| Nối dòng sau dấu `:` | Dòng `Hắn nói:` thành một đoạn riêng và bị thêm dấu chấm (`:.`), Edge nghỉ khoảng 1,1 giây thay vì 0,3 |
| Nối dòng bị ngắt giữa câu | Mỗi dòng của file là một đoạn, dù câu chưa hết |

**Danh sách quy tắc**, ba loại như hiện nay: cắt, chữ che, thay từ.

**Luôn chạy, không có công tắc:** dọn ký tự, và thêm dấu chấm cho đoạn thiếu dấu kết câu. Bỏ dấu chấm thì hai đoạn gộp chung một lượt gửi bị đọc dính vào nhau.

## Kế thừa

```
Chung → Nguồn → Giọng đọc → Truyện        bên phải thắng
```

| Cấp | Công tắc | Quy tắc |
|---|---|---|
| Chung (cả thư viện đang mở) | Bật / Tắt | cắt, chữ che, thay từ |
| Nguồn | – | cắt, chữ che, thay từ |
| Giọng đọc (provider) | – | thay từ |
| Truyện | Theo chung / Bật / Tắt | cắt, chữ che, thay từ, và tắt quy tắc kế thừa |

**Công tắc.** Giá trị của truyện, nếu truyện "Theo chung" thì lấy của Chung. Quy tắc "cắt" và "chữ che" **riêng của truyện** vẫn chạy khi công tắc tắt: người dùng đã tự thêm cho đúng truyện đó. Đây cũng là cách `rules_off` hoạt động hiện nay. Bật "Cắt watermark" không thêm mẫu có sẵn cho nguồn không có mẫu (như webnovel.vn).

**Quy tắc cắt.** Cộng dồn từ mọi cấp.

**Chữ che.** Dò bảng của truyện, rồi của nguồn, rồi của Chung cùng bảng có sẵn. Một bảng cho đúng một kết quả thì dừng ở đó.

**Thay từ.**

- Cùng một cụm ở nhiều cấp: cấp cụ thể nhất thắng. So cụm như hiện nay (NFC, bỏ khoảng trắng hai đầu, phân biệt hoa thường).
- Mọi quy tắc còn lại chạy trong **một lượt** trên văn bản sau bước cắt và chữ che. Hai cụm chồng lên nhau thì cấp cụ thể hơn thắng, cùng cấp thì cụm dài hơn thắng. Chữ vừa được thay **không bị thay lần nữa**. Nếu không, kết quả ghi đè của truyện có thể bị quy tắc chung sửa tiếp.

**Tắt quy tắc kế thừa.** Truyện tắt theo (loại, cụm), không theo từng dòng quy tắc. Nếu tắt theo dòng, tắt quy tắc `%` của nguồn sẽ làm quy tắc `%` của Chung hiện ra thay chỗ. Lựa chọn tắt vẫn còn khi quy tắc gốc bị xoá rồi thêm lại, và luôn hiện trong màn hình truyện để bỏ được.

**"Bỏ qua" chỗ nghi** vẫn theo từng truyện.

### Khác với hiện nay

1. Trùng cụm giữa giọng đọc và truyện: hiện giọng đọc thắng, nay **truyện thắng**.
2. Quy tắc thay từ hiện chạy lần lượt theo cấp nên có thể nối tiếp nhau (`a → b` rồi `b → c`), nay thì không.
3. Bảng chữ che của nguồn được ưu tiên hơn bảng có sẵn, trước đây ngang hàng.

Chỉ thư viện đã tự thêm quy tắc rơi vào ba trường hợp này mới có thể có chương lệch sau nâng cấp.

## Audio nào thành "lệch"

`contentHash` giữ công thức hiện tại. `rules_hash` của một chương:

So **bản đọc cuối** (đã gộp sửa tay) tính với công tắc cách đọc đang dùng và tính với công tắc mặc định, cùng một bộ quy tắc:

- **Giống:** tính y như hiện nay, `NULL` khi quy tắc không đổi chữ nào.
- **Khác:** hash của văn bản sau quy tắc cùng bản đọc cuối.

So bản đã gộp để chương sửa tay không bị lệch khi công tắc chỉ đụng tới đoạn mà bản sửa tay đã thắng. Khi mọi công tắc cách đọc ở mặc định thì không cần tính lần thứ hai.

Nhờ vậy tắt "bỏ dòng `...`" chỉ làm lệch chương có dòng đó, và bật lại thì audio cũ khớp trở lại. Với chương không sửa tay, `rules_hash` là `NULL` vẫn có nghĩa bản đọc đúng bằng bản mặc định, nên đường tắt trong `speechReader` vẫn đúng.

`scan_key` phải gồm cả công tắc hiệu lực. Mọi chương được quét lại nền một lần sau nâng cấp; việc này không làm lệch audio. Không tăng `CHUNKER_VERSION`, vì mặc định cho kết quả như cũ.

**Giới hạn giữ nguyên:** audio tạo trước khi có chuẩn hoá (PR #25) không được báo lệch. Bản này không xử lý.

## Dữ liệu

Schema 15 (14 → 15), trong `library.db`, nên cấu hình chung thuộc về từng thư viện:

- `text_rules.scope` thêm giá trị `chung`, `scope_key` rỗng.
- `settings`: giá trị năm công tắc chung, mặc định bật.
- `stories`: giá trị riêng của năm công tắc, trống là theo chung. `rules_off` cũ chuyển thành "Tắt" tương ứng, sau đó không dùng nữa.
- Bảng `text_rules_off(story_id → stories ON DELETE CASCADE, kind, pattern)`, không trùng.

Quy tắc nguồn, truyện, giọng đọc đang có giữ nguyên cấp.

## Giao diện

**Quy tắc dùng chung quản lý ở Cài đặt, quy tắc riêng quản lý ở truyện.** Hiện quy tắc của nguồn và giọng đọc nằm trong hộp thoại của một truyện dù ảnh hưởng nhiều truyện; phần thêm/xoá của chúng chuyển sang Cài đặt.

```
Cài đặt > Chuẩn hoá văn bản
  Mặc định cho mọi truyện
    ☑ Cắt watermark            ☑ Sửa chữ bị che (22 cụm có sẵn) [Xem]
    ☑ Bỏ dòng chỉ có "..."     ☑ Nối dòng sau dấu ":"
    ☑ Nối dòng bị ngắt giữa câu
  Quy tắc   [Chung ▾]  (Chung | Nguồn … | Giọng đọc …)
    Thay từ  "%" → "phần trăm"                       [Xoá]
    [Loại ▾] [Từ cần thay] [Thay bằng]               [Thêm]
```

```
Truyện > Làm sạch > Quy tắc
  Cắt watermark              [Theo chung (Bật) ▾]
  Bỏ dòng chỉ có "..."       [Tắt ▾]
  …
  Riêng truyện này
    "A Mạc Lí" → "A Mạc Lý"                          [Xoá]
    [Loại ▾] [Từ cần thay] [Thay bằng]               [Thêm]
  Kế thừa                                  [Mở Cài đặt]
    Chung      "%" → "phần trăm"             [Ghi đè] [Tắt]
    Nguồn      Cắt "Đọc nhanh tại abc.xyz"            [Tắt]
  Đã tắt cho truyện này
    "km" → "ki lô mét"                            [Bật lại]
  Đã bỏ qua: "k*n"                                [Báo lại]
```

- "Kế thừa" chỉ hiện quy tắc thật sự có tác dụng với truyện. Quy tắc bị cấp cụ thể hơn thay thế thì không hiện.
- "Ghi đè" chỉ có ở "thay từ": tạo quy tắc riêng của truyện cho cùng cụm. Xoá quy tắc riêng thì truyện theo lại cấp trên.
- Tab "Cần xem": ô phạm vi thêm **Mọi truyện**. Phạm vi chọn sẵn giữ như hiện nay.
- Trước khi đổi công tắc chung, hoặc thêm hay xoá quy tắc ở cấp dùng chung (kể cả từ "Cần xem"), app hỏi xác nhận và ghi số truyện áp dụng. Áp dụng cho cả ba cấp Chung, Nguồn và Giọng đọc. Truyện được tính là truyện thuộc cấp đó (với giọng đọc là truyện đang dùng provider đó, kể cả theo mặc định), trừ truyện đã ghi đè hoặc đã tắt.
- Danh sách giọng đọc trong Cài đặt gồm cả provider đã xoá mà còn quy tắc, để xoá được.
- Màn hình so sánh bản đọc phải dùng cùng công tắc và quy tắc với worker, kể cả khi người dùng đang gõ ở cột trái.

## Khi cấu hình đổi

Đổi ở cấp nào cũng quét nền lại các chương có `scan_key` cũ, theo `scheduleTextScan` hiện có. Worker vẫn tự quét chương trước khi đọc, và chốt cấu hình trong cùng snapshot với hash. Đổi cấu hình lúc đang đọc thì chương xong sẽ hiện "lệch". Sửa tay không bị đụng tới: gộp ba bên như hiện nay.

## Module

| File | Việc |
|---|---|
| `core/text/rules.ts` | `RuleSet` thêm cấp chung và công tắc cách đọc; thay từ một lượt |
| `core/text/paragraphs.ts`, `normalize.ts`, `speech.ts` | Nhận công tắc cách đọc qua `autoSpeech`. Nơi khác dùng `splitParagraphs` (đặt tên chương, kiểm nội dung, prompt AI) giữ mặc định |
| `core/library/store.ts` | Migration 14 → 15 |
| `core/library/text-rules.ts` | Tính cấu hình hiệu lực và nguồn gốc từng quy tắc, đọc ghi cấu hình chung |
| `main/api.ts`, `controller.ts` | API cho Cài đặt; lệnh chỉ đọc phải nằm trong `READS` |
| `renderer/src/SettingsScreen.tsx`, `CleanDialog.tsx` | Hai màn hình trên |

`core/text/*` tiếp tục không dùng `node:*`, vì renderer dùng chung.

## Kiểm tra

- Nâng cấp thư viện schema 14 có truyện từ nguồn, từ file, có `rules_off`, có sửa tay: trạng thái audio không đổi, thứ đã tắt vẫn tắt.
- Quy tắc Chung có tác dụng với truyện từ mọi nguồn, truyện từ file và truyện thêm sau đó.
- Cùng một cụm ở cả bốn cấp: thắng đúng thứ tự khi lần lượt xoá từ truyện lên. Cụm chồng nhau và cụm nối tiếp nhau cho đúng kết quả.
- Tắt một cụm ở truyện: không cấp nào còn tác dụng với cụm đó, truyện khác không đổi.
- Mỗi công tắc cách đọc: tắt chỉ làm lệch chương bị ảnh hưởng, bật lại thì khớp. Truyện ghi đè không đổi khi Chung đổi.
- Bản đọc trên màn hình so sánh trùng với bản worker gửi đi, ở mọi tổ hợp công tắc.
- Đo lại thời gian quét truyện 3.649 chương, so với 27 giây đã ghi.
- E2e: đặt quy tắc ở Cài đặt, thấy tác dụng ở hai truyện, ghi đè ở một truyện, tạo audio và kiểm phụ đề của cả hai.

Cập nhật kèm: `README.md`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`.

## Để người làm quyết

Tên hàm và cột, cách lưu công tắc, cách ghép biểu thức cho lượt thay từ, bố cục CSS, chữ trên nút và thông báo, miễn đúng giọng văn hiện có của app.
