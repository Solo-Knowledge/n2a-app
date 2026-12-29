# Khoảng nghỉ trong audio (làm sạch văn bản, đợt 2)

> 2026-12-29. Người dùng đã duyệt.
> Nối tiếp [Làm sạch văn bản](2026-12-29-lam-sach-van-ban-design.md).

## Vì sao

Người dùng thấy khoảng chờ trong audio quá dài. Đo trên 88 lượt đọc Edge và 5 chương thật (2026-12-29, giọng `vi-VN-HoaiMyNeural`), khoảng lặng chiếm 25–28% mỗi chương:

| Vị trí | Khoảng lặng thường gặp | Do đâu |
|---|---|---|
| Dấu phẩy | 0,24–0,30 giây | Edge |
| Hết câu, hết đoạn | 0,75–1,1 giây, hai chỗ gần như nhau | Edge |
| Chỗ nối hai lượt gửi | khoảng 1,6 giây | Edge nghỉ 0,8 giây ở cuối, app chèn 0,6 giây, lượt sau trễ 0,14 giây |
| Tiêu đề, ngắt cảnh | 2,2–3,1 giây | Như trên, app chèn 1,5 giây |

Edge không cho chỉnh khoảng nghỉ. Người dùng đã nghe ba bản rút ngắn cùng một đoạn và chọn bản **Vừa**.

## Phạm vi

**Mục tiêu**

- Chương mới đọc bằng Edge nghe như bản Vừa mà không phải chỉnh gì.
- Chỉnh được ba mức nghỉ cho từng provider TTS.
- Phụ đề vẫn khớp tiếng.

**Không làm:** kéo dài khoảng nghỉ của giọng đọc; đổi chỗ nghỉ ở dấu phẩy; mức nghỉ riêng cho từng truyện hoặc từng giọng; đưa mục này vào file xuất/nhập cài đặt; đổi khoảng lặng giữa các chương trong video ghép; tự tạo lại audio cũ.

**Hỏng nếu:** mất âm đầu hoặc âm cuối của lời đọc; có tiếng "tách" ở chỗ cắt; phụ đề lệch tiếng; phải gọi lại provider chỉ vì đổi mức nghỉ.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Rút khoảng lặng lúc ghép chương** | Dùng được với mọi provider, không gọi lại dịch vụ. Phải dời mốc phụ đề | **Người dùng chọn** |
| B. Yêu cầu provider nghỉ ngắn hơn | Cách app gọi Edge chỉ có tốc độ, âm lượng, cao độ | |
| C. Đổi dấu chấm thành dấu phẩy | Dễ làm, nhưng giọng không hạ ở cuối câu và phải đọc lại hết | |

## Quy tắc

### Ba mức

| Mức | Edge mặc định | Áp dụng ở |
|---|---|---|
| Hết câu | 0,45 giây | Giữa hai câu trong cùng một đoạn |
| Hết đoạn | 0,65 giây | Giữa hai đoạn, kể cả khi rơi vào chỗ nối lượt |
| Ngắt cảnh | 1,2 giây | Sau tiêu đề và ở dòng ngắt cảnh |

Mỗi mức từ 0,1 đến 3 giây. Mỗi provider ở một trong hai chế độ: **Rút ngắn** theo ba mức, hoặc **Giữ nguyên như provider đọc**. Edge mặc định rút ngắn. Provider người dùng tự thêm mặc định giữ nguyên.

Chế độ giữ nguyên cho kết quả **giống hệt cách ghép hiện nay**, kể cả 0,6 và 1,5 giây app chèn.

### Tìm chỗ nghỉ

Làm trên PCM 24 kHz mono đã giải nén, không đụng tới file trong cache:

- Chia ô 10 ms, tính độ to trung bình (RMS). Ô dưới -45 dBFS là im. Im liên tục từ 0,12 giây là một chỗ nghỉ.
- Provider có tiếng nền thì không có ô nào dưới ngưỡng, nên âm thanh được giữ nguyên.
- Lượt đọc không có tiếng ở đâu cả (provider giả trong test, file lạ) thì giữ nguyên, kể cả khoảng app chèn sau nó.

### Phân loại

- **Trong một lượt, có mốc câu dùng được** (Edge): chỗ nghỉ cách ranh giới hai câu không quá 0,35 giây là hết câu, hoặc hết đoạn nếu câu trước là câu cuối của một đoạn. Còn lại giữ nguyên, vì là dấu phẩy.
- **Trong một lượt, không có mốc câu** hoặc mốc không khớp văn bản: mọi chỗ nghỉ dùng mức hết câu. Dấu phẩy thường ngắn hơn mức này nên không đổi.
- **Chỗ nối lượt:** phần im cuối lượt trước, phần app chèn và phần im đầu lượt sau được tính là **một** chỗ nghỉ. Mức của nó theo nội dung: ngắt cảnh, hết đoạn, hoặc hết câu khi một đoạn dài bị chia ở cuối câu. Đoạn bị chia giữa câu thì giữ nguyên.
- Phần im trước lời đọc đầu tiên giữ nguyên. Phần im sau lời đọc cuối cùng rút theo mức của chỗ đó.

### Rút ngắn

- Chỗ nghỉ dài hơn mức thì rút về đúng mức. Chỗ nghỉ ngắn hơn mức thì giữ nguyên, không kéo dài.
- Cắt phần giữa, giữ khoảng 60% ở đầu và 40% ở cuối, làm mượt 5 ms mỗi bên mối nối. Tiếng nói không bao giờ bị cắt, chỉ các ô đã xác định là im.
- Mốc phụ đề được dời theo đúng lượng đã cắt trước nó. Mốc nằm trong phần bị cắt thì về chỗ cắt.

