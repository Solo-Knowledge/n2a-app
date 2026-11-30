# n2a — Giai đoạn 0: Khung dự án TypeScript và CI

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) · Giai đoạn sau: [1a](2026-11-30-n2a-phase-1a-design.md)

Ký hiệu: phần không ghi chú là quyết định của người dùng (thường đã có trong roadmap). Phần ghi *(quyết định của Claude)* là đề xuất người dùng chưa chốt riêng. Người xây dựng được đổi nếu có lý do, nhưng phải ghi lại lý do.

## 1. Mục đích

Tạo chỗ để viết TypeScript, và kiểm chứng trên **Windows thật** ngay từ đầu. Mọi giai đoạn sau đều dựa vào khung này và vào CI Windows. Rủi ro lớn nhất của roadmap là "chạy trong WSL nhưng hỏng trên Windows", nên CI Windows phải có trước khi viết dòng lõi nào.

## 2. Phạm vi

**Làm**
- Tạo nhánh `backup` từ `main` hiện tại (bản Python) và đẩy lên GitHub.
- Dựng khung TypeScript nằm cạnh code Python. Code Python được giữ nguyên tới cuối giai đoạn 1a.
- Chọn công cụ build, test, kiểm tra kiểu, và chốt cấu trúc thư mục.
- Dựng một app Electron rỗng (một cửa sổ, một dòng chữ), build được nhưng chưa đóng gói bộ cài.
- Dựng một CLI rỗng (`--version`, `--help`).
- Thêm `.gitattributes` để cố định kiểu xuống dòng (mục 3.4).
- Thêm workflow GitHub Actions chạy trên `ubuntu-latest` và `windows-latest`.
- Thêm test ranh giới (mục 3.3).
- Cập nhật `factory/checks.sh` để chạy thêm phần TypeScript.

**Không làm** (để giai đoạn sau)
- Bất kỳ logic nghiệp vụ nào (giai đoạn 1a).
- Bộ cài, ký số, khay hệ thống (giai đoạn 3c).
- SQLite (giai đoạn 2).
- Kiểm tra tự động rằng cửa sổ Electron mở được. Giai đoạn này chỉ yêu cầu build được (xem điều kiện 7 ở mục 4).

## 3. Thiết kế

### 3.1 Công cụ *(quyết định của Claude)*

| Việc | Chọn | Lý do |
|---|---|---|
| Runtime | Node LTS, ghim trong `.nvmrc` và `engines` | CLI ở giai đoạn 1–2 chạy bằng Node; sau này chạy bằng Node bên trong Electron |
| Trình quản lý gói | npm, có `package-lock.json` | Có sẵn trên runner Windows, không cần cài thêm |
| Ngôn ngữ | TypeScript `strict` | |
| Kiểu module | ESM (`"type": "module"`) | Chốt một lần cho cả electron-vite lẫn bundle CLI, tránh trộn ESM/CJS về sau |
| Test | Vitest | Nhanh, chạy được TS trực tiếp, chạy tốt trên Windows |
| Build app | electron-vite (main, preload, renderer) | Cấu hình sẵn cho ba tiến trình của Electron |
| Đóng gói CLI | esbuild, gộp thành một file JS | Tiện phân phối ở giai đoạn 1a, 2 và 3c |
| UI | React | Hệ sinh thái lớn nhất; chỉ cần một component mẫu ở giai đoạn này |

Người xây dựng kiểm tra phiên bản hiện hành của từng công cụ khi dựng. Không ghim theo trí nhớ.

**Chọn phiên bản Node:** major Node ghim trong `.nvmrc` phải **bằng** major Node đi kèm bản Electron được chọn. Như vậy code chạy được trong CLI (Node) cũng chạy được trong Electron, nhất là khi giai đoạn 2 có thể dùng `node:sqlite`. Nếu hai bên không khớp được thì chọn Node thấp hơn và ghi lại lý do.

**Nếu cần ESM bị vướng** (ví dụ preload của Electron), người xây dựng được dùng CJS riêng cho phần đó và ghi lại lý do.

### 3.2 Cấu trúc thư mục *(quyết định của Claude)*

Một package duy nhất (không dùng monorepo) để đơn giản:

