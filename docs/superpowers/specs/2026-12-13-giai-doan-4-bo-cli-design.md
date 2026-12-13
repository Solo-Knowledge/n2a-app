# n2a — Giai đoạn 4: Bỏ CLI

Ngày: 2026-12-13
Liên quan: [Roadmap](../../ROADMAP.md) (giai đoạn 4) · [Định hướng mới](2026-12-13-dinh-huong-moi-design.md) (mục 5.1) · [Giai đoạn 3c](2026-11-30-n2a-phase-3c-design.md)

Ký hiệu: phần không ghi chú là **quyết định của người dùng**; *(quyết định của Claude)* là lựa chọn của người viết spec, người xây dựng có thể đổi nếu có lý do và ghi lại.

## 1. Mục đích

Người dùng bỏ CLI và crawler (định hướng mới, mục 1): app là cách dùng duy nhất. Giai đoạn này xoá CLI cùng mọi thứ chỉ tồn tại vì nó, để các giai đoạn sau chỉ phải giữ một cửa vào, và bộ cài 3c được kiểm ở dạng cuối cùng (không launcher, không `PATH`).

**Không đổi hành vi của app.** Người dùng app không thấy khác biệt nào, trừ việc bộ cài không còn thêm `n2a` vào `PATH`.

## 2. Phạm vi

**Làm**
- Chuyển những gì app đang mượn từ `src/cli` sang chỗ của app.
- Thay cách e2e và smoke dựng dữ liệu (đang gọi CLI) bằng một module test gọi thẳng `core/library`.
- Xoá CLI, launcher Go, `PATH`, gói zip SEA và các test, script, CI chỉ phục vụ chúng.
- Dọn phần chỉ phục vụ CLI trong lõi và app (mã thoát, `--library`, câu báo nhắc lệnh `n2a`).
- Cập nhật README (viết cho người dùng app), AGENTS.md, tài liệu thiết kế, nghiệp vụ, tài liệu CI làm tay, ROADMAP.

