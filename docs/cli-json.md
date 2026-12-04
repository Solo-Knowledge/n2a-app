# Hợp đồng `--json` và mã thoát của CLI thư viện

> Giai đoạn 2. Đây là hợp đồng giữa n2a và crawler: định dạng dưới đây không đổi nếu không đổi phiên bản chính. Xem [spec giai đoạn 2](superpowers/specs/2026-11-30-n2a-phase-2-design.md) mục 3.9.

## Quy ước chung

- Mọi lệnh thư viện nhận `--json`. Khi đó **stdout chỉ có đúng một đối tượng JSON** (một dòng, UTF-8), riêng `n2a run` in **một dòng JSON cho mỗi sự kiện**. Tiến độ và thông báo cho người đọc đi ra stderr.
- Đối tượng in ra chính là kết quả của thao tác trong `src/core/library` (không có tầng định dạng riêng). Khoá viết `camelCase`; mã trạng thái bằng tiếng Việt không dấu.
- Văn bản chương nên đưa qua file hoặc stdin (`-`), đọc dạng byte UTF-8, không phụ thuộc code page của `cmd.exe`.
- Chọn thư viện: `--library <thư mục>` → biến `N2A_LIBRARY` → cấu hình do `n2a library init` ghi (`%APPDATA%\n2a\config.json`, hoặc `$XDG_CONFIG_HOME/n2a/config.json`; `N2A_CONFIG_DIR` đổi thư mục cấu hình).

## Lỗi

Khi lỗi, stdout vẫn có đúng một đối tượng (với `run`, đó là dòng cuối):

```json
{"error":{"code":"NotFound","message":"Không có truyện 'abc'."}}
```

| `code` | Mã thoát | Ý nghĩa |
|---|---|---|
| `InputError`, `UsageError`, `NotFound`, `LibraryTooNew`, `FFmpegMissing` | 2 | Lỗi đầu vào hoặc môi trường (gồm id/slug không có, thư viện mới hơn chương trình) |
| `ProcessingError` | 1 | Lỗi xử lý |
| `Busy` | 3 | Worker khác đang chạy |

Mã thoát chung: `0` thành công · `1` lỗi xử lý · `2` lỗi đầu vào/môi trường · `3` bận · `130` bị ngắt (Ctrl+C).

## Kết quả các lệnh

| Lệnh | Đối tượng |
|---|---|
| `library init` | `{ path, created }` |
| `defaults show` | `{ provider, voice, rate, autoJob, workKeepHours }` |
| `settings set` | như `defaults show` (cờ: `--auto-job on\|off`, `--keep-hours N` là số giờ giữ file tạm, 0–720, 0 = không giữ; cần ít nhất một cờ) |
| `defaults set` | như `defaults show` + `affectedChapters`, `affectedStories`, `warnings` (cờ: `--provider P --voice V --rate R`, và `--keep <slug>` lặp được, xem dưới) |
| `story add` | `{ id, slug, name, description, thumbnail, thumbnailGenerated, background, backgroundFromThumbnail, warnings }` |
| `story list` | `[ { id, slug, name, description, sourceUrl, chapters, withVideo, outdated } ]` |
| `story show` | thông tin truyện (xem dưới) + `chapterList` (mảng trạng thái chương) |
| `story set` | thông tin truyện (xem dưới) + `affectedChapters`, `warnings` |
| `story summarize` | `{ slug, description, chaptersUsed, truncated, saved }` (cờ `--save`: lưu luôn mô tả; xem dưới) |
| `story cover` | `{ slug, prompt, files: [đường dẫn], used: đường dẫn \| null }` (cờ `--style S --prompt P --count N --out DIR --use N`; xem dưới) |
| `story delete` | `{ slug, deletedChapters, deletedVideos, warnings }` |
| `chapter add` | `{ id, slug, action: "added" \| "updated" \| "unchanged", jobId, warnings }` |
| `chapter update` | `{ id, action: "updated" \| "unchanged", state }` |
| `chapter show` | trạng thái chương + `story`, `inJob`, `text` (khi có `--text`) |
| `chapter set` / `move` / `delete` | `{ id, … , warnings }` |
| `status` | `{ defaults, queue, stories: [ { slug, name, chapters: [trạng thái chương] } ] }` |
| `job create` | `{ jobId, chapters: [id], skipped: [ { chapterId, jobId, reason } ] }` |
| `job list` / `job show` | tóm tắt job / job kèm `items` |
| `job retry` | `{ jobId, retried, skipped }` |
| `job retry-failed` | như `job create` |
| `queue pause` / `resume` | `{ paused, reason }` |
| `cache clean` | `{ removed, freedBytes, skipped, active }` (`active`: chương được giữ lại vì đang nằm trong job chưa xong; `skipped`: chương không đổi tên/xoá được, thường do file đang bị khoá) |

