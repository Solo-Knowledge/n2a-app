# Giới hạn tốc độ của provider TTS

> 2027-01-02. Người dùng đã duyệt.

## Vì sao

Người dùng muốn tự kiểm soát tốc độ đọc TTS bằng các ô giới hạn, giống giới hạn tải của nguồn truyện (BR-11).

Hiện n2a đọc cố định 2 đoạn cùng lúc và không có giới hạn nào khác. Đo trên Edge (2027-01-02, `vi-VN-HoaiMyNeural`): một đoạn 1.000 ký tự mất khoảng 4 giây, nên 2 đoạn cùng lúc cho tối đa khoảng 30 lượt/phút. Giới hạn lượt gọi chỉ hãm lại được; muốn nhanh hơn phải tăng số đoạn đọc cùng lúc.

## Phạm vi

**Mục tiêu**

- Mỗi provider TTS (Edge và provider người dùng tự thêm) có bộ số riêng: đoạn cùng lúc, lượt/giây, lượt/phút, lượt/giờ.
- Người dùng chưa chỉnh gì thì tốc độ và kết quả giống hệt hiện nay.
- Giới hạn vẫn đúng khi hàng chờ dừng rồi chạy lại, và khi mở lại app.

**Không làm:** số lượt cùng lúc cho nguồn truyện; tự tăng, giảm hoặc đề xuất số; proxy cho TTS; đọc trước chương sau trong lúc ghép; giới hạn cho provider tạo ảnh và văn bản; đổi cách thử lại khi lỗi; đưa giới hạn vào file xuất/nhập cài đặt.

**Hỏng nếu:** gọi vượt con số người dùng đặt; đang chờ giới hạn mà bị tính là lỗi hoặc làm dừng hàng chờ; đổi giới hạn làm mất cache giọng hoặc khiến audio đã tạo bị coi là cũ.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Ô "đoạn cùng lúc" cộng ba ô như nguồn truyện** | Kiểm soát rõ số kết nối đang mở; phải hiểu thêm một ô | **Người dùng chọn** |
| B. Chỉ ba ô, n2a tự mở thêm đoạn cho đủ tốc độ | Giống hệt nguồn truyện; dịch vụ chậm thì số kết nối tự tăng mà người dùng không thấy | |
| C. Chỉ ba ô, giữ cố định 2 đoạn | Dễ làm nhất; không tăng tốc được | |

Người dùng cũng đồng ý chỉ làm cho TTS: tải chương nhanh hơn đọc nhiều lần nên không phải chỗ nghẽn.

## Quy tắc (BR-23)

| Ô | Khoảng cho phép | Mặc định | Để trống |
|---|---|---|---|
| Đoạn cùng lúc | Edge 1–8, provider tự thêm 1–32 | 2 | Không được |
| Lượt/giây | 1–100 | trống | Không giới hạn |
| Lượt/phút | 1–6.000 | trống | Không giới hạn |
| Lượt/giờ | 1–360.000 | trống | Không giới hạn |

- Một **lượt** là một lần gửi một đoạn tới provider. Đoạn lấy từ cache không tính.
- Lượt/giây rải đều: đặt 5 thì hai lượt bắt đầu cách nhau ít nhất 0,2 giây. Lượt/phút và lượt/giờ đếm trong 60 giây và 60 phút bất kỳ, tính từ lúc bắt đầu lượt. Có nhiều ô thì theo ô phải chờ lâu nhất.
- **Thử lại cũng là một lượt và phải theo đủ cả ba ô.** Nguồn truyện chỉ giữ nhịp ô giây khi thử lại; ở đây chặt hơn để con số đặt ra luôn đúng. Khoảng chờ 1, 2, 4 giây của BR-03 giữ nguyên.
- Chạm giới hạn thì chờ, không phải lỗi: không tính vào 4 lần thử, không tính vào bộ đếm dừng hàng chờ, không tính vào hạn 60 giây của một lượt. Tạm dừng, huỷ hay tắt app cắt được ngay lúc đang chờ.
- **Chỉ người dùng đổi số.** Đổi khi đang chạy:
  - Ba ô giới hạn: áp dụng từ lượt kế tiếp; lượt đang chờ nhận số mới trong khoảng 1 giây.
  - Đoạn cùng lúc: áp dụng khi có một đoạn vừa xong. Giảm số thì các đoạn đang chạy vẫn chạy nốt.
- Nghe thử giọng và kiểm tra kết nối không bị chặn và không tính vào giới hạn, vì là một lượt ngắn do người dùng bấm.
- Giới hạn không nằm trong khoá cache và không ảnh hưởng tới lý do "audio cũ".

## Giao diện

Cài đặt, mục provider TTS: ngay dưới mỗi provider là một hàng ô, cùng kiểu với hàng giới hạn của nguồn truyện.

