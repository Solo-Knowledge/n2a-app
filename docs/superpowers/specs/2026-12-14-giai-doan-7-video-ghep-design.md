# n2a — Giai đoạn 7: Video ghép

Ngày: 2026-12-14
Liên quan: [Định hướng mới §4.2, §5.3](2026-12-13-dinh-huong-moi-design.md) · [Giai đoạn 5 — audio theo chương](2026-12-13-giai-doan-5-audio-theo-chuong-design.md) · [Làm lại giao diện](2026-12-14-lam-lai-giao-dien-design.md)

Ký hiệu: người dùng giao cho Claude tự quyết toàn bộ các điểm còn mở của giai đoạn 7 (2026-12-14) và sẽ review sau. Mọi lựa chọn không có trong định hướng §5.3 đều là *(quyết định của Claude)*. Người xây dựng được đổi nếu có lý do, và phải ghi lý do lại.

## 1. Mục đích

Người dùng đã có audio từng chương (`.mp3` + `.srt`). Giai đoạn 7 ghép **một khoảng chương thành một video dài vài giờ** để mở trên VLC hay MPC-HC và nghe ở nền, có hình để nhìn:

- **Lớp hình:** các video nguồn (mưa đêm, lửa trại…) nối nhau theo thứ tự rồi lặp lại cho tới hết giọng đọc.
- **Lớp nền:** âm thanh nền (mưa nhẹ, tiếng gió…), cũng nối nhau và lặp lại.
- **Ba mức âm lượng:** giọng đọc, âm thanh nền, tiếng gốc của video.
- **Kết quả:** một `.mp4` có mốc chương và một `.srt` nối liền.

Video không được upload hay chia sẻ đi đâu. Nó là bản xuất một lần, để trong thư mục của truyện.

Yêu cầu quyết định cách làm là **tốc độ**: video 4 giờ phải xong trong vài phút. Vì vậy (định hướng §4.2, hướng A) mỗi video nguồn được chuẩn hoá **một lần** khi thêm vào kho. Lúc tạo video, luồng hình chỉ được **chép thẳng** (không mã hoá lại); chỉ phần âm thanh được trộn và mã hoá.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- **Kho tài nguyên** dùng chung cho mọi truyện của thư viện. Có thêm, đổi tên hiển thị và xoá video nguồn và âm thanh nền. Thêm thì chuẩn hoá ở nền, có tiến độ.
- **Hộp "Tạo video"** mở từ màn hình truyện, gồm:
  - khoảng chương;
  - danh sách hình và danh sách nền;
  - ba thanh âm lượng;
  - thời lượng ước tính;
  - danh sách chương thiếu audio hoặc audio lệch (có nút đưa vào hàng chờ) và danh sách chương sẽ bị bỏ qua.
- **Job video** chạy trong hàng chờ chung với audio. Job có tiến độ, tạm dừng và huỷ được; thoát app giữa chừng thì lần sau làm lại từ đầu.
- **Đầu ra:** `.mp4` có mốc chương (tên mốc là tiêu đề chương) và `.srt` nối liền, đặt trong `<slug>/video/`.
- **Danh sách video đã tạo** trên màn hình truyện, kèm nút mở thư mục `video/`.
- App **nhớ bản trộn lần trước của từng truyện** (gồm tài nguyên và âm lượng).
- **Nghe thử 30 giây** bản trộn (giai đoạn 7b).

**Không làm**
- Lệch phiên bản cho video. Audio chương đổi sau khi đã tạo video thì video cũ để nguyên.
- Làm tiếp một job video từ chỗ dở. Bị ngắt thì làm lại từ đầu.
- Hiệu ứng hình: chữ trên hình, chuyển cảnh, ảnh tĩnh làm lớp hình, ảnh bìa truyện.
- Chỉnh thông số mã hoá (độ phân giải, bitrate) trong giao diện. Đây là hằng số trong code.
- Chọn chương không liền nhau, hay ghép chương của nhiều truyện vào một video.
- Xem trước bằng hình trong app (không có trình phát trong app).
- Upload, chia sẻ.

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- **Video âm thầm thiếu chương** có audio trong khoảng đã chọn, hoặc dùng audio đã lệch. Chương bị bỏ qua phải được báo trước khi tạo.
- **Mốc chương hay `.srt` lệch thời gian** so với giọng đọc. Ở chương cuối của video 20 chương, sai số phải dưới 0,1 giây.
- **Hình hay tiếng giật, lệch** ở chỗ nối giữa các video nguồn hoặc ở chỗ quay vòng lặp.
- **Tạo video 4 giờ mà mất hàng giờ** hoặc chiếm máy suốt thời gian đó.
- **Ghi đè** một video đã có mà không hỏi, hoặc để lại file `.mp4` dở dang mang tên thật.
- **Xoá một tài nguyên làm hỏng** video đã tạo, hoặc làm hỏng job đang chờ mà không báo.
- **Thêm một video nguồn hỏng** (không có hình, định dạng lạ) mà kho vẫn coi là dùng được.

