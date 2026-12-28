# Bản gửi TTS: chuẩn hoá, so sánh và sửa tay

> 2026-12-28. Người dùng đã xem demo và duyệt hướng làm trong phiên làm việc.

## Vì sao

Audio có chỗ dừng rất lâu mà nguyên nhân nằm ở nội dung: dòng chỉ có `...` bị coi là ngắt cảnh, dòng kết thúc bằng `:` bị thêm dấu chấm (`:.`, Edge nghỉ 1,1 giây thay vì 0,3 giây). Chuẩn hoá tự động sửa được phần lớn, nhưng người dùng cần **thấy** văn bản thật sự gửi đi và **sửa tay** chỗ quy tắc chung làm chưa hợp.

## Mục tiêu

- Xem văn bản gốc và bản gửi TTS cạnh nhau, đủ cả chương, đánh dấu dòng bị xoá, sửa, thêm như git diff.
- Sửa được cả hai bên. Sửa bên gốc thì phần đó được chuẩn hoá lại, chỗ sửa tay ở nơi khác giữ nguyên.
- Audio luôn được tạo từ đúng bản đang thấy ở bên phải.

**Không làm lần này:** cắt lặng ở hai đầu lượt đọc, cấu hình khoảng nghỉ theo provider, đổi cách nghỉ của `————`, bỏ quy tắc "dòng đầu là tiêu đề".

**Hỏng nếu:** mất chỗ sửa tay mà không báo; đọc nội dung cũ sau khi chương được thay bằng nội dung khác hẳn; hai bên lệch hàng.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| Chỉ sửa văn bản gốc, bên phải chỉ xem | Đơn giản, nhưng không giữ được chỗ ngắt mà quy tắc sẽ nối lại | |
| Lưu cả bản đọc, thay hẳn bản tự động | Sửa bản gốc sau đó thì bản đọc cũ đi mà không biết | |
| **Lưu bản đọc sửa tay kèm bản tự động lúc sửa, gộp ba bên** | Phức tạp hơn, đổi schema | **Chọn** |

## Dữ liệu

Schema 13 (12 → 13):

- `chapter_speech(chapter_id PK → chapters ON DELETE CASCADE, base, text)`: `base` = bản chuẩn hoá tự động lúc lưu, `text` = bản sau khi sửa tay. Mỗi dòng là một đoạn. Chỉ có hàng khi bản sửa tay khác bản tự động.
- `chapters.speech_hash`: hash của (`base`, `text`), `NULL` = không sửa tay.

**Hash nội dung** của chương = `text_hash` khi không sửa tay, ngược lại là hash của (`text_hash`, `speech_hash`). Nó thay `text_hash` ở `audio_text_hash` và `work_text_hash`, nên sửa bản đọc làm audio "lệch: nội dung", và bỏ hết sửa tay thì audio cũ lại khớp.

## Quy tắc

1. Bản tự động = dọn văn bản → tách đoạn → `normalizeForSpeech` → thêm dấu chấm cho đoạn thiếu dấu kết câu.
2. Bản đọc của chương có sửa tay = gộp ba bên (`base`, `text`, bản tự động của văn bản gốc **hiện tại**), tính lúc mở màn hình và lúc tạo audio. Đồng bộ từ nguồn hay upload file không phải biết tới bản sửa tay.
3. Trong bản sửa tay mỗi dòng là một đoạn, đúng như đang thấy: không nối dòng, không bỏ `...`. Dòng chỉ có ký hiệu là ngắt cảnh.
4. Hai bên cùng đổi một đoạn là **xung đột**. Giữ bản sửa tay nếu đoạn mới còn giống ít nhất một nửa số từ; nếu không thì dùng bản mới (chương đã bị thay nội dung). Màn hình hiện từng xung đột với hai nút "Giữ bản sửa tay" và "Dùng bản mới".
5. Lưu đặt `base` = bản tự động hiện tại, tức mọi xung đột được chốt theo bản đang hiện.
6. Lưu kèm một dấu phiên bản. Chương bị nơi khác đổi trong lúc đang sửa thì từ chối lưu, không ghi đè.

## Giao diện

Nút "So sánh và sửa bản đọc" trong ngăn chương mở hộp thoại toàn khung, hai cột CodeMirror (`@codemirror/merge`):

- So theo dòng trước, trong cặp dòng bị sửa mới so theo từ. Bên thiếu dòng là vùng gạch chéo.
- Số dòng bên phải là số dòng của bản gốc; dòng thêm riêng là `+`. Dòng sửa tay có số màu vàng.
- Hai cột số rộng bằng nhau, vì khác bề rộng thì cùng một dòng xuống hàng khác nhau và lệch hàng.
- Trình soạn thảo nằm trong shadow root: CSP của renderer cấm thẻ `<style>` nội tuyến và phải giữ nguyên.

## Module

| File | Việc |
|---|---|
| `core/text/speech.ts` | Bản tự động, gộp ba bên, đếm chỗ sửa tay. Thuần, renderer dùng chung |
| `core/text/lcs.ts` | Khớp dòng giữa hai danh sách |
| `core/library/library.ts` | `chapterReading`, `saveReading`, `contentHash` |
| `renderer/src/line-diff.ts`, `speech-merge.ts`, `SpeechEditor.tsx` | So dòng, trình soạn thảo, hộp thoại |

## Giới hạn đã biết

Sửa bên phải chỉ đọc lại các lượt gửi bị ảnh hưởng. Sửa văn bản gốc thì cả chương được đọc lại, như trước nay (cache giọng chia theo hash của văn bản gốc).
