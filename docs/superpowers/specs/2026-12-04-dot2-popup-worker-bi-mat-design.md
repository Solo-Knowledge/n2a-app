# Đợt 2 sau review: popup sửa truyện, độ bền worker, lộ bí mật

Ngày 2026-12-04. Nguồn: `docs/reviews/2026-12-04-review-tong-hop.md` (HEAD `67c99ef`/`d902bd7`). Kế hoạch triển khai: `docs/superpowers/plans/2026-12-04-dot2-popup-worker-bi-mat.md`.

Tài liệu này là kết quả brainstorming không có người trả lời: mọi điểm cần chọn đều do người viết quyết theo khuyến nghị tốt nhất và ghi rõ là "quyết định của người viết". Điểm thật sự cần chủ dự án xác nhận nằm ở mục 9.

## 1. Mục đích

Đợt 1 xử lý mất dữ liệu (FT-08/CB-01/CB-02) và hạ tầng test. Đợt 2 gom ba nhóm lỗi còn lại mà người dùng thật sẽ gặp:

- **C. Popup sửa truyện**: thả `.txt` vào ô ảnh vô tình thêm chương và có thể chạy TTS; ô "Dùng thumbnail làm nền" cho kết quả khác điều người dùng thấy; vài lỗi nhỏ của form.
- **D. Độ bền worker**: worker lỗi thì UI im lặng và app fork lại mỗi 4 giây vô hạn; cấu hình `maxChunkChars <= 0` làm chunker treo vĩnh viễn; vài lỗi vòng đời app.
- **E. Lộ bí mật**: mật khẩu trong `baseUrl` và key lọt vào thông báo lỗi, vào `library.db`; file xuất mang theo bí mật nằm trong `baseUrl`/`extra`.

Lý do làm cùng đợt: cả ba đều là "đường lỗi" của code Dec-3/Dec-4 đang chạy, mỗi mục nhỏ, không đụng nhau về file ngoại trừ `library.ts` (chỉ nhóm C, đã được chủ dự án đồng ý).

## 2. Xác minh từng phát hiện bằng code (HEAD `d902bd7`)

Ký hiệu: ĐÚNG = còn đúng như review; ĐÚNG-LỆCH = đúng nhưng review mô tả chưa đủ/chưa chuẩn; SAI = sai; ĐÃ SỬA = code hiện không còn lỗi.