## 3. Phương án

**Chia giai đoạn** *(quyết định của Claude)*:

| Hướng | Đánh giá |
|---|---|
| **A. 7a làm trọn một đường từ đầu đến cuối, 7b thêm nghe thử và kiểm thật** ✅ | 7a gồm kho, chuẩn hoá, hộp "Tạo video", job, đầu ra, danh sách video và nhớ bản trộn. Xong 7a là có video để dùng. 7b gồm nghe thử 30 giây, đo hiệu năng trên Windows thật, kiểm tua trên VLC và MPC-HC, và sửa những gì đo ra. Phần dễ sai nhất (ffmpeg, chỗ nối) được dùng thật trước khi đánh bóng. |
| B. Một giai đoạn 7 | Một PR rất lớn (schema, worker, hai màn hình mới, ffmpeg). Review khó, và phải đợi xong hết mới dùng được. |
| C. Chia theo lớp: 7a kho tài nguyên, 7b tạo video | 7a xong mà chưa tạo được video nào, nên không biết thông số chuẩn hoá có hợp với bước ghép không cho tới 7b. |

**Lặp lớp hình** (đã chốt ở §4.2): chuẩn hoá khi thêm, rồi lúc tạo thì lặp bằng chép thẳng luồng. Không mã hoá lại toàn bộ hình.

**Cách dựng luồng giọng đọc** *(quyết định của Claude)*:

| Hướng | Đánh giá |
|---|---|
| **A. Mỗi chương được cắt hoặc đệm về đúng độ dài đã biết, rồi nối các chương lại** ✅ | Mỗi chương chiếm đúng `audio_duration` cộng khoảng lặng giữa chương. Mốc chương và `.srt` là phép cộng dồn các con số đó, nên không trôi theo số chương. |
| B. Nối thẳng các file mp3 (concat demuxer) | Mỗi file mp3 có độ trễ đầu và đệm cuối của bộ mã hoá. Qua hàng chục chương, sai lệch cộng dồn có thể vượt 0,1 giây, và mốc chương phải đo lại bằng ffprobe. |
| C. Giải mã cả khoảng ra một file WAV rồi trộn | Chính xác, nhưng file WAV của 4 giờ mono 24 kHz nặng khoảng 700 MB trong `.work/`. |

## 4. Thiết kế

### 4.1 Kho tài nguyên *(quyết định của Claude)*

**Vị trí:** `<thư viện>/_assets/video/<id>.mp4` và `<thư viện>/_assets/sound/<id>.m4a`.
- Tên `_assets` thay cho `assets` trong định hướng §5.3, vì slug truyện là `[a-z0-9-]`: một truyện tên "Assets" sẽ có slug `assets` và trùng thư mục kho. Slug không bao giờ chứa dấu `_`, nên `_assets` không thể trùng.
- Sửa bố cục trong ROADMAP §3 cho khớp.

**Chuẩn hoá video nguồn.** Các hằng số nằm trong `core/media/video.ts`:

| Thông số | Giá trị | Lý do |
|---|---|---|
| Khung hình | 1280×720, phủ kín rồi cắt giữa (`scale=…:force_original_aspect_ratio=increase,crop=1280:720`), `setsar=1` | Video nền không có dải đen. 720p đủ cho nghe nền và giữ file nhỏ. |
| Số hình/giây | 30 (`fps=30`) | Mọi nguồn cùng nhịp thì nối được bằng chép thẳng. |
| Mã hoá hình | `libx264`, `-preset veryfast -crf 23`, `-profile:v high`, `-pix_fmt yuv420p` | Có sẵn trong ffmpeg đi kèm (đã kiểm: 7.0.2-static). |
| GOP | `-g 60 -keyint_min 60 -sc_threshold 0`, mỗi file bắt đầu bằng khung khoá | Chỗ nối và chỗ quay vòng luôn rơi vào khung khoá, nên trình phát tua được. |
| Âm thanh gốc | AAC 48 kHz stereo 128 kbit/s. Nguồn không có tiếng thì đệm im lặng (`anullsrc`). | Mọi file có đúng một luồng hình và một luồng tiếng cùng định dạng. |
| Độ dài | Luồng tiếng được cắt hoặc đệm về **đúng** độ dài luồng hình (`apad` + `-t` theo độ dài hình đã probe) | Tiếng không trôi so với hình sau mỗi vòng lặp. |
| Giới hạn | Tối thiểu 2 giây sau chuẩn hoá. Không có giới hạn trên. | Video nguồn quá ngắn thì lặp hàng nghìn lần. |

