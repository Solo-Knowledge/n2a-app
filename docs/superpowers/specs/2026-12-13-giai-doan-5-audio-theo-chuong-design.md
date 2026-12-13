# n2a — Giai đoạn 5: Audio theo chương

Ngày: 2026-12-13
Liên quan: [Roadmap](../../ROADMAP.md) (giai đoạn 5) · [Định hướng mới](2026-12-13-dinh-huong-moi-design.md) (mục 5.2) · [Giữ cache giọng đọc](2026-12-04-file-tam-giu-lai-design.md) · [Popup sửa truyện](2026-12-04-sua-truyen-preview-va-nen-design.md)

Ký hiệu: phần không ghi chú là **quyết định của người dùng**; *(quyết định của Claude)* là lựa chọn của người viết spec, người xây dựng có thể đổi nếu có lý do và ghi lại.

## 1. Mục đích

Người dùng nghe truyện ở nền bằng trình phát ngoài. Video theo chương (một ảnh tĩnh + giọng đọc) nặng mà không thêm gì cho việc nghe. Giai đoạn này đổi đầu ra của mỗi chương thành **`.mp3` + `.srt`**. Đây là nền cho Discover (giai đoạn 6: truyện hàng nghìn chương, tạo audio theo khoảng) và video ghép (giai đoạn 7: ghép audio các chương, cần thời lượng từng chương).

Cùng lúc, **schema `library.db` được viết lại từ đầu**: người dùng chưa có thư viện thật (chốt 2026-12-13), nên thay vì thêm một migration vá, 8 migration cũ được gộp thành một schema sạch. Thư viện tạo bởi bản cũ bị từ chối với thông báo rõ.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- Mỗi chương ra `out/<vị trí 5 số> - <tiêu đề>.mp3` và `.srt` cùng tên.
- Trạng thái chương: chưa có audio, có audio, lệch, mất file. Lý do lệch: nội dung, giọng/tốc độ. Không còn lý do "nền".
- Bỏ nền video của truyện khỏi lõi, IPC và UI. Thumbnail giữ nguyên (hiện trong app, ảnh bìa AI vẫn dùng).
- Schema mới một bước, không còn cột hay bảng của tính năng đã bỏ.
- Tạo job audio theo khoảng chương: hai ô "Từ chương … đến chương …", và shift+click trên ô chọn để chọn liền một dải.
- Lưu thời lượng audio của mỗi chương.

**Không làm**
- Chuyển đổi thư viện cũ, đọc dữ liệu `video_*` cũ, xoá file `.mp4` cũ.
- Video ghép, kho `assets/` (giai đoạn 7). Discover, nguồn truyện, trạng thái chương "bị khoá/chưa tải" (giai đoạn 6).
- Đổi pipeline TTS: làm sạch, chia đoạn, thử lại, kiểm độ phủ, cache chunk, phụ đề giữ nguyên.
- Đổi cách giữ cache giọng đọc (chỉ đổi tên khái niệm trong code và UI, mục 3.6).

**Phản mục tiêu**
- Mở được thư viện cũ rồi hiện sai trạng thái, hoặc ghi đè/xoá file của nó. Thư viện cũ phải bị từ chối **trước khi ghi gì** vào nó.
- Audio `.mp3` thiếu hoặc lặp nội dung so với phụ đề, hay `.mp3` mới nằm cạnh `.srt` cũ (giữ đúng thứ tự ghi của spec 1b).
- Trình phát ngoài (VLC, MPC-HC) tua lệch hoặc báo sai thời lượng.
- Hai khái niệm "audio của chương" (`.mp3` đã xuất) và "giọng đọc đã lưu" (cache chunk) dùng chung một chữ trong UI hay code.
- Khoảng chương bao gồm chương đã có audio đúng rồi đem tạo lại một cách âm thầm.

## 3. Thiết kế

### 3.1 Schema mới (gộp migration)

`MIGRATIONS` trong `src/core/library/store.ts` chỉ còn **một phần tử**, tạo toàn bộ schema hiện hành. `SCHEMA_VERSION` **không** lấy từ `MIGRATIONS.length` nữa mà là:

```ts
/** Phiên bản đầu tiên của schema gộp (giai đoạn 5). Thư viện có user_version thấp hơn được tạo bởi bản cũ. */
const BASE_VERSION = 9;
export const SCHEMA_VERSION = BASE_VERSION + MIGRATIONS.length - 1;
```

Bước `i` của `MIGRATIONS` đưa `user_version` lên `BASE_VERSION + i`. Hàm `migrate` đổi theo; logic đọc lại `user_version` trong giao dịch giữ nguyên. Quy tắc "không sửa migration cũ" áp dụng lại từ phiên bản 9.