## Cấu hình

Lưu trong `config.json` của người dùng, khoá trên cùng `pauses`, theo id provider:

```json
"pauses": {
  "edge": { "sentence": 450, "paragraph": 650, "scene": 1200 },
  "c-ab12cd": null
}
```

- Đơn vị mili giây. `null` là giữ nguyên. Không có mục của provider thì dùng mặc định. Mục sai kiểu hoặc ngoài khoảng cũng coi như không có, không làm hỏng việc tạo audio.
- Đọc và ghi qua `user-config.ts`, chỉ đụng khoá `pauses`. Xoá provider thì xoá mục của nó.
- Worker đọc lại cấu hình ở đầu mỗi chương, nên mức mới áp dụng từ chương kế tiếp.

## Audio đã tạo

Đổi mức nghỉ **không** làm chương thành "lệch" và **không** làm mất cache giọng. Chương tạo từ đó về sau dùng mức mới. Chương cũ muốn đổi thì chọn trong danh sách rồi bấm Tạo audio: còn cache giọng thì chỉ ghép lại, hết cache thì phải đọc lại từ đầu.

## Giao diện

Trong Cài đặt > Provider, mỗi provider TTS (gồm Edge) có nút **Khoảng nghỉ** mở hộp thoại:

```
┌ Khoảng nghỉ · Edge ─────────────────────────────┐
│ (•) Rút ngắn   ( ) Giữ nguyên như provider đọc   │
│                                                  │
│   Hết câu     [ 0,45 ] giây                      │
│   Hết đoạn    [ 0,65 ] giây                      │
│   Ngắt cảnh   [ 1,2  ] giây                      │
│                                                  │
│ Chỉ rút ngắn chỗ nghỉ dài hơn mức này. Áp dụng   │
│ cho chương tạo từ bây giờ, audio cũ giữ nguyên.  │
│                                                  │
│ [Về mặc định]                    [Huỷ]  [Lưu]    │
└──────────────────────────────────────────────────┘
```

- Ô nhập nhận cả dấu phẩy và dấu chấm thập phân.
- Bật "Rút ngắn" lần đầu cho provider tự thêm thì điền sẵn ba mức của Edge. Hộp thoại nói rõ provider này không gửi mốc câu nên trong mỗi lượt chỉ dùng mức hết câu.

## Module

| File | Việc |
|---|---|
| `core/media/pauses.ts` | Tìm chỗ nghỉ, rút ngắn, bảng dời mốc. Thuần, chạy trên mẫu PCM |
| `core/providers/pauses.ts` | Đọc, ghi, mặc định và kiểm giá trị của `pauses` |
| `core/pipeline.ts`, `core/media/ffmpeg.ts` | Áp dụng lúc ghép, đưa mốc đã dời cho phụ đề |
| `core/text/chunker.ts` | Cho biết trong mỗi lượt đoạn nào kết thúc ở đâu |
| `core/library/worker.ts` | Lấy mức nghỉ của provider cho từng chương |
| `renderer/src/PauseDialog.tsx` | Hộp thoại |

Văn bản và cách chia lượt của chunker không đổi, nên `CHUNKER_VERSION` giữ nguyên và cache cũ dùng tiếp được.

## Kiểm tra

- PCM dựng sẵn (âm và khoảng im có độ dài biết trước) cho từng loại chỗ nghỉ, gồm nối lượt, tiêu đề, dòng ngắt cảnh, hai dòng ngắt cảnh liền nhau, đoạn dài bị chia.
- Ngoài phần im bị cắt và 5 ms làm mượt, mọi mẫu âm thanh giữ nguyên từng giá trị.
- Chế độ giữ nguyên: PCM và phụ đề giống hệt bản trước khi có tính năng này.
- Âm thanh có tiếng nền liên tục: không đổi.
- Phụ đề: mốc câu sau khi rút vẫn trùng chỗ tiếng bắt đầu; câu không chồng nhau, không vượt độ dài audio.
- Đổi mức rồi tạo lại khi còn cache: provider không bị gọi lần nào, trạng thái chương khác không đổi.
- `config.json` có mục hỏng hoặc khoá lạ: tạo audio bình thường, lần ghi sau không làm mất khoá khác.
- E2e: đổi mức trong hộp thoại, tạo lại một chương, audio ngắn hơn.
- Kiểm tay trên một chương Edge thật: kết quả nghe như bản Vừa đã chọn, cả ở tốc độ 1.0 và 1.5, và nghe riêng một chỗ ngắt cảnh vì đoạn nghe thử chưa có.

## Điều cần biết trước

- Trên chương 3 *Chiến Thần Bất Bại* (11 phút 56), bản Vừa ngắn đi khoảng 1 phút 6 giây.
- Mức ngắt cảnh 1,2 giây là đề xuất, người dùng chưa nghe thử.
- Ngưỡng -45 dBFS và 0,12 giây mới thử với giọng Hoài My. Giọng khác có thể cần chỉnh lại trong code.

## Để người làm quyết

Cách đọc PCM theo từng phần để đỡ tốn bộ nhớ, tên hàm, cách truyền ranh giới đoạn từ chunker miễn không đổi văn bản lượt gửi, bố cục CSS và câu chữ thông báo.