**Âm thanh nền** chuẩn hoá về `.m4a` (AAC 48 kHz stereo 128 kbit/s), tối thiểu 2 giây. Lý do: nhận được mọi định dạng (`mp3/m4a/wav/ogg/flac/opus`), đồng thời kiểm được file hỏng ngay lúc thêm.

**Thêm tài nguyên:**
- Người dùng chọn một hay nhiều file qua hộp chọn file của main. Renderer không gửi đường dẫn tuỳ ý.
- App tạo một dòng `assets` với `state = 'cho'`, `src_path` là đường dẫn gốc, `name` là tên file không đuôi.
- Việc chuẩn hoá chạy ở nền theo đúng cách của `runDownloads`: **việc được suy ra từ DB**, một tài nguyên mỗi lúc. Vòng này chạy ở main qua `Controller`, còn phần nặng nằm trong tiến trình ffmpeg.
- Cách ghi: ghi ra `<id>.part.mp4` hoặc `<id>.part.m4a`, probe kết quả (phải có đúng một luồng hình đúng thông số với video; độ dài ≥ 2 giây), đổi tên thành tên thật, rồi `state = 'san-sang'` và lưu `duration`.
- Lỗi thì `state = 'loi'` kèm `error` bằng tiếng Việt, xoá file `.part`. Kho có nút "Thử lại" cho dòng lỗi và nút "Xoá".
- **Bị ngắt** (thoát app): dòng `dang-xu-ly` quay về `cho` khi mở lại; file `.part` bị xoá, rồi làm lại từ đầu.
- **File gốc biến mất** trước khi chuẩn hoá xong: `loi` với lý do "Không tìm thấy file gốc".
- Tiến độ lấy từ `-progress pipe:1` (`out_time_ms`) so với độ dài đã probe, gửi lên renderer bằng một sự kiện mới `{ type: "assets" }`. App không giữ bản gốc: sau khi chuẩn hoá xong, `src_path` được đặt về NULL.

**Đổi tên** chỉ đổi `name` (tên hiển thị); tên file trên đĩa giữ theo id.

**Xoá:**
- Tài nguyên đang được dùng bởi một job video **chưa xong** (`cho`, `dang-chay`, `tam-dung`): app từ chối, báo "Đang được dùng bởi job video #N. Huỷ job đó trước."
- Ngoài ra thì xoá dòng và xoá file (lỗi xoá file thì đi vào `pending_deletes` như hiện có).
- Video đã tạo không bị ảnh hưởng vì nó là file độc lập.
- Bản trộn đã nhớ của các truyện chỉ chứa id; id không còn thì bị lọc bỏ khi mở hộp.

**Màn hình kho:** một tab mới "Tài nguyên" trên thanh bên, sau "Job".
- Hai danh sách: Video nguồn, Âm thanh nền.
- Mỗi dòng gồm tên, thời lượng, trạng thái (đang chờ / đang chuẩn hoá k% / sẵn sàng / lỗi kèm lý do), đổi tên, xoá.
- Nút "Thêm video…" và "Thêm âm thanh…".
- Hộp "Tạo video" cũng có nút thêm, dùng cùng lệnh: tài nguyên mới vào danh sách của hộp ngay; nút "Tạo video" chỉ bật khi mọi tài nguyên đã chọn đều `san-sang`.

### 4.2 Schema 12 *(tên cột: quyết định của Claude)*

Phần tử thứ tư của `MIGRATIONS` (11 → 12):