```
package.json, tsconfig*.json, electron.vite.config.ts, vitest.config.ts, .gitattributes
src/
  core/        # lõi thuần TS, không import electron, không biết CLI/app
  cli/         # điểm vào CLI, chỉ gọi core
  main/        # tiến trình main của Electron
  preload/
  renderer/    # UI React
  (src/n2a/ của Python giữ nguyên tới cuối 1a)
dist/          # kết quả build, bị gitignore
  cli/         #   bundle CLI
  app/         #   kết quả electron-vite (main, preload, renderer)
```

- Test đặt cạnh mã nguồn, dạng `*.test.ts`, để không lẫn với `tests/` của Python.
- **Không dùng thư mục `out/`** làm thư mục build. `out/` ở gốc repo đang chứa file `.mp3` do bản Python tạo ra, và đó cũng là thư mục mặc định của electron-vite. Phải đổi `outDir` của electron-vite sang `dist/app/`.
- Thư mục build phải đổi được qua tham số hoặc biến môi trường, để `checks.sh` build vào thư mục tạm (mục 3.6).
- **Phạm vi quét của công cụ:** `include` của Vitest chỉ là `src/**/*.test.ts`, và `include` của tsconfig chỉ trỏ vào `src/` cùng các file cấu hình. Như vậy hai công cụ không quét `.worktrees/`, nơi software factory để bản sao repo (xem `AGENTS.md`), và không quét `node_modules/`, `dist/`.
- Chưa khai báo `bin` trong `package.json` ở giai đoạn này. Lệnh `n2a` của Python vẫn tồn tại tới cuối 1a, nên khai báo sớm thì `npm link` sẽ đè lên lệnh đó. CLI được chạy bằng `node dist/cli/<file>.js`.

### 3.3 Test ranh giới

Thêm một test Vitest quét import trong `src/`. Test này phải đỏ khi:
- `src/core/**` import `electron`, hoặc import từ `src/main`, `src/preload`, `src/renderer`, `src/cli`;
- `src/cli/**` import `electron`, hoặc import từ `src/main`, `src/preload`, `src/renderer`. CLI phải chạy được bằng Node thuần, không có Electron;
- một thư viện edge-tts (giai đoạn 1a mới có) bị import ngoài file provider edge (`src/core/providers/edge.ts`). Danh sách tên package bị cấm để trong test.

Test phải bắt được mọi dạng import: `import … from`, `import '…'`, `export … from`, `import()` động và `require()`. Đường dẫn tương đối (ví dụ `../main/x`) phải được quy về đường dẫn thật trước khi so với các thư mục bị cấm. Người xây dựng được tự viết bộ quét hoặc dùng công cụ có sẵn (ví dụ `dependency-cruiser`), miễn là nó chạy trong `npm run check`.

Nhờ vậy quy tắc ranh giới của MVP được giữ tự động, không dựa vào việc nhớ.

### 3.4 Kiểu xuống dòng

Trên runner Windows, git mặc định chuyển LF thành CRLF khi checkout. Giai đoạn 1a có golden test so khớp tuyệt đối, với văn bản mẫu cố ý chứa BOM và `\r\n`. Nếu git tự đổi byte của các file này, test có thể đỏ chỉ trên Windows, hoặc xanh nhưng không còn thử đúng trường hợp. *(quyết định của Claude)*:

- `.gitattributes` có `* text=auto eol=lf`, để mã nguồn có cùng kiểu xuống dòng trên mọi runner.
- Có sẵn một quy tắc cho thư mục fixture (ví dụ `**/fixtures/** -text`), để git giữ nguyên từng byte của file mẫu. Tên thư mục chính xác do người xây dựng chốt, và phải ghi trong `AGENTS.md`.
- Có một test mẫu đọc một fixture chứa `\r\n`, và kiểm tra byte đọc được vẫn là `\r\n` trên cả hai runner.

### 3.5 CI