**Giọng = cặp provider + giọng.** Provider là `edge` hoặc id của một provider TTS custom (`c-xxxxxx`, khai báo trong app, lưu trong `config.json`; CLI không có lệnh khai báo). `n2a voices --json` (không có `--provider`) liệt kê giọng của mọi provider TTS: mảng `{ provider, id, name, language, gender }`; giọng `*` là giọng mặc định của model. Id provider ảnh không dùng làm giọng được (`InputError`).
- Lần đầu mở một thư viện cũ có truyện hoặc giọng mặc định dùng Azure/Google/OpenAI (đã bỏ), lệnh thư viện in **một lần** ra stderr câu báo chúng đã được chuyển về giọng mặc định/Edge; câu này không bao giờ vào stdout `--json`.

- **Mô tả truyện** `description`: chuỗi hoặc `null` (chưa có). `story add` / `story set` nhận `--description TEXT`; chuỗi rỗng (sau khi bỏ khoảng trắng) thì xoá về `null`. Đổi mô tả không làm video lệch.
- **`story summarize`**: AI viết mô tả 3–5 câu từ phần đầu truyện (tối đa 40.000 ký tự, từ chương 1). `chaptersUsed` là số chương đã đưa vào, `truncated` là `true` khi phải bỏ bớt nội dung. Không có `--save` thì không lưu gì. Truyện chưa có chương: `InputError`.
- **`story cover`**: AI tạo `--count` ảnh (1–4, mặc định 2) và chép vào `--out` (mặc định thư mục hiện hành) với tên `cover-<slug>-<i>.<đuôi>`, `i` từ 1. Không có `--prompt` thì yêu cầu được dựng từ tên truyện, mô tả đã lưu và `--style`; `prompt` trong kết quả là yêu cầu đã gửi. `--use N` đặt ảnh thứ N làm thumbnail (như `story set --thumbnail`); N ngoài khoảng 1..`--count` là `UsageError` trước khi gọi AI. Tạo ảnh không tự thử lại.
- Chưa cấu hình provider văn bản hoặc ảnh: `InputError` (mã 2), thông điệp `Chưa cấu hình provider văn bản (tóm tắt) trong Cài đặt.` hoặc `Chưa cấu hình provider tạo ảnh trong Cài đặt.` Lỗi của dịch vụ AI: `ProcessingError` (mã 1).
- **Thông tin truyện** (`story show` / `story set`): `{ id, slug, name, description, sourceUrl, thumbnail, thumbnailGenerated, background, backgroundFromThumbnail, provider, voice, rate, effectiveProvider, effectiveVoice, effectiveRate }`. `provider` và `voice` luôn cùng `null` (theo giọng mặc định) hoặc cùng có giá trị.
- `--voice V` mà không có `--provider` thì hiểu là provider hiện tại của mục đang sửa (với truyện đang theo mặc định là provider mặc định). `story set --voice default` (hoặc `--provider default`) trả truyện về giọng mặc định. Đổi sang provider khác thì phải kèm `--voice`.
- Provider không còn (hoặc là provider ảnh): lỗi `InputError` (mã 2), thông điệp `Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện.`
- `defaults set --provider P --voice V --keep <slug> --keep <slug2>`: khi đổi giọng mặc định, các truyện đang theo mặc định đi theo giọng mới, trừ những truyện nêu trong `--keep`: chúng được ghim vào giọng mặc định cũ (cả provider lẫn giọng). Mỗi slug trong `--keep` phải là truyện đang theo mặc định, nếu không là `InputError` và không đổi gì. `--keep` không có tác dụng khi giọng không đổi.