```sql
CREATE TABLE assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,              -- 'video' | 'sound'
  name TEXT NOT NULL,              -- tên hiển thị (tên file gốc không đuôi, đổi được)
  state TEXT NOT NULL,             -- 'cho' | 'dang-xu-ly' | 'san-sang' | 'loi'
  src_path TEXT,                   -- file gốc, chỉ khi chưa chuẩn hoá xong
  file TEXT,                       -- tên file trong _assets/<kind>/ khi san-sang
  duration REAL,                   -- giây, khi san-sang
  error TEXT,
  added_at INTEGER NOT NULL
);
CREATE TABLE video_jobs (          -- phần riêng của một job kind = 'video' (một-một với jobs)
  job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  story_id INTEGER REFERENCES stories(id) ON DELETE SET NULL,
  from_pos INTEGER NOT NULL,       -- khoảng người dùng chọn (để đặt tên file)
  to_pos INTEGER NOT NULL,
  chapter_ids TEXT NOT NULL,       -- JSON: id các chương sẽ vào video, theo thứ tự, chụp lúc tạo job
  mix TEXT NOT NULL,               -- JSON VideoMix (4.3)
  progress_ms INTEGER NOT NULL DEFAULT 0,
  total_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  video_id INTEGER                 -- videos.id khi xong
);
CREATE TABLE videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  file TEXT NOT NULL,              -- tên file không đuôi trong <slug>/video/ (.mp4 và .srt)
  from_pos INTEGER NOT NULL,
  to_pos INTEGER NOT NULL,
  chapters INTEGER NOT NULL,       -- số chương có trong video
  duration REAL NOT NULL,
  created_at INTEGER NOT NULL
);
ALTER TABLE stories ADD COLUMN video_mix TEXT; -- JSON VideoMix lần trước, NULL = chưa có
```

- `LibraryTooNew` khi > 12. Thư viện 9, 10 và 11 được nâng lên 12. Migration không chuyển dữ liệu gì.
- Bỏ một dòng `videos` thì **không** xoá file; danh sách trên màn hình truyện lấy từ bảng. Người dùng xoá file bằng tay trong `video/` thì dòng đó hiện "không còn file" và có nút "Bỏ khỏi danh sách".

### 4.3 Hộp "Tạo video"

Mở bằng nút "Tạo video" trên hàng nút của màn hình truyện, đặt cạnh "Mở thư mục audio".

```
┌ Tạo video ─ Đấu Phá Thương Khung ─────────────────────────┐
│ Chương  [ 1 ] → [ 20 ]          ≈ 4 giờ 12 phút           │
│ ! 2 chương chưa có audio khớp: 7, 12  [Tạo audio 2 chương] │
│ · Bỏ qua 3 chương: 18, 19, 20 (bị khoá)                    │
│ Hình   1. mua-dem ↑↓✕  2. que-lua ↑↓✕   [+ từ kho] [+ file]│
│ Nền    1. mua-nhe ↑↓✕                    [+ từ kho] [+ file]│
│ Giọng đọc      ━━━━━━━━━━━━━●── 100%                       │
│ Âm thanh nền   ━━━●──────────── 25%                        │
│ Tiếng video    ●─────────────── 0%                         │
│ [Nghe thử 30 giây] (7b)           [Huỷ] [Tạo video (bỏ qua 3)]│
└────────────────────────────────────────────────────────────┘
```

**Kiểu dữ liệu** (`core/library/video.ts`):

```ts
type VideoMix = {
  videos: number[];        // assets.id, kind 'video', ≥ 1, theo thứ tự phát
  sounds: number[];        // assets.id, kind 'sound', ≥ 0
  voice: number;           // âm lượng giọng đọc, % (0..200)
  sound: number;           // âm thanh nền, %
  original: number;        // tiếng gốc của video, %
};
```

- **Thang âm lượng** *(quyết định của Claude)*: 0–200 %, bước 5. Mặc định lần đầu: giọng 100, nền 25, tiếng video 0. Lý do cho phép trên 100 %: âm thanh nền thường thu rất nhỏ. Mỗi % là hệ số tuyến tính `v/100`, không tự chuẩn hoá (`amix … normalize=0`). Tổng có thể bị cắt đỉnh; `alimiter` ở cuối chuỗi lọc ngăn méo.
- **Mặc định** là `stories.video_mix` nếu có, sau khi lọc các id không còn hoặc không `san-sang`. Nếu chưa có thì danh sách rỗng cùng các âm lượng trên. Khoảng mặc định là toàn bộ truyện (1 → số chương).
- Bản trộn được ghi vào `stories.video_mix` **khi job được tạo**, không phải khi đóng hộp.

