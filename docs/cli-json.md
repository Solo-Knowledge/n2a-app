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
| `defaults show` | `{ voice, rate, autoJob }` |
| `defaults set` | như `defaults show` + `affectedChapters`, `affectedStories`, `warnings` |
| `story add` | `{ id, slug, name, thumbnail, thumbnailGenerated, background, backgroundFromThumbnail, warnings }` |
| `story list` | `[ { id, slug, name, sourceUrl, chapters, withVideo, outdated } ]` |
| `story show` | thông tin truyện + `chapterList` (mảng trạng thái chương) |
| `story set` | thông tin truyện + `affectedChapters`, `warnings` |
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
| `cache clean` | `{ removed, freedBytes }` |

**Trạng thái chương:** `{ id, position, title, sourceUrl, state, reasons, notes, videoFile, durationS, renamePending }`

- `state`: `chua-co-video` · `co-video` · `lech` · `mat-file`.
- `reasons` (khi `lech`): `noi-dung` · `giong-toc-do` · `nen`.
- `notes`: ví dụ `"thiếu phụ đề"`, `"chờ đổi tên file"`.

**Trạng thái job:** `cho` · `dang-chay` · `tam-dung` · `xong` · `xong-co-loi` · `da-huy`. **Trạng thái mục trong job:** `cho` · `dang-lam` · `xong` · `loi` · `bo-qua`.

`queue` trong `status`: `{ paused, pauseReason: "tay" | "edge" | null, worker: { name, pid, since, heartbeat } | null, pendingJobs }`.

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
| `queue-paused` | `reason` (`tay` \| `edge`) |
| `stopped` | `done`, `failed`, `jobs`, `paused`, `pauseReason`, `edgeBlocked`, `interrupted`, `lostLock` |

`stopped` luôn là sự kiện cuối khi chạy xong (kể cả hàng chờ đang tạm dừng từ trước: `paused: true`). Nếu không lấy được khoá (mã 3) thì dòng cuối là `{"error":{"code":"Busy",…}}`.

Mã thoát của `run`: `0` mọi chương thành công (hoặc không có gì làm, hoặc hàng chờ đã tạm dừng từ trước) · `1` có chương lỗi hoặc hàng chờ dừng vì edge · `3` worker khác đang chạy · `130` bị ngắt.