Schema (khác biệt so với hiện tại, sau 8 migration):

| Bảng | Giữ | Bỏ | Thêm / đổi |
|---|---|---|---|
| `settings` | `voice`, `rate`, `provider`, `auto_job`, `queue_paused`, `pause_reason`, `work_keep_hours` | `notice` (thông báo một lần sau khi bỏ Azure/Google/OpenAI) | — |
| `stories` | `slug`, `name`, `source_url`, `thumbnail_file`, `thumbnail_auto`, `provider`, `voice`, `rate`, `description`, `sort_order`, `created_at` | `bg_file`, `bg_hash`, `bg_from_thumbnail` | — |
| `chapters` | `position`, `title`, `source_url`, `text_hash`, `created_at`, `updated_at`, `wanted_file`, `rename_pending`, `work_*` (7 cột) | `video_*` (8 cột, gồm `video_bg_hash`) | `audio_file`, `audio_text_hash`, `audio_provider`, `audio_voice`, `audio_rate`, `audio_duration`, `audio_at` |
| `jobs`, `job_items`, `worker`, `pending_deletes` | nguyên | — | — |
| `listen_positions` | — | đã bị drop ở migration 3, không tạo lại | — |

- `provider` của `settings` là `NOT NULL DEFAULT 'edge'` như hiện tại. `stories.provider` và `stories.voice` cùng null hoặc cùng có giá trị.
- `audio_provider` là `NOT NULL` khi `audio_file` khác null: không còn trường hợp "video cũ không ghi provider thì coi là Edge" (`?? "edge"` trong `outdatedReasons` bị bỏ). *(quyết định của Claude: ràng buộc bằng `CHECK` hay chỉ bằng code là việc của người xây dựng.)*
- Chỉ mục giữ như cũ (`chapters_story`, `chapters_url`, `job_items_job`, `job_items_chapter`).
- `Library.takeNotice`, `api.takeNotice` và lời gọi trong `App.tsx` bị xoá cùng cột `notice`.

### 3.2 Thư viện cũ bị từ chối

- Thêm `LibraryTooOld` trong `src/core/library/errors.ts` cạnh `LibraryTooNew` (thêm vào `ErrorCode`, `LibraryErrorLike`, `errorCode`). Thông báo: "Thư viện này được tạo bởi bản n2a cũ và không mở được bằng bản này. Hãy chọn hoặc tạo một thư mục thư viện mới."
- `openDb`: nếu file tồn tại và `0 < user_version < BASE_VERSION` thì ném `LibraryTooOld` **trước khi mở ở chế độ ghi** (cùng chỗ kiểm `LibraryTooNew`, dùng `readVersion` chỉ đọc). `user_version = 0` là file DB rỗng/mới tạo, migrate bình thường như hiện nay.
- `Controller` có trạng thái `{ kind: "too-old", path }` giống `too-new`. UI (màn hình chọn thư viện) hiện thông báo trên và cho chọn thư mục khác, như cách đang xử lý `too-new`.
- n2a **không xoá, không đổi tên** gì trong thư viện cũ.

### 3.3 Pipeline ra `.mp3`

- `src/core/media/ffmpeg.ts`: thêm `encodeAudio(tools, { pcm, durationMs, output }, signal)` thay cho `encodeVideo`. Xoá `encodeVideo`, `probeImage` (nếu không còn ai dùng; `thumbnail` và ảnh bìa AI dùng gì thì giữ cái đó), hằng `VIDEO_WIDTH/HEIGHT`, `MAX_GIF_FPS`, kiểu `ImageInfo` nếu không còn ai dùng.
- Thông số *(quyết định của Claude)*: `-c:a libmp3lame -b:a 64k -ac 1 -ar 24000` (CBR, mono, cùng tần số lấy mẫu với PCM `SAMPLE_RATE`), độ dài đặt bằng `-t` từ PCM như hiện nay, `-f mp3`. Lý do: CBR cho trình phát tua chính xác và thời lượng đúng; 64 kbps mono đủ rõ cho giọng nói, khoảng 28 MB cho một giờ.
- `convert()` trong `src/core/pipeline.ts`: bỏ tuỳ chọn `image`; `output` là đường dẫn `.mp3`. Đổi chú thích và tên biến nhắc "video", "mp4".
- `src/core/output-files.ts`: `publishPair` và các hàm tên `partMp4Path` đổi để nhận phần mở rộng của file chính (hoặc gắn cứng `.mp3`, người xây dựng chọn). Thứ tự 5 bước ghi giữ nguyên.
- Worker (`src/core/library/worker.ts`): bỏ đọc `story.bg_file` và `probeImage`; file tạm trong `.work` là `audio.mp3`/`audio.srt` (dọn khi publish lỗi như hiện nay với `video.mp4`); `publish` chuyển `.mp3` + `.srt` vào `out/` và ghi `audio_*`. Sự kiện `chapter-done` mang `file: "<tên>.mp3"`.
- **`libmp3lame` đã có:** `ffmpeg-static` 5.3.0 có `libmp3lame` trên cả Linux (ffmpeg 7.0.2) và Windows (6.1.1 essentials), và `ffmpeg.test.ts` đã kiểm trên cả hai OS (`thiet-ke-he-thong.md`, bảng phụ thuộc). Khi bỏ `encodeVideo`, test đó bỏ `libx264` khỏi danh sách nếu không còn ai dùng, giữ `libmp3lame`. E2e bộ cài (`installer-windows.mjs`) chuyển xong một chương ra `.mp3` là bằng chứng cuối.
- `audio_duration` lấy từ độ dài PCM như `video_duration` hiện nay, không probe lại file `.mp3` *(quyết định của Claude)*.