**Xem trước khoảng** (`Library.videoPreview(slug, from, to)`, một lượt đọc DB, không đụng đĩa). Hàm trả về:
- `ready`: chương có nội dung và đang `co-audio` không lệch (đúng quy tắc của `chapterStatus`), theo thứ tự `position`;
- `needAudio`: chương có nội dung nhưng chưa có audio, audio lệch, hoặc audio khớp nhưng thiếu file `.srt` (lý do "thiếu phụ đề"; `createJob` theo id làm lại cả chương `co-audio`), gồm số thứ tự và lý do;
- `skipped`: chương không có nội dung (`fetch_state IS NOT NULL`: bị khoá, chưa tải, lỗi tải, không còn ở nguồn), gồm số thứ tự và lý do;
- `durationS`: tổng `audio_duration` của `ready` cộng các khoảng lặng giữa chương.

**Quy tắc** (theo định hướng §5.3):
- `needAudio` không rỗng: nút tạo **tắt**. Hộp có nút "Tạo audio N chương", gọi `createJob` có sẵn với đúng các id đó. Danh sách tự cập nhật khi nhận sự kiện `changed`.
- `skipped` không rỗng: không chặn, nhưng hộp liệt kê rõ (gom thành dải "18–20" khi liền nhau) và nút đổi thành "Tạo video (bỏ qua N chương)".
- `ready` rỗng: nút tạo tắt, kèm dòng "Không có chương nào có audio trong khoảng này".
- Cần ít nhất một video nguồn `san-sang`.
- Một job video đang chờ cho **cùng truyện và cùng khoảng**: hộp báo "Đã có job video #N cho khoảng này" nhưng vẫn cho tạo. Người dùng có thể muốn bản trộn khác.

**Khoảng lặng giữa chương** *(quyết định của Claude)*: `CHAPTER_GAP_MS = 1500`. Có khoảng lặng sau mỗi chương trừ chương cuối, và nó tính vào thời lượng của mốc chương đứng trước.

### 4.4 Job video

**Trong hàng chờ:**
- Một dòng `jobs` với `kind = 'video'`, cùng một dòng `video_jobs`. Không có `job_items`.
- `createVideoJob(slug, { from, to, mix })` kiểm lại mọi quy tắc của 4.3 trong một giao dịch. Nó chụp `chapter_ids` từ `ready`, đặt `total_ms`, ghi `video_mix` và trả về `jobId`.
- Mọi quy tắc trên được kiểm lại khi job **bắt đầu chạy** (bước 1 dưới đây).

`runQueue` (`worker.ts`) có thêm một nhánh: job `kind = 'video'` chạy `runVideoJob` thay cho vòng lấy `job_items`. Job video dùng chung với chương:
- khoá worker và nhịp tim;
- bộ hẹn giờ kiểm tạm dừng, huỷ và mất khoá;
- quy tắc ngắt: `pause` → `tam-dung`, `interrupt` → về đầu hàng chờ, `cancel` → `da-huy`.

Các trạng thái cuối:
- Thành công: `jobs.status = 'xong'`.
- Thất bại: `jobs.status = 'xong-co-loi'` cùng `video_jobs.error`. Màn hình Job hiện "Lỗi" kèm lý do. "Chạy lại" (`retryJob`) đưa job về `cho`, xoá `error` và `progress_ms`.

**Các bước của `runVideoJob`:**

1. **Kiểm lại**, chỉ đọc DB:
   - Truyện còn.
   - Mọi `chapter_ids` vẫn còn, có nội dung và `co-audio` không lệch.
   - File `out/<audio_file>.mp3` và `.srt` có trên đĩa.
   - Mọi tài nguyên trong `mix` còn và `san-sang`.

   Sai bất kỳ điều nào thì job **lỗi** kèm danh sách cụ thể ("Chương 7 không còn audio khớp; chương 9 đã bị xoá"). Job không âm thầm bỏ chương (phản mục tiêu).
2. **Chụp đầu vào** vào `.work/video-<jobId>/`:
   - chép các mp3 và srt của chương thành `c0001.mp3`, `c0001.srt`, …;
   - đọc `audio_duration` của từng chương.

   Đổi tên hay tạo lại audio sau bước này không ảnh hưởng tới job. Cách này cũng giữ dòng lệnh ffmpeg ngắn trên Windows. Hai trăm chương với 64 kbit/s chiếm khoảng 100 MB và được xoá khi job kết thúc, dù thành công hay thất bại.