| ID | Kết luận | Bằng chứng đọc code |
|---|---|---|
| SD-01 / UX-03 | ĐÚNG-LỆCH | `StoryDialog.tsx:65` gọi `preventDefault` nhưng không `stopPropagation`. `<Modal>` (`ui.tsx:112`) không chặn sự kiện kéo thả và `StoryDialog` được render bên trong `<main onDrop>` của `StoryScreen.tsx:206`, nên sự kiện nổi lên `StoryScreen.tsx:110-117`. Lệch so với review: không chỉ ô ảnh, thả `.txt` vào BẤT KỲ chỗ nào trong popup đều thêm chương. Thả ảnh vào ô ảnh còn bắn thêm toast "Chỉ thêm được file .txt." (nhánh `else` ở dòng 116). |
| SD-02 | ĐÚNG | `library.ts:653`: `follow = p.backgroundFromThumbnail \|\| (thumbChanged && s.bg_from_thumbnail && !hasVideo && p.background === undefined)`. Dialog gửi `undefined` khi bỏ tick (`view.ts:247`), `api.ts:241` cũng đổi `false` thành `undefined`, nên core không phân biệt được "bỏ tick" với "không đụng". Truyện có video: bỏ tick không đổi gì trong DB (`bg_from_thumbnail` vẫn 1), UI không báo gì. |
| SD-03 | ĐÚNG | `StoryDialog.tsx:234` dùng `thumbChanged: thumb !== undefined`. Core (`library.ts:628-634`) cũng đặt `thumbChanged = true` khi đổi tên truyện có `thumbnail_auto`. Truyện có video, ô đang tick: dialog gửi `undefined`, nền không bám thumbnail vẽ lại, preview cũng sai. Sửa chỉ cần ở dialog/view; core đã đúng (xem 4.1). |
| SD-04 | ĐÚNG | `library.ts:501-506,512`: `addStory` đặt `bg_from_thumbnail = 1` khi không chọn nền, dialog dựng ô tick từ `story.backgroundFromThumbnail`. Đổi thumbnail trên truyện có video với ô tick làm mọi chương có video bị lệch. Có hộp xác nhận nhưng chữ không nói nguyên nhân. |
| SD-05 | ĐÚNG | `api.ts:207-216`: chỉ kiểm đuôi, `dataUrlOf` (`api.ts:39`) đọc cả file vào RAM. |
| SD-06 | ĐÚNG | `StoryDialog.tsx:282,285`: `key={`t:${thumbShown}`}`, `thumbShown` là data URL hàng MB. |
| SD-07 | ĐÚNG | `ui.tsx:95` Esc gọi `onClose` bất kể `busy`; nút Huỷ (`StoryDialog.tsx:321`) không bị khoá khi `busy`. Đóng giữa chừng một `submit` đang chạy làm `close()` xoá ảnh AI tạm trong khi `setStory` có thể vẫn đang đọc nó. |
| SD-08 | ĐÚNG (mức thấp) | `imageData` chỉ nhìn đuôi (`api.ts:209`), WebP đổi tên `.jpg` có preview (trình duyệt đọc theo nội dung) rồi core từ chối lúc lưu. |
| SD-09 | ĐÚNG | `ImagePick` không có nút bỏ chọn. |
| UX-01 | ĐÚNG | `main/index.ts:80-82` chỉ xử lý `type==="event"`; `worker-process.ts:30` gửi `{type:"error"}` rồi `process.exit(0)` (mã thoát 0). `Controller.startWorker` (`controller.ts:180-194`) không biết worker lỗi; `tick` (`:218`) fork lại mỗi `pollMs`=4000. Bổ sung: lỗi ngoài `runQueue` (ví dụ `openLibrary` ném, hoặc `resolveFfmpeg` không tìm thấy ffmpeg) rơi đúng đường này, nên đây là lỗi thật chứ không chỉ lý thuyết. Worker bị crash (không kịp gửi message) cũng không được thông báo. |
| PA-07 | ĐÚNG | `config.ts:72` chỉ kiểm `Number.isFinite`. `chunker.ts:36-43`: `maxChars=0` cho `cut=0`, `pieces.push("")`, `s` không đổi, vòng `while (cps.length > maxChars)` không dừng. Số âm/thập phân cũng cho kết quả vô nghĩa. `validateCustomProvider` (`config.ts:122`) đã kiểm 200..10000 nhưng chỉ ở đường lưu qua UI; sửa tay `config.json` hoặc nhập khẩu đều qua `parseCustomEntry`. |
| UX-04 | ĐÚNG | `controller.ts:244-254`: chỉ nhánh thành công phát `changed`; nhánh `catch` thì không. `removeProvider` (`api.ts:514-526`) ném `ProcessingError` sau khi `moveStoriesToDefault` đã ghi, UI giữ dữ liệu cũ. Cùng lớp lỗi với mọi lệnh ghi dở. |
| UX-08 | ĐÚNG | `main/index.ts:181-187`: `controller.shutdown().finally(...)` không có hạn. `stopWorker` chờ `exited` vô thời hạn. |
| UX-09 | ĐÚNG | `second-instance` -> `showWindow` (`index.ts:28-29`) tạo cửa sổ khi `win` còn `null` lúc `controller.start()` chưa xong; sau đó `index.ts:174` lại gọi `createWindow()`: hai cửa sổ. |
| PA-04 | ĐÚNG | `config.ts:116` chỉ kiểm `^https?://[^/\s]+`. Node `fetch` ném `TypeError` có chứa URL kèm thông tin đăng nhập; `http.ts:44-46` đưa nguyên `e.message` vào lỗi, lỗi vào toast, `job_items.error` và CLI. (Cơ chế chính xác của chuỗi lỗi phụ thuộc phiên bản undici; plan có một test dùng `fetch` giả ném chuỗi chứa URL để không phụ thuộc điều đó.) |
| PA-05 | ĐÚNG | `http.ts:55-56`: `detail()` lấy 200 ký tự đầu thân phản hồi lỗi; gateway echo `Authorization` thì key vào thông báo. |
| IE-06 | ĐÚNG | `transfer.ts:52` `toExported` chép nguyên `baseUrl` và `extra`. `api.ts:396-403` chỉ trả `includesKeys:false`; `SettingsScreen.tsx:75` toast cố định "(không kèm key)". |
| IE-02 | ĐÚNG | `settings-transfer.ts:71` `isBuiltin = providerNames().includes(id)`, và `providerNames()` (`providers/index.ts:22`) trả cả `fake` ẩn (`index.ts:19`, `hidden:true`). `builtinProviders()` (`base.ts:96`) mới là danh sách hiển thị. Test `settings-transfer.test.ts:125` khẳng định điều sai. |
| SD-05 mức độ | | Review xếp "suy ra từ code"; đã xác nhận bằng đọc code. |