### 3.4 Trạng thái, lệch, đổi tên file trong lõi

- `ChapterState`: `"chua-co-audio" | "co-audio" | "lech" | "mat-file"`. `OutdatedReason`: `"noi-dung" | "giong-toc-do"`.
- Mọi truy vấn `video_file IS NOT NULL` → `audio_file IS NOT NULL`; kiểm file tồn tại dùng `.mp3`.
- Đổi tên khi đổi thứ tự/tiêu đề (`syncNames`, bước khôi phục `.tmp-<id>.*`), `removeOutFiles`, và bộ lọc đường dẫn của `pending_deletes` (regex `(mp4|srt)`) đổi sang `.mp3`. Vì thư viện cũ bị từ chối, trong `out/` của thư viện mới không bao giờ có `.mp4` do n2a tạo; không cần xử lý trường hợp lẫn.
- Kết quả trả ra ngoài: `videoFile` → `audioFile`, `withVideo` → `withAudio`, `deletedVideo` → `deletedAudio`, `deletedVideos` → `deletedAudios` (hoặc tên tương đương), `videoCount` → `audioCount`. `durationS` lấy từ `audio_duration`.
- `addStory`, `setStory`, `previewStory`, `getStory`: bỏ `background`, `backgroundFromThumbnail` và mọi xử lý file `background.*`. `previewStory` chỉ còn đếm lệch vì giọng/tốc độ.
- `createJob({ missing: true })` dùng `audio_file`.

### 3.5 Job theo khoảng chương

**Lõi** *(quyết định của Claude: đặt logic chọn chương trong lõi, không trong renderer, để giai đoạn 6 thêm quy tắc "bỏ qua chương không có nội dung" ở một chỗ)*:
- `createJob({ story, range: { from, to } })`, `from` và `to` là **vị trí** (số thứ tự hiện trên màn hình, từ 1), gồm cả hai đầu. `from > to`, ngoài `1..số chương`, hoặc không phải số nguyên → `InputError` với câu rõ.
- Chọn các chương trong khoảng có trạng thái **khác** `co-audio` (tức chưa có audio, lệch, mất file). Chương `co-audio` không vào job.
- Trả thêm `alreadyDone: number` (số chương bỏ qua vì đã có audio đúng), ngoài `skipped` (đã nằm trong job khác) như `createJobFrom` đang làm. Mọi chương trong khoảng đều đã có audio đúng → `InputError` "Các chương N–M đều đã có audio."
- Giai đoạn 6 sẽ thêm lý do bỏ qua "không có nội dung" vào đây. Giai đoạn 5 không dựng sẵn gì cho việc đó ngoài cấu trúc kết quả có thể thêm trường.

**IPC:** `createJob` của `src/shared/ipc.ts` và `api.ts` nhận thêm dạng khoảng (hoặc thêm `createRangeJob(slug, from, to)`; người xây dựng chọn).

**UI** (`StoryScreen.tsx`, thanh công cụ):

```
[Tạo audio chương chưa có]  Từ chương [  12 ] đến [ 240 ]  [Tạo audio (215 chương)]   [Tạo job từ chương đã chọn (3)]   … [+ Thêm chương .txt]
```