3. **Tính mốc** từ độ dài: chương `i` bắt đầu ở `Σ_{k<i}(d_k + gap)`, tổng `T = Σ d_k + (n−1)·gap`. Từ đó sinh:
   - `chapters.ffmeta`: `;FFMETADATA1`, mỗi chương một `[CHAPTER]` với `TIMEBASE=1/1000`, `START`, `END` và `title`. Trong tiêu đề phải thoát `=`, `;`, `#`, `\` và xuống dòng.
   - `video.srt`: cộng mốc của từng `.srt` chương với giờ bắt đầu của chương đó và đánh số lại từ 1. Hàm thuần nằm trong `core/subtitles`.
4. **Danh sách lặp:**
   - `video.list` (concat demuxer) là danh sách video nguồn lặp lại theo thứ tự tới khi tổng độ dài ≥ `T`;
   - `sound.list` làm tương tự cho âm thanh nền (khi có).

   Dùng danh sách lặp thay cho `-stream_loop`, để lặp được cả một danh sách nhiều file.
5. **Hai bước ffmpeg** *(sửa 2027-01-02: bản đầu là một lượt ffmpeg; xem `docs/superpowers/plans/2027-01-02-tang-toc-tao-video.md`)*. Bước 1 chia dòng thời gian thành các đoạn 10 phút khớp biên khung AAC; mỗi đoạn là một tiến trình ffmpeg (trộn và mã hoá ra ADTS), nhiều đoạn chạy cùng lúc. Bước 2 nối các đoạn thành `audio.aac`, rồi một ffmpeg chép thẳng hình và tiếng vào `.mp4`. Các gạch dưới đây tả đầu vào, chuỗi lọc và đầu ra của cả hai bước:
   - đầu vào: `video.list` (chép thẳng hình; lấy tiếng gốc khi `original > 0`), `sound.list` (khi có), các chương mp3 và `chapters.ffmeta`;
   - giọng đọc: mỗi chương `aresample=48000,aformat=…stereo`, cắt hoặc đệm về đúng `d_k + gap` (`apad=whole_dur` rồi `atrim`), nối bằng filter `concat`;
   - trộn: `volume` riêng cho từng lớp, `amix=normalize=0:duration=first` với giọng đọc làm đầu vào đầu tiên, rồi `alimiter`. Lớp có âm lượng 0 thì không đưa vào trộn (tiếng gốc 0 % là trường hợp thường gặp);
   - đầu ra: `-map 0:v -c:v copy`, tiếng `aac` 48 kHz stereo 160 kbit/s, `-map_chapters` từ ffmeta, `-t T`, ghi vào `.work/video-<jobId>/out.part.mp4`;
   - chuỗi lọc rất dài nên được ghi ra file (`-/filter_complex <file>` trên ffmpeg 7), không đặt trên dòng lệnh.
   - Tiến độ lấy từ `-progress pipe:1` so với `T`, ghi vào `progress_ms` mỗi giây.
   - Không dùng `+faststart`: nó chép lại cả file vài GB, mà trình phát trên máy không cần.
6. **Kiểm đầu ra:**
   - ffprobe cho thấy độ dài sai khác `T` không quá 0,5 giây;
   - có đúng `n` mốc chương;
   - có một luồng hình và một luồng tiếng.

   Sai thì job lỗi, không xuất file.
7. **Xuất:**
   - Tên: `Chương <from>–<to>`, số đệm 5 chữ số như tên audio chương (`Chương 00001–00020`), dùng gạch nối en dash.
   - Đã có file trùng tên trong `video/` (hoặc dòng `videos` trùng `file`) thì thêm hậu tố ` (2)`, ` (3)`… Không bao giờ ghi đè.
   - Chuyển `out.part.mp4` → `video/<tên>.part.mp4` → đổi tên thành `<tên>.mp4`; tương tự cho `.srt`.
   - Ghi dòng `videos` và `video_jobs.video_id` trong một giao dịch có kiểm khoá worker (như `publish` của chương).
   - Truyện bị xoá trong lúc chạy: bỏ kết quả và kết thúc job `xong` với ghi chú "truyện đã bị xoá" (giống chương bị xoá).
8. **Dọn** `.work/video-<jobId>/` trong mọi trường hợp. `sweepWork` cũng xoá thư mục `video-*` của job không còn chạy, phòng khi tiến trình chết.

**Sự kiện hàng chờ mới** (`QueueEvent`):
- `{ event: "video-started", jobId, story }`;
- `{ event: "video-progress", jobId, doneMs, totalMs }`;
- `{ event: "video-done", jobId, file }`;
- `{ event: "video-failed", jobId, error }`.

Thông báo hệ thống khi cửa sổ ẩn đi theo luật của `queue-notify.ts`.

**Màn hình Job:**
- Dòng job video: "Video · <truyện> · chương a–b", thanh tiến độ theo thời lượng ("1:12:05 / 4:12:00"), cùng các nút tạm dừng, huỷ và chạy lại như job thường.
- Trang chi tiết job video không có danh sách chương; nó hiện bản trộn (tên tài nguyên và âm lượng), tên file và lỗi nếu có.

### 4.5 Màn hình truyện

- Thêm nút "Tạo video" vào hàng nút.
- Thêm mục "Video đã tạo" dưới danh sách chương, chỉ hiện khi có ít nhất một video. Mỗi dòng gồm tên file, khoảng chương, số chương, thời lượng, ngày tạo, và "không còn file" khi file đã mất. Có nút "Mở thư mục video" (`ensureVideoDir` + `shell.openPath`) và nút "Bỏ khỏi danh sách" cho dòng mất file.
- Xoá truyện thì xoá luôn `video/` cùng thư mục truyện, như hiện nay với `out/`. Hộp xác nhận xoá truyện thêm dòng "và N video" khi có.

### 4.6 Nghe thử 30 giây (giai đoạn 7b)

- `previewMix` chạy ffmpeg trong main, không qua hàng chờ (việc nhỏ, dưới một giây). Nó trộn 30 giây đầu của chương đầu tiên trong `ready` (chương ngắn hơn thì lấy cả chương) với cùng chuỗi lọc âm thanh của job. Không cần video nguồn.
- ffmpeg ghi mp3 ra stdout và lệnh trả `{ dataUrl }`, như nghe thử giọng ở Cài đặt; renderer phát bằng Web Audio (`useSamplePlayer`). *(Sửa 2026-12-16: bản đầu ghi `.work/preview/<uuid>.mp3` rồi đọc lại bằng `previewAudio(token)`; bỏ vì không cần giữ file.)*
- Đầu vào được chép vào `.work/preview-<uuid>/` và xoá ngay khi xong. Mỗi hộp chỉ có một bản nghe thử: bản mới huỷ bản cũ. Đổi âm lượng, đổi khoảng hoặc đóng hộp thì dừng phát.
- 7b cũng là nơi **đo thật**: video 4 giờ (20 chương, 2 video nguồn, 1 âm thanh nền) trên Windows thật, ghi thời gian vào ROADMAP; tua và nhảy mốc chương trên VLC và MPC-HC, nghe ở chỗ nối và chỗ quay vòng. Nếu vượt "vài phút" (mục tiêu: ≤ 5 phút) thì 7b sửa.

### 4.7 Ranh giới module

- `core/media/video.ts`, mới: các hằng số chuẩn hoá, `normalizeVideo`, `normalizeSound`, `probeAsset`, các hàm dựng đối số ffmpeg (thuần, unit test được) và `renderVideo`. Module này không import `core/library`.
- `core/subtitles`: `concatSrt(parts: { srt: string; offsetMs: number }[]): string`, là hàm thuần.
- `core/library/assets.ts`, mới: thao tác kho (thêm, đổi tên, xoá, việc tiếp theo, ghi kết quả) và `runAssetPrep(lib, { tools, signal, onEvent })`.
- `core/library/video.ts`, mới: `VideoMix`, `videoPreview`, `createVideoJob`, `runVideoJob` (worker gọi), danh sách và bỏ video. `library.ts` đã hơn 2.000 dòng, nên phần mới không thêm vào đó ngoài vài dòng uỷ quyền.
- `main`: lệnh IPC mới trong `api.ts`, hộp chọn file mới trong `Dialogs` (`pickVideoFiles`, `pickSoundFiles`), `Controller.scheduleAssetPrep` theo mẫu của `runDownloads`.
- Renderer: `AssetsScreen.tsx`, `VideoDialog.tsx`, mục video trong `StoryScreen.tsx`, dòng video trong `JobsScreen.tsx`. Logic hiển thị (gom dải chương, định dạng thời lượng, nhãn trạng thái tài nguyên) nằm trong `view.ts` và có unit test.

## 5. Kiểm thử

- **Unit (core):**
  - các hàm dựng đối số và danh sách lặp;
  - tính mốc và `concatSrt`;
  - thoát ký tự trong ffmeta;
  - quy tắc của `videoPreview` (ready / needAudio / skipped);
  - đặt tên tránh trùng;
  - migration 11 → 12;
  - xoá tài nguyên đang dùng bị từ chối.
- **ffmpeg thật trên CI** (Linux và Windows, đã có ffmpeg trong `npm ci`): dùng video nguồn và âm thanh nền **tạo bằng `lavfi`** trong test (`testsrc2`, `sine`), không commit file media.
  - Chuẩn hoá ra đúng thông số (probe codec, kích thước, fps, có tiếng).
  - Ghép 3 chương giả (audio từ provider fake) với 2 video nguồn ngắn hơn tổng độ dài, để buộc có quay vòng: độ dài đúng `T` ± 0,5 giây, đúng 3 mốc với đúng `START`, có `.srt` nối liền.
  - **Lệch tích luỹ:** ghép 20 chương ngắn, mốc chương cuối trong `.srt` khớp `Σ(d+gap)` tới mức mili giây, vì nó được tính chứ không đo.
- **Worker:** tạm dừng, huỷ và ngắt giữa lượt ffmpeg (dùng `signal`) không để lại `.part` trong `video/` và dọn `.work/video-*`. Chạy lại thì ra đúng một file.
- **E2e** `scripts/e2e/flows/video.mjs`:
  - thêm một video nguồn và một âm thanh nền (file tạo bằng ffmpeg lúc chạy test);
  - chờ "sẵn sàng";
  - mở "Tạo video" trên truyện có 3 chương audio;
  - tạo video;
  - chờ job xong;
  - thấy dòng trong "Video đã tạo" và file trên đĩa.
- **Hiệu năng** (đo, không chặn CI): test ghép 1 giờ giọng đọc giả, in thời gian ra log. Con số thật trên Windows được đo ở 7b.

## 6. Thứ tự làm

**7a:**
1. Schema 12.
2. `core/media/video.ts`: chuẩn hoá và probe.
3. Kho: core, vòng nền trong `Controller`, IPC, màn hình "Tài nguyên".
4. Tính mốc, `concatSrt`, `renderVideo`.
5. `videoPreview`, `createVideoJob`, nhánh worker.
6. Hộp "Tạo video", mục "Video đã tạo", dòng job video.
7. E2e.
8. Tài liệu: ROADMAP, AGENTS, `thiet-ke-he-thong.md`.

**7b:** nghe thử 30 giây; đo và sửa trên Windows thật; kiểm VLC và MPC-HC.

## 7. Rủi ro đã biết

- **Dung lượng:** video 720p CRF 23 cho cảnh tĩnh, chuyển động chậm thường khoảng 1–2 Mbit/s, tức 2–4 GB cho 4 giờ. Hộp tạo video không cảnh báo dung lượng ở 7a; nếu thành vấn đề thì 7b thêm ước tính.
- **Chuẩn hoá video nguồn 4K dài** có thể mất vài phút. Việc này chỉ làm một lần và chạy ở nền, nên chấp nhận được.
- **Máy bận khi chuẩn hoá trùng lúc với job video:** hai tiến trình ffmpeg chạy song song. Chấp nhận, vì chuẩn hoá chỉ xảy ra khi người dùng vừa thêm tài nguyên.
- **Mốc chương** dùng metadata chương của MP4 (cách ffmpeg ghi). VLC và MPC-HC đọc được loại này, nhưng mới kiểm bằng ffprobe; 7b kiểm bằng mắt.
- **Đọc chuỗi lọc từ file:** `-/filter_complex` là cú pháp của ffmpeg ≥ 7. ffmpeg-static 5.3.0 đi kèm **khác nhau theo hệ điều hành**: Linux là 7.0.2, Windows là 6.1.1 (gyan essentials, cũng là bản installer chép vào `resources\tools`). Vì vậy lúc bắt đầu job, kiểm `-version`: bản ≥ 7 dùng `-/filter_complex`, bản 6 hoặc không đọc được số (build `git-…`, `N-…`, build theo ngày) dùng `-filter_complex_script` (bản 6–8 đều nhận). Bản < 6 báo lỗi rõ ràng "Cần ffmpeg 6 trở lên".

## 8. Để lại cho người xây dựng

- Cách viết chính xác chuỗi lọc (chỉ cần thoả 4.4 bước 5 và các test của mục 5).
- Hình thức hiển thị trong màn hình "Tài nguyên" và hộp "Tạo video", theo phong cách giao diện hiện có (`kit.tsx`, `styles.css`).
- Có hay không cho kéo thả để sắp lại danh sách hình và nền (nút ↑↓ là đủ).