Không có mục nào SAI hay ĐÃ SỬA trong phạm vi đợt này. Những mục review đánh dấu "đã kiểm và ổn" không được đụng.

## 3. Mục tiêu, không mục tiêu, phản mục tiêu

Mục tiêu:
1. Thả file vào popup không bao giờ thay đổi gì ngoài chính popup.
2. Ô "Dùng thumbnail làm nền" thể hiện đúng điều sẽ xảy ra: bỏ tick thì nền KHÔNG đổi theo thumbnail nữa; xem trước, xác nhận và kết quả khớp nhau.
3. Worker lỗi lặp thì người dùng thấy lỗi, hàng chờ tự tạm dừng, không còn vòng fork vô tận.
4. Cấu hình `maxChunkChars` sai không làm treo chương trình.
5. Không còn đường nào đưa mật khẩu trong URL hoặc key vào toast, `library.db`, CLI, file xuất.

Không mục tiêu: sửa `pending_deletes`, `addStory`, hạ tầng test, e2e CI (đợt 1); `cacheTag` vào ảnh chụp (FT-04); menu tiếng Việt, chặn điều hướng (UX-17/05); PA-01/02/03/08; CB-xx; UX-06 và các UX còn lại.

Phản mục tiêu (nếu xảy ra là hỏng dù test xanh): làm mất key đã lưu khi sửa provider; làm một provider hợp lệ cũ biến mất khỏi danh sách; làm lệch video của người dùng mà không báo.

## 4. Nhóm C: popup sửa truyện

### 4.1 Thay đổi ở `library.ts` (chủ dự án đã đồng ý cho SD-02/03)

`setStory` nhận `backgroundFromThumbnail?: boolean` với ba trạng thái:
- `true`: như cũ (nền thành bản sao thumbnail, đánh dấu lệch nếu có video).
- `false` (mới): thôi bám thumbnail. Chỉ đặt `bg_from_thumbnail = 0`, giữ nguyên file nền; không đổi nền, không đánh dấu lệch. Đồng thời tắt nhánh `thumbChanged && bg_from_thumbnail && !hasVideo` (dòng 653) để SD-02 không còn đè nền.
- `undefined`: như cũ.
`false` cùng `background` là hợp lệ (nền mới thắng, `bg_from_thumbnail=0`). `true` cùng `background` vẫn bị từ chối.

Core không cần thay đổi nào khác cho SD-03: dialog tự báo đúng `thumbChanged` (4.2). Ngoài phạm vi đã được đồng ý có một dòng nhỏ ở nhóm D: `pauseQueue(reason = "tay")` (xem 5.1). Đây là điểm mở số 2.

### 4.2 Dialog và view