- Hai ô số (`type="number"`, `min=1`, `max=số chương`). Nút bị tắt khi khoảng không hợp lệ hoặc không có chương nào cần làm.
- Nhãn nút đếm sẵn số chương sẽ vào job, tính từ `chapterList` đang có (trạng thái khác `co-audio`); nếu có chương bị bỏ qua vì đã có audio thì thêm "(bỏ qua N đã có)". Số chính xác do lõi quyết định lúc tạo; sau khi tạo, thông báo nói rõ số chương đã vào job, số đã có, số nằm trong job khác.
- Ô không tự điền; sau khi tạo job thì giữ nguyên giá trị *(quyết định của Claude)*.
- Số trên nhãn nút không trừ chương đang nằm trong job khác (renderer chỉ biết trạng thái chương); thông báo sau khi tạo mới là số đúng *(quyết định của Claude)*.

**Shift+click** trên ô chọn của danh sách chương:
- Click thường: bật/tắt một chương như hiện nay, và ghi nhớ chương đó làm **mốc**.
- Shift+click một chương khác: mọi chương từ mốc tới chương đó (theo thứ tự đang hiện) được đặt cùng trạng thái mà chương vừa click chuyển sang (chọn hết hoặc bỏ chọn hết). Mốc giữ nguyên.
- Không có mốc (chưa click lần nào, hoặc mốc đã bị xoá) thì shift+click như click thường.
- Mốc nhớ theo id chương, không theo vị trí: kéo thả đổi thứ tự xong thì dải tính theo thứ tự mới *(quyết định của Claude)*.
- Phím: không đổi (Space trên ô chọn vẫn bật/tắt một chương).

### 3.6 Đổi tên "giọng đọc đã lưu" để không lẫn với "audio"

Hiện `audioBadge`, trường `audio`/`audioExpiresAt` trên chương, `noteAudioReady`, nhãn "Có âm thanh · còn ~N giờ" đều nói về **cache chunk giọng đọc** (spec giữ cache giọng đọc). Từ giai đoạn này "audio" là file `.mp3` của chương.

- Code *(quyết định của Claude)*: `audio` → `voiceCache`, `audioExpiresAt` → `voiceCacheExpiresAt`, `audioBadge` → `voiceCacheBadge`, `noteAudioReady` → `noteVoiceReady`, `onAudioReady` → `onVoiceReady`, `videoBadge` → `chapterBadge` (hoặc `audioBadge` sau khi tên cũ đã được giải phóng).
- UI: "Có âm thanh · còn ~N giờ" → "Đã lưu giọng đọc · còn ~N giờ"; "Có âm thanh" → "Đã lưu giọng đọc"; "Âm thanh chưa đủ" → "Giọng đọc lưu chưa đủ"; "Cần tạo TTS mới" giữ.

### 3.7 UI còn lại

- Nhãn trạng thái chương: "Có audio", "Chưa có audio", "Mất file audio", "Lệch: nội dung, giọng/tốc độ".
- Màn hình truyện: "Mở thư mục video" → "Mở thư mục audio" (vẫn mở `out/`); "Convert chương chưa có video" → "Tạo audio chương chưa có"; "x/y có video" → "x/y có audio".
- Thẻ truyện ở thư viện và khay hệ thống (`tray-model`): mọi chữ "video" chỉ audio chương đổi thành "audio".
- Hộp xác nhận xoá chương/truyện: "video" → "audio".
- **Popup sửa truyện (`StoryDialog.tsx`)**: bỏ ô chọn nền, ô "dùng thumbnail làm nền", xem trước nền, `bgHint`; `lagReasons` không còn `background`. Các hàm trong `view.ts` chỉ phục vụ nền (`backgroundShown`, `bgFromThumbSend`, `bgHint`, phần `bg` của `storyFormDirty`/`storyPatch`/`previewArgs`) bị xoá cùng test. `api.storyBackground` và handler IPC tương ứng bị xoá.
- Tìm hết chữ "video" trong `src/renderer`, `src/main`, `src/shared`: chữ nào nói về đầu ra của chương thì đổi; không còn chữ nào khác (video ghép chưa có).

### 3.8 Test, e2e, smoke

- Test lõi đang dựng thư viện qua chuỗi migration hay đọc `user_version` (`open.test.ts`, `library.test.ts`, `multiprocess.test.ts`, `controller.test.ts`): viết lại theo schema gộp. Thêm test:
  - DB có `user_version` 1–8 → `LibraryTooOld`, file không bị đổi (so byte hoặc `mtime` + `user_version` sau khi từ chối).
  - DB rỗng (`user_version = 0`) và thư mục mới → schema phiên bản 9.
  - DB phiên bản lớn hơn `SCHEMA_VERSION` → `LibraryTooNew` như cũ.
