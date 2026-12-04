# Giữ file tạm để render lại và dọn theo hạn

Ngày: 2026-12-04 · Nối với [phase 2](2026-11-30-n2a-phase-2-design.md) (thư viện, job, `cleanCache`), [phase 3a](2026-11-30-n2a-phase-3a-design.md) (app, Settings) và [thiết kế hệ thống](../../thiet-ke-he-thong.md) (cache chunk).

## 1. Mục đích

Người dùng làm video cho từng chương. Có lúc video xong rồi mới thấy sai một thứ không liên quan đến giọng, ví dụ quên đổi ảnh bìa, nên ảnh trong video bị cũ. Khi đó họ muốn **render lại mà không phải đọc lại toàn bộ giọng** (tốn thời gian, và có thể tốn tiền với provider custom).

Hiện giọng đã tạo bị xoá ngay khi chương render xong:
- `publish()` xoá cả `.work/<chapterId>/` ([worker.ts:357](../../../src/core/library/worker.ts#L357));
- `convert()` xoá thư mục hash của cache chunk nếu không có `keepWork` ([pipeline.ts:262](../../../src/core/pipeline.ts#L262)).

Cache theo nội dung đã có sẵn (khoá = văn bản + provider + giọng + tốc độ + `cacheTag`), nên phần khó nhất không cần viết lại. Việc cần làm là: **giữ lại** cache sau khi render, **dọn theo hạn**, cho người dùng **dọn tay**, và **hiện trạng thái** từng chương.

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Sau khi chương render xong, giữ lại giọng (các chunk audio và mốc thời gian câu) trong khoảng thời gian cấu hình được, mặc định **48 giờ**.
- Hạn tính từ **lần cuối dùng đến**: mỗi lần chương được render (bắt đầu hoặc xong) thì đồng hồ chạy lại từ đầu.
- Dọn các cache quá hạn khi mở thư viện (trước khi hàng đợi chạy) và mỗi khi hàng đợi chạy xong.
- Settings có ô chỉnh số giờ giữ và nút dọn tất cả file tạm (không đụng `out/`, ảnh nền, văn bản chương).
- Danh sách chương hiện trạng thái file tạm của từng chương.
- Dọn (tự động hay tay) không bao giờ phá một lần render đang chạy hoặc đang chờ.

**Không làm**
- Không giữ file video/phụ đề tạm: chúng được chuyển vào `out/` như cũ.
- Không dọn `out/`, `stories/`, `library.db`.
- Không đổi định dạng khoá cache chunk hay cách pipeline tính cache.
- Không dọn theo dung lượng tối đa (chỉ theo thời gian).
- Không tính dung lượng cho từng chương trong danh sách (cần đọc đĩa); dung lượng chỉ hiện ở Settings.
- Không dọn theo đồng hồ định kỳ; chỉ dọn khi mở thư viện và khi hàng đợi chạy xong.

**Phản mục tiêu** (thất bại dù nhìn "chạy được")
- Dọn xoá cache của chương đang render hoặc đang chờ, khiến chương lỗi hoặc phải đọc lại.
- Một chương hiện "render lại được" mà thực ra pipeline phải đọc lại phần lớn giọng vì văn bản, giọng hoặc tốc độ đã đổi.
- Dọn lỗi (đĩa khoá file trên Windows, tiến trình khác) làm chặn việc mở thư viện.
- Giữ cache mãi mãi vì giờ dùng cuối không bao giờ hết hạn (dữ liệu cũ không có cột mới).

## 3. Ràng buộc

- Quy tắc nghiệp vụ nằm ở `core/library`; `main` và `cli` chỉ gọi ([AGENTS.md](../../../AGENTS.md)). Lớp thấp (`pipeline.ts`) không import `core/library`.
- Chỉ **một worker** chạy một lúc (khoá `worker` có heartbeat), nhưng lệnh dọn có thể chạy ở tiến trình khác (app và CLI `n2a cache clean`), không cần giữ khoá đó.
- Thêm cột = thêm một mục vào `MIGRATIONS` ở `store.ts`, không sửa mục cũ.
- Việc xoá file dùng `doRm` và cơ chế `pending_deletes` + `retryPending` sẵn có (Windows có thể khoá file).
- Chữ hiển thị bằng tiếng Việt, không emoji trong `*.tsx`, hiển thị thuần nằm ở `view.ts` và có test.

## 4. Các phương án đã cân nhắc

**Đồng hồ hạn dùng** (người dùng chọn **b**):
- (a) tính từ lúc giọng tạo xong: đơn giản nhưng render lại ở giờ thứ 47 vẫn hết hạn ở giờ 48;
- (b) **tính từ lần cuối dùng đến**: mỗi lần render lại, đồng hồ chạy lại. Hợp với việc thử nhiều lần.

**Cách biết chương có giọng dùng lại được** (người dùng chọn **C**):
- A. Quét đĩa mỗi lần hiển thị (cắt văn bản, tính khoá, kiểm tra từng file): chính xác tuyệt đối nhưng chậm với truyện nhiều chương và buộc phải dựng provider chỉ để biết `maxChunkChars`.
- B. Chỉ ghi nhận trong DB: nhanh, nhưng lệch nếu ai xoá tay thư mục `.work`.
- C. **B cộng một lần `stat` thư mục `.work/<id>`**: nhanh như B và chặn được trường hợp lệch do xoá tay.

**Xung đột khi dọn lúc đang render** (người dùng đồng ý đề xuất): giờ dùng cuối trong DB (không dùng giờ file), kiểm tra lại "đang hoạt động" ngay trước khi dọn từng chương, **đổi tên rồi mới xoá** (`.work/.trash/`). Nút "Dọn tất cả" **bỏ qua** chương đang hoạt động và báo lại; không chặn, không bắt dừng hàng đợi.

## 5. Thiết kế

### 5.1 Giữ lại sau khi render

- `worker.ts` truyền `keepWork: true` cho `convert()`, nên thư mục hash của cache chunk ở lại.
- `publish()` chỉ xoá `.work/<id>/` như cũ khi `work_keep_hours = 0` (người dùng tắt tính năng). Còn lại, nó giữ thư mục. `video.mp4` và `.srt` đã được chuyển vào `out/` nên không còn sót file lớn nào trong đó. Nếu `convert` bị lỗi sau khi sinh `all.pcm`, `pipeline` đã tự xoá `all.pcm` trong `finally`.
- Chương render lại: `workDir(id)` và hash văn bản như cũ nên pipeline tự dùng lại các chunk khớp khoá; không cần đổi logic cache.
- Đổi văn bản chương tạo một thư mục hash mới cạnh thư mục cũ trong cùng `.work/<id>/`. Thư mục cũ không bị dọn riêng; nó hết hạn cùng cả thư mục chương.

### 5.2 Dữ liệu (một migration mới)

Bảng `settings`:
- `work_keep_hours INTEGER NOT NULL DEFAULT 48`: số giờ giữ. `0` = không giữ (xoá ngay sau render, đúng hành vi hiện nay). Giới hạn 0–720; ngoài khoảng bị từ chối (`InputError`).

Bảng `chapters` (ảnh chụp trạng thái cache, đều NULL ở dữ liệu cũ):
- `work_text_hash TEXT`, `work_provider TEXT`, `work_voice TEXT`, `work_rate REAL`: văn bản và giọng mà cache đang giữ;
- `work_complete INTEGER NOT NULL DEFAULT 0`: 1 khi mọi chunk đã có audio;
- `work_used_at INTEGER`: lần cuối dùng đến, cùng đơn vị với `lib.now()`.

### 5.3 Ghi nhận trong worker

- **Khi chương bắt đầu render:** ghi `work_text_hash` (= `text_hash` hiện tại), `work_provider/voice/rate` (= `effective()`), `work_complete = 0` nếu ảnh chụp cũ khác ảnh chụp mới (nếu giống thì giữ nguyên `work_complete`, vì chunk cũ vẫn dùng được), và `work_used_at = now`. Ghi lúc bắt đầu để chương bị huỷ giữa chừng vẫn có ảnh chụp đúng, và so khớp được.
- **`onAudioReady`** (callback mới trong `ConvertOptions`, gọi một lần sau khi mọi chunk có audio và không còn lỗi chunk, trước `decodeToPcm`): worker ghi `work_complete = 1`.
- **Khi chương render xong** (`publish`, cùng transaction cập nhật video): `work_used_at = now`.

### 5.4 Điều kiện được dọn

Một thư mục `.work/<id>` được phép dọn khi:
1. chương `<id>` không nằm trong job đang hoạt động (dùng lại `cacheInUse`: job `cho`/`dang-chay`/`tam-dung`, kể cả item đã xong của job đó, cách bảo thủ sẵn có), **và**
2. với dọn theo hạn: `now - work_used_at > work_keep_hours × 3 600 000`. Dữ liệu không có `work_used_at` (cache từ trước migration) dùng **giờ sửa của thư mục** làm mốc. Thư mục không có chương tương ứng (chương đã xoá) thì dọn ngay nếu không hoạt động. Dọn tất cả thì bỏ điều kiện 2.

Cả hai điều kiện được kiểm tra **lại ngay trước khi dọn từng chương**, không dùng danh sách tính từ đầu.

### 5.5 Cách dọn một chương (chống xung đột)

1. Kiểm tra lại điều kiện (5.4) cho chương này.
2. Đổi tên `.work/<id>` thành `.work/.trash/<id>-<ts>` (một bước nguyên tử). Nếu đổi tên thất bại (Windows đang khoá file): **bỏ qua chương này**, đếm vào `skipped`.
3. Xoá thư mục trong `.trash`. Nếu xoá dở, ghi đường dẫn tương đối vào `pending_deletes`; `retryPending` ở lần mở sau sẽ thử lại.
4. Đặt `work_complete = 0`, `work_used_at = NULL` của chương.

Worker bắt đầu chương đó sau bước 2 chỉ thấy thư mục trống và tạo giọng mới: tốn thời gian nhưng không lỗi. Mọi thư mục có tên bắt đầu bằng dấu chấm trong `.work` (như `.trash`) không bao giờ được coi là chương khi đếm và dọn.

### 5.6 Dọn theo hạn: lúc mở thư viện và khi hàng đợi xong

`Library.sweepWork()` trả `{ removed, freedBytes, skipped }`. Controller gọi nó trong `tryOpen` và `chooseLibrary`, sau `retryPending` và `cleanCoverTmp`, **trước `tick()`**, nên worker chưa chạy lúc quét. Mọi lỗi của sweep chỉ ghi cảnh báo, không chặn việc mở thư viện (không `throw` ra ngoài).

Controller cũng gọi `sweepWork()` **mỗi khi worker chạy xong hàng đợi** (không còn job `cho`/`dang-chay`/`tam-dung`), để app chạy nền nhiều ngày vẫn dọn được. Vì vẫn quét theo hạn (5.4), file vừa tạo không bị dọn: `work_used_at` của chương được ghi lúc render xong nên còn gần đủ hạn, và chương còn trong job đang hoạt động luôn được giữ. Hạn tính từ lúc **chương** render xong, không phải lúc cả hàng đợi xong, nên nếu số giờ giữ rất nhỏ (ví dụ 1 giờ) và hàng đợi chạy lâu hơn thế, chương render ở đầu hàng đợi có thể bị dọn ngay khi hàng đợi xong. Đó là hành vi đúng theo quy tắc hạn. Lỗi của lần quét này cũng chỉ ghi cảnh báo, không làm hỏng việc kết thúc hàng đợi.

### 5.7 Dọn tất cả (tay)

`cleanCache()` hiện có được mở rộng: dùng cùng cách dọn một chương (5.5), bỏ điều kiện hạn, trả thêm `skipped` và `active` (số chương được giữ lại vì đang hoạt động). Không chặn và không dừng hàng đợi. `cacheInfo()` trả thêm `active`. Văn bản xác nhận và kết quả ở Settings nói rõ, ví dụ "Đã dọn 12 chương, giữ lại 2 chương đang xử lý".

### 5.8 Trạng thái file tạm của chương

`ChapterStatus` thêm trường `audio`:

| Giá trị | Khi nào | Hiển thị gợi ý |
|---|---|---|
| `dang-xu-ly` | chương nằm trong job đang hoạt động | "Đang xử lý" |
| `san-sang` | thư mục `.work/<id>` còn **và** `work_complete = 1` **và** ảnh chụp khớp (`work_text_hash`, `work_provider`, `work_voice`, `work_rate` bằng giá trị hiện tại của chương) | "Có âm thanh, render lại được, còn ~31 giờ" |
| `mot-phan` | thư mục còn, ảnh chụp khớp, `work_complete = 0` | "Âm thanh chưa đủ, cần tạo thêm" |
| `can-tao` | mọi trường hợp còn lại: không có thư mục, ảnh chụp lệch (văn bản, giọng hoặc tốc độ đã đổi), hoặc chưa từng có | "Cần tạo TTS mới" |

Kèm `audioExpiresAt` (số) cho `san-sang` và `mot-phan`: `work_used_at + hạn`. Trạng thái chỉ cần một lần `existsSync` cho mỗi chương, không đọc nội dung thư mục.

**Giới hạn đã biết:** ảnh chụp không chứa `cacheTag` của provider custom (băm `baseUrl`/`model`/`extra`). Nếu người dùng đổi `baseUrl`/`model` của provider, chương vẫn hiện `san-sang` dù pipeline sẽ đọc lại vì khoá khác. Đây là gợi ý, không phải cam kết; ghi chú rõ trong doc.

### 5.9 Giao diện và CLI

- **Settings, mục "Cache":** ô số "Giữ file tạm (giờ)" (0 = không giữ), dòng dung lượng dọn được, nút "Dọn cache" như hiện có, thông báo kết quả theo 5.7. Lưu qua đường lưu settings hiện có (`api.ts` / `ipc.ts`).
- **Danh sách chương:** thêm một badge nhỏ cho `audio` (nhãn và tông màu ở `view.ts`, có unit test). Tông: `san-sang` xanh, `mot-phan` vàng, `can-tao` xám, `dang-xu-ly` xanh dương. Badge nằm cạnh badge video hiện có, không thay nó.
- **CLI:** `n2a cache clean` giữ nguyên tên lệnh, in thêm số chương bị bỏ qua. `status --json` thêm `audio` và `audioExpiresAt` cho từng chương (cập nhật `docs/cli-json.md`). Lệnh đặt số giờ giữ theo kiểu lệnh settings hiện có của CLI nếu đã có.

## 6. Kiểm thử

Với provider `fake`, trong `core/library` và `main`:
- render xong thì `.work/<id>` còn (khi `work_keep_hours > 0`) và bị xoá khi `= 0`;
- đổi ảnh bìa rồi render lại: chunk lấy từ cache (`chunksFromCache = chunksTotal`), provider không bị gọi;
- ảnh chụp: đổi văn bản, giọng, tốc độ làm `audio` thành `can-tao`; huỷ giữa chừng cho `mot-phan`; tiếp tục xong cho `san-sang`;
- hạn: dùng đồng hồ giả (`lib.now`), `work_used_at` cũ quá hạn thì bị dọn, mới hơn thì giữ; render lại làm đồng hồ chạy lại; dữ liệu NULL dùng giờ sửa thư mục;
- xung đột: chương trong job `cho`/`dang-chay`/`tam-dung` không bị dọn cả khi sweep lẫn khi dọn tất cả; job được thêm **giữa** lúc kiểm tra và đổi tên (chèn qua hook trong test) chỉ làm chương tạo giọng mới, không lỗi; đổi tên thất bại (giả lập lỗi `doRename`) thì bỏ qua và đếm `skipped`; xoá dở được `retryPending` hoàn tất;
- sweep lỗi không chặn `tryOpen`; sweep khi hàng đợi xong không dọn chương vừa render và không dọn chương còn trong job hoạt động;
- thư mục `.trash` và tên bắt đầu bằng dấu chấm không bị tính là chương;
- migration: thư viện cũ lên phiên bản mới giữ nguyên dữ liệu, `work_keep_hours = 48`;
- `view.ts`: nhãn và tông của `audio`; `style-guard.test.ts` vẫn qua.

## 7. Việc để người làm quyết

- Tên chính xác của callback (`onAudioReady`) và chỗ gọi, miễn là chỉ gọi khi không còn chunk lỗi.
- Câu chữ nhãn và vị trí chính xác của badge trong danh sách chương.
- Lệnh CLI đặt số giờ giữ theo cấu trúc lệnh sẵn có.
- Điểm bắt sự kiện "hàng đợi chạy xong" trong controller (chỗ worker thoát và không còn job hoạt động).
- Cách giả lập lỗi đổi tên/xoá trong test (đã có `doRm`, `doRename` làm điểm chèn).
- Cập nhật tài liệu: `docs/thiet-ke-he-thong.md` (mục cache và dòng 308 về `.work/<id>/`), `docs/cli-json.md`, `AGENTS.md`.

## 8. Những điều tôi tự quyết (người dùng chưa nói, hãy xem lại)

- Số giờ giữ lưu trong bảng `settings` của thư viện, không phải `config.json`, vì cache nằm trong thư viện và `work_keep_hours` gắn với từng thư viện.
- `0` nghĩa là "không giữ"; giới hạn trên 720 giờ (30 ngày).
- Dữ liệu cũ không có `work_used_at` dùng giờ sửa thư mục làm mốc, không xoá ngay và không giữ vô hạn.
- Chương `mot-phan` (huỷ giữa chừng) vẫn được dùng lại khi chạy tiếp, và hết hạn cùng quy tắc.
- Dọn theo hạn chạy khi mở hoặc đổi thư viện và khi hàng đợi chạy xong (người dùng đã đồng ý); không có đồng hồ định kỳ.

## 9. Việc cần người dùng xác nhận

Không còn câu hỏi mở. Người dùng đã đồng ý thêm lần dọn khi hàng đợi chạy xong.