- `bgFromThumbSend({saved, checked, thumbChanged}): true | false | undefined` trong `view.ts`: `checked && (!saved || thumbChanged)` -> `true`; `!checked && saved` -> `false`; còn lại `undefined`.
- Hàm thuần mới `thumbWillChange({picked, generated, oldName, newName}): boolean`: `picked || (generated && NFC(trim(newName)) !== oldName)`. `StoryDialog` dùng nó thay cho `thumb !== undefined`.
- SD-04 (quyết định của người viết, phương án A): GIỮ mặc định bật theo spec `2026-12-04-sua-truyen-preview-va-nen-design.md`, không đổi dữ liệu. Thêm (a) dòng gợi ý dưới ô tick, chỉ hiện khi ô đang tick, đã chọn thumbnail mới (hoặc đổi tên truyện có thumbnail tự tạo) và truyện có video: "Nền đang theo thumbnail nên đổi thumbnail cũng đổi nền và đánh dấu N chương lệch. Bỏ tick để giữ nền hiện tại."; (b) hộp xác nhận nêu rõ nguyên nhân từng loại lệch. Phương án B (đổi mặc định của truyện mới thành tắt) bị loại: đổi hành vi đã phát hành, ảnh hưởng CLI và cả những truyện đã tạo. Phương án C (chỉ cảnh báo khi người dùng chủ động tick) bị loại: mặc định đã bật nên "chủ động tick" gần như không bao giờ xảy ra, hộp thoại không cảnh báo gì cả.
- SD-01: `Modal` nuốt `dragenter/dragover/drop` (gọi `preventDefault` + `stopPropagation`) để không gì bên dưới nhận được; `StoryScreen` thêm `if (editStory) return` ở các handler kéo thả (hai lớp phòng thủ). `ImagePick` vẫn xử lý drop của nó trước khi Modal nuốt.
- SD-06: key theo vai trò (`thumb-preview`, `bg-preview`) cộng một số đếm tăng khi đường dẫn đổi, không dùng data URL.
- SD-07: khi `busy`, nút Huỷ bị khoá, Esc/click nền không đóng (`close` thoát sớm).
- SD-09: `ImagePick` có nút "Bỏ ảnh đã chọn" khi `value` có; bỏ ảnh AI thì gọi `dropAiThumb`.
- SD-05 + SD-08 (quyết định của người viết): `imageData` từ chối file lớn hơn 25 MB (`MAX_PREVIEW_BYTES = 25 * 1024 * 1024`, kiểm bằng `stat` trước khi đọc) và từ chối file có chữ ký không phải JPEG/PNG/GIF (đọc 12 byte đầu). Thông báo tiếng Việt. Đây là câu hỏi số 4 của review (trần 20–25 MB); chọn 25 (đã thống nhất với các đợt khác).

## 5. Nhóm D: độ bền worker

### 5.1 UX-01
- `worker-process.ts`: sau `error`, thoát mã 1; thêm `process.on("uncaughtException"/"unhandledRejection")` gửi `error` rồi thoát mã 1.
- `launchWorker` (`main/index.ts`) nhận callback thứ ba `onFail(message)`: gọi khi nhận message `error`, hoặc khi tiến trình thoát mã khác 0 mà chưa có `exit` sạch (crash).
- `ControllerDeps.launchWorker(path, onEvent, onFail)`. `Controller` đếm lỗi liên tiếp `workerFailures`; mỗi lần lỗi phát `AppEvent` mới `{type:"worker-error"; message; failures; paused}`. Đủ `WORKER_FAIL_LIMIT = 3` lần liên tiếp thì `library.pauseQueue("loi-worker")` và `paused:true`. Bộ đếm về 0 khi một lần chạy kết thúc không lỗi (`exited` mà không `onFail`), khi người dùng tiếp tục (`resume`) và khi mở/đổi thư viện.
- Giữa các lần thử lại giữ nhịp 4 giây của `tick`; không thêm backoff (quyết định của người viết: ba lần là 8–12 giây, không đáng thêm cơ chế).
- `Library.pauseQueue(reason = "tay")` (một tham số mặc định, giữ nguyên chữ ký cho CLI). Giá trị `pause_reason = "loi-worker"`.
- UI: toast lỗi ở mỗi lần lỗi (`App.tsx`), toast đậm hơn khi tự dừng; `queueView` (`view.ts:146`) có nhánh riêng cho `loi-worker`: tiêu đề "Hàng chờ đã dừng", chi tiết "Tiến trình xử lý bị lỗi nhiều lần. Xem lỗi gần nhất rồi bấm Tiếp tục." và `tray-model.ts` không đổi. Hiện nhánh `pauseReason !== "tay"` nói "Không gửi được tới <provider>" sẽ sai với `loi-worker` nên phải chặn trước.
- CLI `n2a status` in `tạm dừng (loi-worker)`: chấp nhận được, ghi vào `docs/cli-json.md` một dòng.

