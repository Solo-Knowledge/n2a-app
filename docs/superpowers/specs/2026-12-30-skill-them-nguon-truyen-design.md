# Skill thêm nguồn truyện

> 2026-12-30. Người dùng đã duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.

## Vì sao

n2a đã thêm hai nguồn (webnovel.vn, truyenhh.com). Hai lần đi qua gần như cùng các bước, nhưng các bước đó chỉ nằm trong phiên chat, spec và plan cũ. Người dùng muốn một quy trình chung để dùng lại; vấn đề riêng của từng trang phát sinh khi triển khai thì xử lý sau.

## Mục tiêu

- Gõ `/them-nguon-truyen <địa chỉ>` (hoặc nhờ thêm nguồn bằng lời) là agent làm theo cùng một quy trình.
- Quy trình ngắn, chung cho mọi trang, trỏ tới code đang có làm mẫu.

**Không làm:** script tạo khung code; tài liệu riêng trong `docs/`; sửa code app; quy tắc cho từng kiểu trang cụ thể.

**Hỏng nếu:** skill dài thành sổ tay liệt kê mọi trường hợp riêng, hoặc chép lại code và selector nên nhanh cũ.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Skill trong repo** | Gọi được bằng lệnh, có danh sách bước; chủ yếu cho Claude Code | **Người dùng chọn** |
| B. Tài liệu trong `docs/` | Ai cũng đọc được; không có lệnh gọi, dễ sót bước | |
| C. Skill kèm script tạo khung | Bớt gõ lặp; phải bảo trì khung khi mới có hai nguồn với HTML khác hẳn nhau | |

## Các bước trong skill (người dùng đã duyệt danh sách)

| Bước | Làm gì | Xong khi |
|---|---|---|
| 1. Khảo sát ngắn | Đọc `robots.txt`, trang chủ, tìm kiếm, trang truyện, mục lục, vài chương. User-agent `n2a/<phiên bản>`, nghỉ 2 giây giữa hai lượt | Biết mỗi hàm của `Source` đọc từ trang nào, phần tử nào |
| 2. Thiết kế ngắn | Spec theo khuôn spec truyenhh.com, trọng tâm là bảng "hàm, trang, đọc từ đâu" | Người dùng duyệt |
| 3. Trang mẫu | `scripts/capture-fixtures-<tên>.mjs`, lưu vào `src/core/sources/fixtures/<id>/` | Đã kiểm không còn nội dung truyện thật |
| 4. Module nguồn | `src/core/sources/<id>.ts` và test, viết test trước | Test qua |
| 5. Đăng ký | `SOURCES` trong `index.ts` với biến `N2A_SOURCE_BASE_<TÊN>`; `index.test.ts`; test mạng; server giả, flow e2e và danh sách trong `run-all.mjs`; `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md` | Flow e2e của nguồn qua |
| 6. Kiểm và PR | `npm run check`, toàn bộ e2e, test mạng, mở PR, người dùng nghe thử một chương | Các lệnh qua, PR đã mở |
| 7. Việc để sau | Ghi vấn đề riêng của trang vào `docs/ROADMAP.md` | Không còn vấn đề nào chỉ nằm trong chat |

Giữa bước 2 và 3, skill dùng `superpowers:writing-plans` và để người dùng chọn cách chạy plan như hiện nay *(quyết định của Claude)*. Skill không tự lặp lại nội dung của các skill đó.

## Khi gặp vấn đề

- **Dừng hỏi người dùng** chỉ khi: cần duyệt thiết kế; trang chặn n2a; hoặc `robots.txt` cấm phần cần dùng. Push và mở PR vẫn hỏi như thường lệ.
- **Còn lại thì ghi vào bước 7 rồi làm tiếp:** ví dụ watermark, chữ bị che, kiểu chương khoá chưa gặp. Bộ cắt watermark có sẵn chỉ bật cho nguồn nằm trong `CUT_SOURCES` (`src/core/library/text-rules.ts`), skill nhắc một dòng về chỗ này *(quyết định của Claude)*.

## Giới hạn luôn giữ

Lấy từ `docs/ROADMAP.md`, skill chỉ nhắc ngắn:

- Không commit nội dung truyện thật.
- User-agent trung thực; không lách chặn bot, không vượt chương khoá.
- `ignoreRobots` không dùng cho nguồn mới nếu người dùng chưa đồng ý riêng cho nguồn đó.
- Thiếu phần tử bắt buộc thì báo `SourceLayoutChanged`, không trả danh sách hay chương rỗng.
- E2e không gọi trang thật.

## Thay đổi trong repo

- Thêm `.claude/skills/them-nguon-truyen/SKILL.md`, khoảng một trang. Viết bằng tiếng Anh như skill đang có trong repo, tên bằng tiếng Việt để dễ gõ *(quyết định của Claude)*.
- Thêm một dòng trong `AGENTS.md`, mục "Story sources", trỏ tới skill.

## Kiểm

- Mọi đường dẫn, tên hàm và lệnh nhắc trong skill đều có thật trong repo.
- Cho một agent mới, chỉ có skill và repo, nêu các việc sẽ làm với một địa chỉ giả định, không gọi mạng và không sửa file. Đạt khi agent nêu đủ 7 bước, đủ các file ở bước 5, và dừng hỏi đúng chỗ.
- Lần dùng thật đầu tiên là khi người dùng thêm nguồn thứ ba.