- Test pipeline/ffmpeg: đầu ra là MP3 mono 24 kHz, thời lượng khớp PCM (sai lệch dưới 0,1 s); `.srt` cạnh `.mp3`.
- Test khoảng chương (lõi): biên, khoảng ngược, ngoài phạm vi, chương đã có audio bị bỏ qua và đếm, chương nằm trong job khác.
- Test `view.ts` cho logic shift+click (tách thành hàm thuần, ví dụ `rangeToggle(selected, ids, anchor, clicked)`) và cho số đếm của nút khoảng.
- E2e và smoke (`scripts/smoke.mjs`, `scripts/e2e/app.mjs`, `flows/*.mjs`, `packaged.mjs`, `installer-windows.mjs`, `lib/lib-tools.ts`): đổi `co-video` → `co-audio`, `.mp4` → `.mp3`; bỏ mọi bước nền trong `flows/story-dialog.mjs`; thêm một flow tạo job theo khoảng chương qua UI.

### 3.9 Tài liệu

- `docs/nghiep-vu.md`: đầu ra `.mp3`, bỏ nền, lý do lệch còn hai.
- `docs/thiet-ke-he-thong.md`: schema mới, `BASE_VERSION`, `LibraryTooOld`, `encodeAudio`.
- README: "audio" thay "video" ở phần dùng hằng ngày; ghi rõ thư viện tạo bởi bản trước giai đoạn 5 không mở được.
- AGENTS.md: dòng "New direction" và mọi chỗ nói đầu ra `.mp4`.
- ROADMAP: đánh dấu giai đoạn 5, gắn link spec/plan.
- Spec popup sửa truyện: ghi một dòng đầu file rằng phần nền đã bỏ ở giai đoạn 5.

## 4. Thứ tự làm *(quyết định của Claude)*

1. `encodeAudio` và test đầu ra MP3.
2. Schema gộp, `LibraryTooOld`, test mở thư viện.
3. Lõi: `audio_*`, bỏ nền, trạng thái và lý do lệch, đổi tên file, worker, `convert`.
4. Đổi tên "giọng đọc đã lưu".
5. Job theo khoảng chương (lõi, IPC).
6. UI: nhãn, popup sửa truyện, hai ô khoảng, shift+click, màn hình thư viện cũ.
7. E2e, smoke, tài liệu.

## 5. Điều kiện hoàn thành

1. `npm run check` xanh trên Linux; CI `check` xanh trên ubuntu và `windows-latest`, `e2e-app` xanh, workflow `Installer` xanh với chương chuyển ra `.mp3` + `.srt`.
2. Test bộ mã hoá của `ffmpeg.test.ts` (có `libmp3lame`) vẫn xanh trên cả hai nền.
3. Mở thư mục có `library.db` cũ (phiên bản 1–8) thì app báo thư viện cũ, cho chọn thư mục khác, và file `library.db` không bị đổi.
4. Thư viện mới: thêm chương `.txt`, tạo audio, chương thành "Có audio"; file `out/00001 - <tiêu đề>.mp3` mở được bằng trình phát, `.srt` cạnh nó; đổi thứ tự thì cả hai đổi tên.
5. Đổi giọng hoặc tốc độ, hay sửa nội dung, thì chương hiện "Lệch" đúng lý do; không còn lý do "nền".
6. Popup sửa truyện không còn phần nền; thumbnail và ảnh bìa AI vẫn chạy.
7. Khoảng chương: nhập 2–5 trên truyện có chương 3 đã có audio đúng thì job gồm 2, 4, 5 và thông báo nói bỏ qua 1 chương đã có. Shift+click chọn liền một dải.
8. `rg -n "video_|bg_hash|bg_file|backgroundFromThumbnail|encodeVideo|co-video|chua-co-video" src scripts` không còn kết quả.

## 6. Rủi ro

- **Viết lại test migration làm mất kiểm tra hai tiến trình migrate cùng lúc** (CB-04, `multiprocess.test.ts`). Test đó phải giữ, chạy trên schema gộp.
- **Sót chữ "video" trong UI** làm người dùng tưởng còn video theo chương. Điều kiện 8 và lệnh tìm ở mục 3.7 là lưới an toàn.

## 7. Để lại cho người xây dựng

- Tên cụ thể của hàm, kiểu, trường trả ra ngoài (các tên ở trên là đề xuất).
- `publishPair` nhận phần mở rộng hay gắn cứng `.mp3`.
- Ràng buộc `audio_provider` bằng `CHECK` hay bằng code.
- Một hàm IPC cho khoảng chương hay mở rộng `createJob`.
- Cách hiện màn hình "thư viện cũ" (dùng lại bố cục `too-new`).