### 5.2 PA-07
Hai lớp: `parseCustomEntry` trả `null` khi `maxChunkChars` không phải số nguyên trong `[1, MAX_CHUNK_CHARS]` (cho phép giá trị nhỏ hơn `MIN_CHUNK_CHARS` đã sửa tay trước đây để không làm provider cũ biến mất; `validateCustomProvider` vẫn đòi 200..10000 khi lưu); `chunkParagraphs` ném `InputError` khi `maxChars` không phải số nguyên >= 1. Quyết định của người viết: `null` (provider "không còn tồn tại") thay vì kẹp về mặc định, vì kẹp âm thầm đổi `cacheTag`/hành vi mà người dùng không biết.

### 5.3 UX-04, UX-08, UX-09
- UX-04: `Controller.invoke` phát `changed` cả khi lệnh ghi bị lỗi (trừ `READS`) rồi mới trả lỗi.
- UX-08: `main/timeout.ts` có `withTimeout(p, ms)`; thoát chờ `shutdown()` tối đa 10 giây rồi `app.quit()` tiếp (worker để mồ côi sẽ tự thoát vì `utilityProcess` bị giết cùng app).
- UX-09: `createWindow()` idempotent (`if (win) return`); `showWindow` không tạo cửa sổ trước khi `controller.start()` xong (cờ `ready`); cửa sổ chỉ tạo một lần ở `whenReady`.

## 6. Nhóm E: lộ bí mật

- PA-04: `validateCustomProvider` từ chối `baseUrl` có `username`/`password` (parse bằng `URL`): "Base URL không được chứa tên đăng nhập hay mật khẩu. Nhập key vào ô Key." `parseSettingsFile` cũng từ chối (file nhập là đường vào thứ hai). Entry cũ đã lưu có sẵn userinfo không bị xoá (không phá dữ liệu) nhưng đi qua che ở 6.1.
- PA-05 + hậu quả của PA-04: `redactSecrets(text, secrets)` trong `http.ts`. Trong `send`, danh sách bí mật gồm token lấy từ header `Authorization` (bỏ `Bearer `) / `x-api-key` của `init.headers`, và userinfo trong `url`. Áp dụng cho `detail()` và cho `e.message` ở nhánh lỗi kết nối; ngoài ra thay mọi `://user:pass@` bằng `://***@` và mọi `Bearer <token>` bằng `Bearer ***` kể cả khi không biết token. Token ngắn hơn 4 ký tự không bị thay (tránh phá chữ thường).
- IE-06 (quyết định của người viết: CHE + CẢNH BÁO, không chỉ cảnh báo): `redactExport(file): {file, notes: string[]}` trong `transfer.ts`, gọi ở `api.exportSettings` sau khi dựng file. Che: xoá `user:pass@` trong `baseUrl`; xoá tham số truy vấn có tên khớp `/key|token|secret|passw|auth|sig|credential/i`; với `extra`, đặt `""` cho giá trị chuỗi ở khoá khớp cùng mẫu (đệ quy trong object). `notes` liệt kê từng thay đổi ("Provider 'X': đã bỏ mật khẩu trong Base URL") và API trả thêm `redacted: string[]`; `SettingsScreen` toast cảnh báo. Lý do che thay vì chỉ cảnh báo: file xuất là thứ người dùng gửi người khác; một cảnh báo bị bỏ qua là đủ để lộ. Cái giá: file nhập lại trên máy khác có địa chỉ/`extra` khác, nhưng mô hình hiện tại đã bỏ key khi `baseUrl` đổi, và `notes` nói rõ.
- IE-02: `settings-transfer.ts:71` dùng `builtinProviders().map(m => m.name)` thay `providerNames()`. Import file có `defaults.provider="fake"` bị bỏ qua kèm cảnh báo hiện có. Test cũ đổi sang `edge`.