```
Edge
[ 2 ] đoạn cùng lúc  [Không giới hạn] lượt/giây  [Không giới hạn] lượt/phút  [Không giới hạn] lượt/giờ   (Lưu) (Về mặc định)
Tăng "đoạn cùng lúc" để đọc nhanh hơn, nhưng dễ bị dịch vụ chặn hơn. Ba ô còn lại dùng để hãm lại.
```

- Số sai thì báo ngay dưới ô và khoá nút **Lưu**. **Về mặc định** bị khoá khi đang ở mặc định.
- Khi hàng chờ phải chờ giới hạn hơn 1 giây, chương đang làm hiện "Đã đạt giới hạn của <tên provider>, tiếp tục lúc …". Dòng này mất khi có lượt được gửi đi.

## Cấu hình và lịch sử lượt gọi

`config.json` của người dùng, khoá trên cùng `ttsLimits`, chỉ chứa ô người dùng đã đặt khác mặc định:

```json
"ttsLimits": {
  "edge": { "parallel": 4, "perMinute": 40 }
}
```

- Ô thiếu, sai kiểu hoặc ngoài khoảng thì dùng mặc định của ô đó, không làm hỏng việc tạo audio. Ghi giá trị sai thì báo `InputError` và không ghi gì.
- Xoá provider thì xoá mục của nó trong `ttsLimits` (cùng một lần ghi). Lịch sử của nó tự hết sau 60 phút, vì chỉ worker ghi file đó.
- Lịch sử: `tts-history.json` trong thư mục cấu hình, giữ **thời điểm** bắt đầu các lượt trong 60 phút gần nhất theo id provider, không có nội dung. Cần file này vì tiến trình worker kết thúc khi hết hàng chờ. Ghi tối đa mỗi giây một lần và khi worker dừng. File hỏng hoặc thiếu thì coi như chưa gọi lượt nào. Thời điểm ở tương lai (đồng hồ bị chỉnh lùi) bị bỏ qua.

## Cách làm

- `core/providers/limits.ts` (mới, thuần, giao diện dùng được) giữ kiểu và hằng số; `core/providers/limits-config.ts` (mới) đọc, kiểm và ghi `ttsLimits`, theo mẫu `providers/pauses.ts`. Kiểu dữ liệu, trị số tối đa và hàm tính `nextCallAt` dùng lại của `core/sources/limits.ts`.
- `core/providers/rate-gate.ts` (mới): cổng chung cho mọi lượt của worker. `wait(providerId, signal, onWait)` cho qua theo thứ tự đến, ghi lượt ngay lúc cho qua, và đọc lại cấu hình mỗi giây khi đang chờ. Đồng hồ và hàm ngủ truyền vào được để test.
- `core/limiter.ts`: nhận thêm hàm trả về số lượt; khi một việc xong thì cho chạy thêm tới đủ số hiện tại. Cách dùng với số cố định giữ nguyên.
- `core/pipeline.ts`: `concurrency` nhận số hoặc hàm; thêm tuỳ chọn `beforeCall(signal)`, gọi trước **mỗi** lần `synthesize`, sau khoảng chờ thử lại.
- `core/library/worker.ts`: nối hai phần trên theo `eff.provider`, và phát sự kiện chờ giới hạn.
- `main/api.ts`, `controller.ts`, `shared/ipc.ts`: lệnh đọc, lưu, về mặc định và trạng thái chờ. `SettingsScreen.tsx`: hàng ô.
- Tài liệu: BR-23 và Bước 7 trong `nghiep-vu.md`, `thiet-ke-he-thong.md`, `AGENTS.md`.

Không đổi schema thư viện.

## Kiểm tra

- Mặc định: pipeline gọi provider giống hiện nay, tối đa 2 đoạn cùng lúc.
- Với đồng hồ giả: từng ô, nhiều ô cùng lúc, thử lại có tính lượt, nhiều đoạn cùng chờ không vượt số.
- Tăng và giảm "đoạn cùng lúc" giữa chương; đổi giới hạn khi đang chờ.
- Tạm dừng khi đang chờ thì dừng ngay, chương về `cho`; chờ lâu không làm dừng hàng chờ.
- Chạy lại worker thì vẫn nhớ các lượt trong phút và giờ gần nhất; file lịch sử hỏng vẫn chạy.
- Cấu hình sai từng ô; xoá provider xoá mục; đổi giới hạn không đổi khoá cache.
- E2e với provider giả: đặt số, lưu, mở lại app, thấy dòng chờ, về mặc định.

## Rủi ro đã biết

Edge trả 429 ở 11/35 lượt khi đo ngày 2027-01-02, dù gọi chủ yếu từng lượt một. Hai đoạn liên tiếp hỏng đủ 4 lần thì hàng chờ dừng. Chưa đo mức trên 2 đoạn cùng lúc với Edge: tăng số này có thể làm hàng chờ dừng thường hơn. Cải thiện cách thử lại 429 là việc riêng, nên làm ngay sau.
