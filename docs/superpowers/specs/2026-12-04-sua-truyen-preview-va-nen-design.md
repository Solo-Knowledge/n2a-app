> Giai đoạn 5 (2026-12-13): phần nền video (ô "Nền video", ô "Dùng thumbnail làm nền video", `backgroundFromThumbnail`, cột `bg_*`) đã bỏ; chỉ phần preview thumbnail và chặn file không phải ảnh còn đúng.

# Popup sửa truyện: preview ảnh và nhớ lựa chọn nền video

Ngày: 2026-12-04 · Sửa [StoryDialog.tsx](../../../src/renderer/src/StoryDialog.tsx). Thiết kế ngắn (thay đổi nhỏ).

## Ý định

Người dùng ghi nhận hai lỗi ở popup "Sửa truyện":
1. Không thấy ảnh thumbnail và nền video, nên không biết mình đang có gì hay vừa chọn gì.
2. Chọn "Dùng thumbnail làm nền video", lưu, mở lại thì ô bị bỏ chọn.

Lỗi 3 trong cùng ghi nhận (cỡ chữ, sidebar khi toàn màn hình) **không thuộc thiết kế này**: người dùng muốn thảo luận kỹ sau khi sửa xong hai lỗi này.

## Nguyên nhân (đã đọc code)

- Form chỉ hiện ảnh khi vừa tạo bìa bằng AI (`aiThumb`). Thumbnail đang lưu có sẵn lệnh `thumbnail(slug)` và component `Thumb`, nhưng popup không dùng. Nền video (`bg_file`) chưa có lệnh nào trả ảnh về renderer.
- `bgFromThumb` khởi tạo `useState(false)` (dòng 77), không đọc `backgroundFromThumbnail`. DB đã lưu đúng (`bg_from_thumbnail`), `storyView` đã trả về, nhưng kiểu `StoryForEdit` không có trường này.

## Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Popup sửa truyện hiện preview thumbnail và nền video; chọn hoặc kéo thả file mới thì preview đổi ngay, trước khi Lưu.
- Ô "Dùng thumbnail làm nền video" mở lại đúng trạng thái đã lưu.

**Không làm**
- Không đổi cách lưu, DB, CLI, hay quy tắc nền đi theo thumbnail trong `library.ts`.
- Không sửa popup "Thêm truyện" ngoài phần preview ảnh vừa chọn (dùng chung form nên được hưởng luôn).
- Không đụng cỡ chữ hay sidebar (lỗi 3).

**Phản mục tiêu:** mỗi lần bấm Lưu mà không đổi gì về nền thì các chương đã có video bị đánh dấu "cũ (lệch)" oan.

## Các phương án đã cân nhắc

- **Preview:** (A) chỉ hiện ảnh đã lưu; (B) hiện cả ảnh vừa chọn trước khi Lưu. **Đã chọn B**: không thấy ảnh vừa chọn thì khó biết đã chọn đúng chưa, mà chi phí thêm nhỏ (mã đọc file thành data URL đã có ở `generateCovers`).
- **Nhớ ô nền:** chỉ có một cách hợp lý, nạp trạng thái đã lưu. Điểm cần cẩn thận ở bên dưới.

## Thiết kế

**Lấy ảnh (main process, [api.ts](../../../src/main/api.ts))**
- Thêm một lệnh đọc ảnh nền của truyện, trả data URL hoặc `null` nếu thiếu file (giống `thumbnail`). Cũng đăng ký là lệnh chỉ đọc ở `READS` trong [controller.ts](../../../src/main/controller.ts) và cầu nối renderer.
- Thêm một lệnh đọc một file ảnh theo đường dẫn người dùng vừa chọn, trả data URL (renderer có CSP chỉ cho ảnh `data:`). Từ chối file không phải đuôi ảnh đã hỗ trợ.

**Popup ([StoryDialog.tsx](../../../src/renderer/src/StoryDialog.tsx))**
- Dưới ô Thumbnail: ảnh đang áp dụng, theo thứ tự ưu tiên: file vừa chọn, ảnh AI vừa chọn, thumbnail đang lưu (khi sửa).
- Dưới ô Nền video: ảnh nền theo thứ tự ưu tiên: file nền vừa chọn; nếu ô "dùng thumbnail làm nền" đang chọn thì chính ảnh thumbnail hiện hành (kể cả vừa đổi); nền đang lưu. Khi thêm truyện mà không chọn nền thì giống thumbnail, như dòng ghi chú hiện có.
- Dùng cùng một kiểu hiển thị cho cả hai (khung 16:9, `.thumb`), thay cho `cover-preview` rộng cố định 200px của ảnh AI.
- Thêm `backgroundFromThumbnail: boolean` vào `StoryForEdit`; khởi tạo `bgFromThumb` từ đó.
- Chỉ gửi `backgroundFromThumbnail: true` khi ô vừa được chọn mới so với trạng thái đã lưu, **hoặc** khi ô đang chọn và người dùng đổi thumbnail trong lần sửa này. Trường hợp sau cần vì `library.ts` chỉ cho nền đi theo thumbnail mới khi truyện chưa có video; gửi rõ `true` làm kết quả khớp với preview (nền = thumbnail mới) và hộp xác nhận báo các chương bị lệch. Giữ nguyên ô và thumbnail thì không gửi. Cũng chỉ truyền `background: true` cho bước xem trước chương bị lệch trong trường hợp đó, kể cả khi đã chọn file nền mới.
- Chọn file nền mới vẫn tự bỏ chọn ô, như hiện nay. Bỏ chọn ô khi đã lưu "theo thumbnail" và không chọn file nền: giữ nguyên ảnh nền hiện có (không gửi gì), vì back end không có thao tác "tách nền khỏi thumbnail".

**Chặn file không phải ảnh (phương án A)**
- Ở renderer, mọi đường nhận đường dẫn vào ô ảnh (kéo thả, nút "Chọn ảnh…" kể cả khi người dùng bỏ bộ lọc hộp thoại) đều qua hàm thuần `isImagePath` (chỉ kiểm đuôi jpg, jpeg, png, gif). Sai đuôi thì giữ nguyên giá trị cũ của ô và báo "Chỉ nhận ảnh JPG, PNG hoặc GIF.". Khi đã chọn một đường dẫn mà chưa có dữ liệu ảnh hoặc đọc lỗi, preview để trống, không rơi về ảnh đã lưu.
- Không chọn kiểm nội dung (đọc đầu file tìm chữ ký ảnh) ở renderer vì phải thêm một lệnh main và một lượt đọc file mà không đổi kết quả cuối: file giả đuôi (ví dụ văn bản đổi tên thành `.png`) vẫn bị chặn ở `imageData`/preview (preview trống) và ở bước Lưu của core.

**Kiểm thử**
- Test cho logic trạng thái ô nền và việc chỉ gửi khi đổi (tách thành hàm thuần nếu cần, theo kiểu `view.test.ts`).
- Test cho hai lệnh đọc ảnh mới (có file, thiếu file, sai đuôi).
- Chạy app thật để xem preview khi sửa và thêm truyện, rồi lưu và mở lại ô nền.

## Việc để người xây quyết

- Tên lệnh, chỗ đặt preview trong form, kiểu hàm thuần; mọi chi tiết CSS nhỏ.
- Có thể gộp hai lệnh đọc ảnh thành một nếu tiện, miễn giữ hai hành vi trên.