## 7. Ràng buộc

- UI tiếng Việt, không emoji trong `*.tsx` (`style-guard.test.ts`), không URL ngoài.
- `core` không import `electron`, `cli`, `main` (`src/boundaries/repo.test.ts`); `core/providers` không import `core/library`.
- Renderer không có test đơn vị cho `.tsx` (môi trường vitest là `node`): mọi logic mới của renderer phải là hàm thuần trong `view.ts` và được test ở `view.test.ts`; phần JSX kiểm bằng e2e (`scripts/e2e/app.mjs`, hiện đỏ vì E2E-01 của đợt 1) và bước tay ghi trong plan.
- Không thêm dependency. Không đổi schema SQLite (không tăng `SCHEMA_VERSION`).
- Không sửa `docs/nghiep-vu.md` ngoài các dòng đã nêu trong plan.

## 8. Phương án đã cân nhắc (tóm tắt)

| Việc | Chọn | Loại và lý do |
|---|---|---|
| SD-02 | `false` tường minh trong `setStory` | Dialog tự biết không gửi gì: không được, core vẫn đè (dòng 653). |
| SD-04 | Giữ mặc định + gợi ý + xác nhận rõ | Đổi mặc định (B), chỉ cảnh báo khi tick (C): xem 4.2. |
| UX-01 | Đếm trong `Controller`, lý do `loi-worker` | Đếm trong `worker-process`: tiến trình chết thì mất đếm. Cột DB mới: cần migration, không đáng. |
| PA-07 | Hai lớp, `null` khi parse | Kẹp về mặc định: đổi âm thầm. Chỉ ở parse: chunker vẫn treo nếu có đường khác gọi với 0. |
| IE-06 | Che + cảnh báo | Chỉ cảnh báo: dễ bị bỏ qua. Từ chối xuất: chặn việc chính đáng. |

## 9. Câu hỏi mở

1. SD-04: người viết chọn phương án A (gợi ý, giữ mặc định bật). Chủ dự án có muốn B (mặc định tắt cho truyện mới) không? Đổi sau này chỉ là một dòng ở `addStory` cộng một migration dữ liệu nếu muốn áp cho truyện cũ.
2. `Library.pauseQueue(reason)`: một tham số mặc định ngoài phạm vi "SD-02/03" đã được đồng ý cho `library.ts`. Nếu không được, phương án thay: `Controller` ghi `settings` qua `lib.db.run` (vi phạm "không có luật nghiệp vụ trong main").
3. Ngưỡng `WORKER_FAIL_LIMIT = 3`, `MAX_PREVIEW_BYTES = 25 MB`, hạn thoát 10 giây: giá trị người viết chọn.
4. IE-06 che hay chỉ cảnh báo (quyết định đang là che).
5. Có cần thông báo hệ thống (tray/Notification) khi hàng chờ tự dừng lúc cửa sổ ẩn không? Spec này chỉ làm toast và thanh bên; thông báo hệ thống thuộc UX-17.
6. `parseCustomEntry` trả `null` cho `maxChunkChars` sai: provider đó hiện ra như "đã bị xoá" ở truyện đang dùng nó. Có cần thông báo riêng "cấu hình lỗi" không?
7. Nên bắt các `baseUrl` cũ có userinfo ngay khi mở Cài đặt (nhắc sửa) không? Hiện chỉ che khi xuất và khi báo lỗi.
8. Trần 25 MB cho `imageData` cũng nên áp cho `setStory(thumbnail/background)` ở core (`importImage`) không? Hiện không.

## 10. Việc để người thực hiện quyết

Tên file test mới, chữ thông báo chính xác (miễn tiếng Việt, không emoji), vị trí nút "Bỏ ảnh đã chọn", kiểu hiển thị gợi ý dưới ô tick.