**Không làm**
- Đổi định dạng đầu ra (`.mp4` → `.mp3`), nền video, khoảng chương: giai đoạn 5.
- Đổi schema `library.db`.
- Dọn `PATH` cũ trên máy người dùng: chưa có bản cài nào từng chạy (workflow `Installer` chưa bật, người dùng chưa có thư viện thật), nên bộ cài mới không cần gỡ `bin\` khỏi `PATH` của bản trước. *(quyết định của Claude)*
- Sửa file trong `.github/workflows/`: bot không có quyền; thay đổi được ghi vào tài liệu làm tay (mục 3.7).

## 3. Thiết kế

### 3.1 Phần app đang mượn từ `src/cli`

| Hiện tại | Dùng bởi | Chuyển tới *(quyết định của Claude)* |
|---|---|---|
| `src/cli/font.ts` (`findFont`) | `src/main/index.ts`, `src/main/worker-process.ts` | `src/main/font.ts` |
| `src/cli/version.ts` (`VERSION`, `COMMIT`, `VERSION_LABEL`) | `src/main/index.ts` | `src/main/version.ts` |

`findFont` giữ nguyên các vị trí tìm (`N2A_FONT`, cạnh bundle đang chạy, cạnh `execPath`, `resources/fonts`); xoá chú thích nhắc `cli.js`. Font của app đóng gói vẫn nằm ở `resources\fonts` (`package-installer.mjs`). Kiểm tra app chạy dev (`npm run dev:app`, `npx electron .`) vẫn tìm thấy font như trước, vì trường hợp "cạnh bundle" trước đây phục vụ cả CLI lẫn app.

### 3.2 Công cụ dựng dữ liệu cho e2e và smoke

Hiện các script sau gọi `node dist/cli/n2a.js … --json`:
- `scripts/smoke.mjs` (`--version`, `--help`, `voices`, rồi `library init` → `story add` → `chapter add` → `run --provider fake` → `status`, kiểm thumbnail);
- `scripts/e2e/app.mjs`, `worker-fail.mjs`, `packaged.mjs`, `lib/harness.mjs` và `flows/*.mjs` qua `h.cli` (`library init`, `story add`, `chapter add`, `status`, `story show`).

**Thay bằng một module test** `scripts/e2e/lib/lib-tools.ts`, bundle bằng esbuild (đã là devDependency) thành `$N2A_OUT_DIR/e2e/lib-tools.mjs` (mặc định `dist/e2e/`). Script build: `npm run build:e2e-tools`. Module xuất các hàm (không phải một CLI: không đọc argv, không mã thoát, không hợp đồng JSON):

- `initLibrary(path, env)`: mở/tạo thư viện và đặt làm thư viện hiện tại trong `config.json` (như `library init` hiện nay: `registerLibrary` trong `library.ts`).
- `addStory(lib, { name, … })`, `addChapter(lib, slug, file)`, `status(lib, slug?)`, `showStory(lib, slug)`: gọi đúng các thao tác `Library` mà lệnh CLI tương ứng đang gọi, trả đúng đối tượng `Library` trả về (các e2e hiện đọc `stories[0].chapters[0].state`, `reasons`, `description`, `queue.pauseReason`: giữ được vì CLI vốn in thẳng các đối tượng đó).
- `runQueue(lib, { provider: "fake" })` cho smoke: gọi `runQueue` của `core/library/worker.ts` trong tiến trình, với provider fake.
- Mỗi hàm mở rồi đóng `Library` (không giữ DB mở khi app đang chạy cùng lúc). *(quyết định của Claude)*

Lý do chọn module bundle thay vì thao tác qua UI hay gọi IPC của app: e2e cần dựng dữ liệu nhanh và kiểm kết quả từ phía lõi, độc lập với UI đang được kiểm; bundle bằng esbuild giống cách CLI đang được build, nên chạy được với Node thường ngoài cây repo (`N2A_OUT_DIR`). *(quyết định của Claude)*

**Smoke mới** (`scripts/smoke.mjs`, vẫn là bước cuối của `npm run check`, không cần Electron): import `lib-tools.mjs` đã build, chạy vòng thư viện với provider fake ngoài cây repo (thư mục tạm, `N2A_FFMPEG`/`N2A_FFPROBE` trỏ tới bản npm như hiện nay): `initLibrary` → `addStory` → `addChapter` → `runQueue` → `status` là `co-video` → có file thumbnail. Bỏ phần `--version`, `--help`, `voices` (không còn CLI). Kiểm thêm bundle app tồn tại (`dist/app/main/index.js`, `dist/app/preload/index.cjs`, `dist/app/renderer/index.html`). *(quyết định của Claude)*

`scripts/paths.mjs`: bỏ `cliFile`, thêm `libToolsFile`.

### 3.3 Xoá

| Xoá | Ghi chú |
|---|---|
| `src/cli/` (mọi file, cả test) | Sau khi làm 3.1 |
| `scripts/build-cli.mjs`, script `build:cli`, `bin` trong `package.json` | |
| `scripts/e2e/interrupt.mjs`, `scripts/e2e/ctrlc-helper.cs`, script `test:e2e` | Kiểm Ctrl+C của CLI. Thoát sạch của app đã có `worker-fail.mjs` và unit test của `Controller` |
| `tools/launcher/`, script `test:launcher` | Launcher Go |
| `installer/path.ps1`; phần `customInstall` và dòng gỡ `PATH` trong `installer/installer.nsh` | Giữ câu hỏi "Xoá cả cấu hình" khi gỡ cài đặt |
| `extraFiles` (`bin`) trong `electron-builder.yml`; bước build Go, chép `cli.js` trong `scripts/package-installer.mjs` | |
| `scripts/package-win.mjs`, script `package:win`, devDependency `postject` | Gói zip Node SEA |
| Luật `cli` trong `src/boundaries/scan.ts` và test tương ứng trong `scan.test.ts` | `core` vẫn không được import `main`/`preload`/`renderer` |

Sau khi xoá, `rg -n "src/cli|dist/cli|cliFile|build:cli|n2a\.js|launcher|package:win|postject"` trên repo (trừ `docs/superpowers/specs/` cũ và lịch sử) không còn kết quả.

### 3.4 Fuse `runAsNode`

Tắt (`runAsNode: false` trong `electronFuses`): chỉ launcher cần `ELECTRON_RUN_AS_NODE`. Tắt đi bớt một đường chạy code tuỳ ý bằng `n2a.exe` của app. *(quyết định của Claude)* Phải kiểm tiến trình nền (`utilityProcess`) vẫn chạy trong bản đóng gói (fuse này không áp cho `utilityProcess`, nhưng kiểm bằng `npm run test:e2e:packaged` trên Linux và bằng bộ cài trên Windows ở 3c').

### 3.5 Lõi

- `core/library/errors.ts`: bỏ `EXIT_CODES` và mọi hàm chỉ để đổi lỗi thành mã thoát. **Giữ** các lớp lỗi (`InputError`, `NotFound`, `Busy`, `ProcessingError`, `LibraryTooNew`) và `code`: app dùng chúng để hiện thông báo; `Busy` vẫn cần vì khoá worker còn đó (tiến trình nền có thể gặp khoá của một lần chạy trước chưa hết hạn).
- `core/library/config.ts`: bỏ tham số `--library`/`flag` và hàm chỉ CLI dùng. Giữ `N2A_LIBRARY` (test, e2e) và thư viện trong `config.json`. Câu báo "Chạy `n2a library init`…" đổi thành câu không nhắc lệnh, hoặc bỏ nếu hàm không còn ai gọi.
- `library.ts`: chú thích "`n2a library init`" đổi thành mô tả thao tác. Rà các chú thích và câu báo khác nhắc lệnh `n2a` trong `src/core` và `src/main` (`rg -n "n2a (library|story|chapter|run|status|cache|settings|convert|voices|job)"`).
- `processName` (`LibraryOptions`, `RunOptions`, tên ghi vào dòng `worker`): kiểu `"cli" | "app"` đổi thành `"app" | "other"`; mặc định `"app"` (trước là `"cli"`). `"other"` chỉ dùng trong test để giả một tiến trình khác giữ khoá (`multiprocess-child.ts`, `controller.test.ts`). Một `library.db` cũ có dòng `worker` tên `"cli"` vẫn đọc được (khoá cũ sẽ hết hạn như mọi khoá). *(quyết định của Claude)*
- `sweepWork` ở cuối `n2a run` biến mất cùng CLI; app vẫn sweep khi mở thư viện và khi hàng chờ trống (không đổi).

### 3.6 App

- `controller.ts`, `worker-exit.ts`, `worker-process.ts`: sửa chú thích nhắc CLI. **Giữ hành vi**: `Controller` vẫn theo dõi `data_version` (tiến trình nền ghi DB), vẫn xử lý `busy` của tiến trình nền như hiện nay.
- `view.ts` `queueView`: nhánh `runner.name === "cli"` (tiêu đề "CLI đang chuyển thể") đổi thành `runner && runner.name !== "app"` với tiêu đề **"Tiến trình khác đang chuyển thể"**, giữ nguyên phần `detail`. Trường hợp này thực tế chỉ còn khi khoá của một lần chạy trước chưa hết hạn. *(quyết định của Claude)*
- Ngoài câu trên, không đổi UI.

### 3.7 CI và tài liệu workflow làm tay

Bot không sửa được `.github/workflows/`. Ghi các thay đổi sau vào [ci-workflow-changes.md](../../ci-workflow-changes.md) thành một mục mới **D (giai đoạn 4)**, và cập nhật các khối có sẵn cho khớp:
- `ci.yml`, job `check`: xoá bước "Build Ctrl+C helper", `npm run test:e2e`, "Build Windows package", "Upload Windows package". Chú thích của bước `npm run check` đổi thành "typecheck → test → build app → build e2e tools → smoke".
- Khối job `e2e-app` ([ci-e2e-app.md](../../ci-e2e-app.md)): lệnh build đổi `build:cli` thành `build:e2e-tools`.
- Khối `installer.yml` ([ci-installer.md](../../ci-installer.md)): bỏ bước cài Go và `npm run test:launcher`; mô tả bộ cài bỏ launcher/`PATH`.

**Trong khi mục D chưa được áp dụng**, CI hiện tại sẽ gọi `npm run test:e2e` (không còn) và đỏ. Để nhánh không đỏ, giữ script `test:e2e` trong `package.json` như một lệnh rỗng in "CLI đã bỏ (giai đoạn 4), bước này không còn tác dụng", và ghi trong mục D rằng xoá bước CI xong thì xoá script này. *(quyết định của Claude)* Các bước "Build Windows package" chỉ chạy khi `push`/`workflow_dispatch` (hiện không có trigger `push`); chạy tay mà chưa áp dụng mục D thì sẽ đỏ: ghi rõ trong mục D.

### 3.8 `package.json`

- `check`: `typecheck → test → build:app → build:e2e-tools → smoke`.
- `test:e2e:app`, `test:e2e:flows`, `test:e2e:packaged`: tài liệu đầu mỗi script đổi `build:cli` thành `build:e2e-tools`.
- Xoá `bin`, `build:cli`, `package:win`, `test:launcher`, `postject`; `test:e2e` theo 3.7.

### 3.9 Tài liệu

- **README**: viết lại cho người dùng app (đồng thời là điều kiện 8 của 3c): cài, chọn thư viện, dùng hằng ngày, khay hệ thống, Windows Defender/SmartScreen, gỡ cài đặt; phần phát triển (`npm ci`, `npm run check`, e2e, build bộ cài). Bỏ toàn bộ phần lệnh `n2a`, crawler/WSL, gói zip, chuyển từ zip sang bộ cài.
- **AGENTS.md**: bỏ mọi ghi chú CLI (SEA, top-level await, `bin`, `npm link`, launcher, `runAsNode`, `build:cli`, chạy CLI); thêm `build:e2e-tools` và module test; đổi dòng định hướng mới cho khớp.
- **thiet-ke-he-thong.md**: bỏ mục 3.1 CLI, phần CLI ở mục 8 (bảng module, mũi tên `cli/library-cli.ts`), ghi `font.ts`/`version.ts` mới; bỏ ghi chú [2026-12-13] về CLI.
- **nghiep-vu.md**: mục 5 "Quy trình chuyển truyện thành audio (`n2a convert`)" đổi thành quy trình của một chương trong app; bỏ mã thoát CLI; giữ mọi quy tắc.
- **Spec 3c**: không sửa nội dung; ghi chú [2026-12-13] đã có.
- **ROADMAP.md**: đánh dấu checklist giai đoạn 4, cập nhật bảng "Đang ở đâu".

## 4. Thứ tự làm

Mỗi bước để repo xanh (`npm run check`, e2e app chạy được) trước khi sang bước sau:

1. Chuyển `font.ts`, `version.ts` (3.1).
2. Thêm `lib-tools` và `build:e2e-tools`; chuyển smoke và mọi e2e sang nó (3.2). Chạy e2e app, flows, worker-fail, packaged để xác nhận trước khi xoá gì.
3. Xoá CLI và các script, test của nó; dọn lõi và app (3.3, 3.5, 3.6, 3.8).
4. Bộ cài: launcher, `PATH`, fuse (3.3, 3.4).
5. Tài liệu workflow làm tay (3.7) và các tài liệu khác (3.9).

## 5. Điều kiện hoàn thành

1. Không còn `src/cli/`, `tools/launcher/`, `scripts/build-cli.mjs`, `scripts/package-win.mjs`, `installer/path.ps1`, `scripts/e2e/interrupt.mjs`, `docs`/README/AGENTS không còn hướng dẫn dùng lệnh `n2a`. Lệnh `rg` ở 3.3 không còn kết quả.
2. `npm run check` xanh trên Linux (WSL) với `N2A_OUT_DIR` tạm; số test vitest chỉ giảm đúng bằng số test của `src/cli` và luật `cli` ở boundaries.
3. `xvfb-run -a npm run test:e2e:app` và `xvfb-run -a npm run test:e2e:flows` xanh, không gọi CLI. `npm run test:e2e:packaged` xanh trên Linux, với `scripts/e2e/packaged.yml` có cùng `electronFuses` như `electron-builder.yml` (fuse `runAsNode` tắt) và một bước mới: thư viện có một chương, hàng chờ chạy xong chương đó (`N2A_PROVIDER=fake`, `N2A_FFMPEG`/`N2A_FFPROBE` trỏ tới bản npm vì bản đóng gói Linux không kèm ffmpeg).
4. App chạy dev vẫn vẽ được thumbnail tự tạo (font tìm thấy).
5. `docs/ci-workflow-changes.md` có mục D; `ci-e2e-app.md` và `ci-installer.md` khớp với `package.json` mới.
6. ROADMAP: checklist giai đoạn 4 đã đánh dấu.
7. Trên Windows (CI `windows-latest` sau khi áp dụng mục D, hoặc ở 3c'): `npm run check` xanh; bộ cài build được, không có `bin\`, không đụng `PATH`.

## 6. Rủi ro

- **CI đỏ trong lúc chờ áp dụng mục D**: đã giảm bằng script `test:e2e` rỗng (3.7).
- **Font không tìm thấy ở chế độ dev** sau khi chuyển file: điều kiện 4 bắt.
- **Module test lệch với hành vi CLI cũ** (ví dụ `library init` còn ghi `config.json`): các e2e hiện có là phép thử; chạy chúng ở bước 2, trước khi xoá CLI.

## 7. Để lại cho người xây dựng

- Tên và chữ ký chính xác của các hàm trong `lib-tools`, cách truyền `env`.
- Có gộp `lib-tools` với helper `multiprocess-child` của vitest không (không bắt buộc).
- Câu báo thay cho "Chạy `n2a library init`…" nếu hàm còn được dùng.