**Trạng thái chương:** `{ id, position, title, sourceUrl, state, reasons, notes, videoFile, durationS, renamePending, audio, audioExpiresAt }`

- `state`: `chua-co-video` · `co-video` · `lech` · `mat-file`.
- `reasons` (khi `lech`): `noi-dung` · `giong-toc-do` · `nen`.
- `notes`: ví dụ `"thiếu phụ đề"`, `"chờ đổi tên file"`.
- `audio`: giọng đã đọc còn giữ lại để render lại (spec `2026-12-04-file-tam-giu-lai`): `dang-xu-ly` (chương nằm trong job chưa xong) · `san-sang` (còn đủ giọng, khớp văn bản/giọng/tốc độ hiện tại) · `mot-phan` (còn một phần) · `can-tao` (cần tạo mới). `audioExpiresAt`: mốc hết hạn (ms, cùng đơn vị `work_used_at`) cho `san-sang`/`mot-phan`, còn lại `null`. Chỉ là gợi ý: đổi `baseUrl`/`model` của provider custom không làm `audio` đổi dù pipeline sẽ đọc lại.

**Trạng thái job:** `cho` · `dang-chay` · `tam-dung` · `xong` · `xong-co-loi` · `da-huy`. **Trạng thái mục trong job:** `cho` · `dang-lam` · `xong` · `loi` · `bo-qua`.

`queue` trong `status`: `{ paused, pauseReason: "tay" | "loi-worker" (tiến trình nền lỗi 3 lần liên tiếp) | <tên provider> | null, worker: { name, pid, since, heartbeat } | null, pendingJobs }`.

## `n2a run --json`

Mỗi dòng là một sự kiện, trường `event`:

| `event` | Trường |
|---|---|
| `job-started` | `jobId`, `chapters` |
| `chapter-started` | `jobId`, `chapterId`, `title` |
| `progress` | `jobId`, `chapterId`, `done`, `total` |
| `chapter-done` | `jobId`, `chapterId`, `file`, `durationS` |
| `chapter-failed` | `jobId`, `chapterId`, `error` |
| `job-done` | `jobId`, `status` (`xong` \| `xong-co-loi`) |
| `queue-paused` | `reason`: `tay` (tạm dừng bằng tay) hoặc id provider (`edge`, `c-…`) vừa lỗi tạm thời liên tiếp |
| `stopped` | `done`, `failed`, `jobs`, `paused`, `pauseReason`, `edgeBlocked`, `interrupted`, `lostLock` (`edgeBlocked` giữ tên cũ: nghĩa là một dịch vụ đọc có vẻ bị chặn, không riêng Edge) |

`stopped` luôn là sự kiện cuối khi chạy xong (kể cả hàng chờ đang tạm dừng từ trước: `paused: true`). Nếu không lấy được khoá (mã 3) thì dòng cuối là `{"error":{"code":"Busy",…}}`.

`n2a run` đọc mỗi chương bằng provider của truyện, lấy key mới nhất từ `config.json` trước từng chương; provider chưa có key chỉ làm lỗi các chương của nó (`chapter-failed`), hàng chờ không dừng. `--provider X` chỉ để ghi đè (dùng `fake` trong test): khi đó mọi chương dùng provider đó, và video vẫn ghi provider mà chương cần.

Mã thoát của `run`: `0` mọi chương thành công (hoặc không có gì làm, hoặc hàng chờ đã tạm dừng từ trước) · `1` có chương lỗi hoặc hàng chờ dừng vì một dịch vụ đọc bị chặn · `3` worker khác đang chạy · `130` bị ngắt.