- Workflow `ci.yml` chạy khi push vào `main` và khi có PR (`push: branches: [main]` cùng `pull_request`), để mỗi commit trên nhánh có PR không bị chạy hai lần. Có `concurrency` với `cancel-in-progress: true` để huỷ lượt chạy cũ khi có commit mới.
- Ma trận gồm `ubuntu-latest` và `windows-latest`. Các bước: `npm ci` → `npm run check` (kiểm tra kiểu → test → build CLI → build app bằng electron-vite, không đóng gói) → smoke.
- **Một nguồn lệnh duy nhất:** CI và `factory/checks.sh` cùng gọi `npm run check`. Không lặp lại danh sách bước ở hai nơi.
- **Bước smoke** chạy CLI vừa build trên cả hai runner:
  - `--version` in ra **đúng** chuỗi `version` trong `package.json`;
  - `--help` in ra ít nhất một dòng tiếng Việt có dấu, và bước smoke so khớp được chuỗi đó (stdout là UTF-8 đúng, không bị đổi sang code page của Windows).
- Có một test mẫu trong `src/core` dùng `node:path` và `os.tmpdir()`: tạo và đọc lại một file có tên chứa dấu cách và chữ tiếng Việt. Test này chứng minh test thật sự chạy trên hệ thống file của Windows.
- Có cache npm để tiết kiệm phút chạy CI (repo private, phút Windows tính gấp đôi). Trên CI đặt `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, vì CI chỉ build app chứ không chạy Electron. Nếu build cần binary Electron thì bỏ biến này và ghi lại lý do.
- Chưa có test mạng.
- Không chạy test Python trên CI. Bản Python không có CI từ trước và sẽ bị xoá ở cuối giai đoạn 1a.

### 3.6 `factory/checks.sh` và tài liệu

- `checks.sh` chạy thêm `npm ci` rồi `npm run check`, sau phần Python hiện có.
- `checks.sh` vẫn giữ quy tắc ghi ở đầu file: không sửa file nào trong cây thư mục. Vì vậy phần build TS ghi vào một thư mục tạm (`mktemp -d`, xoá khi thoát), giống cách phần Python đang làm với `uv build`. `node_modules/` do `npm ci` tạo ra là ngoại lệ được chấp nhận, vì nó đã bị gitignore.
- Thêm vào `.gitignore`: `node_modules/`, `dist/`.
- `AGENTS.md` thêm mục "Setup TypeScript": lệnh cài, lệnh `npm run check`, thư mục fixture giữ nguyên byte. Chưa viết lại toàn bộ file.

## 4. Điều kiện hoàn thành

1. Nhánh `backup` có trên GitHub, trỏ vào commit `main` ngay trước commit đầu tiên của giai đoạn 0.
2. Trong WSL, `npm ci && npm run check` thành công. `npm run check` gồm kiểm tra kiểu, test và build.
3. CI xanh trên cả `ubuntu-latest` và `windows-latest`. CI gồm ít nhất: test ranh giới, test fixture `\r\n` (mục 3.4), test đường dẫn tiếng Việt (mục 3.5), và bước smoke `--version`/`--help`.
4. Đã thử là test ranh giới **bắt được lỗi**, bằng ba lần sửa tạm rồi bỏ đi:
   - thêm `import 'electron'` vào `src/core`;
   - thêm một import tương đối từ `src/core` sang `src/main`;
   - thêm `import 'electron'` vào `src/cli`.

   Cả ba lần test đều đỏ.
5. `uv run pytest` của Python vẫn qua (chưa đụng gì).
6. `factory/checks.sh` chạy được, trả về 0, và sau khi chạy `git status` không có file mới hay file bị sửa.
7. Người dùng đã chạy app Electron rỗng một lần (trong WSL qua WSLg, hoặc trên Windows) và thấy cửa sổ có dòng chữ. Việc này làm tay, không nằm trong CI.
8. File `.mp3` sẵn có trong `out/` vẫn còn nguyên sau khi build.

## 5. Cách làm

Làm trực tiếp theo kế hoạch trong phiên làm việc, không qua software factory *(quyết định của Claude)*. Lý do: stack đang được thay, và factory chưa có checks cho TypeScript. Cách làm sẽ được xem lại trước giai đoạn 2.

## 6. Để lại cho người xây dựng

- Tên chính xác các script npm (trừ `check`), cấu hình tsconfig, cách tổ chức `vitest.config.ts`.
- Cách truyền thư mục build tạm cho electron-vite và esbuild.
- Có dùng ESLint/Prettier hay không (không bắt buộc).
- Có bật bảo vệ cho nhánh `backup` trên GitHub hay không (khuyến nghị, để không bị đẩy đè).
