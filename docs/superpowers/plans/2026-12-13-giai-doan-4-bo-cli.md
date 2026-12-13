# Giai đoạn 4: Bỏ CLI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xoá CLI `n2a` cùng launcher, `PATH`, gói zip và mọi thứ chỉ tồn tại vì nó, mà app không đổi hành vi và mọi kiểm thử (vitest, smoke, e2e Electron) vẫn chạy.

**Architecture:** App đang mượn `font.ts`/`version.ts` từ `src/cli` → chuyển sang `src/main`. Smoke và e2e đang dựng dữ liệu bằng CLI → thay bằng module test `scripts/e2e/lib/lib-tools.ts` gọi thẳng `core/library`, bundle bằng esbuild ra `$N2A_OUT_DIR/e2e/lib-tools.mjs`. Chỉ khi mọi kiểm thử đã chạy trên module này mới xoá CLI, rồi dọn lõi, bộ cài, tài liệu.

**Tech Stack:** TypeScript, Node 24, Electron 45, electron-vite, esbuild, vitest, playwright-core (e2e), electron-builder (NSIS).

**Spec:** `docs/superpowers/specs/2026-12-13-giai-doan-4-bo-cli-design.md`

## Global Constraints

- Không đổi hành vi app, trừ: bộ cài không thêm `n2a` vào `PATH`; tiêu đề hàng chờ "CLI đang chuyển thể" → "Tiến trình khác đang chuyển thể".
- Không đổi schema `library.db`. Không đụng đầu ra `.mp4`/nền video (giai đoạn 5).
- Không sửa file trong `.github/workflows/`: thay đổi CI ghi vào `docs/ci-workflow-changes.md` (mục D).
- Mỗi task kết thúc với `N2A_OUT_DIR=<thư mục tạm> npm run check` xanh. Từ Task 2 trở đi, task nào đụng e2e thì chạy e2e liên quan; `N2A_OUT_DIR` của e2e phải nằm trong cây repo (ví dụ `dist-e2e`), vì app đã build tìm `node_modules` từ đó.
- Văn bản cho người dùng (UI, README, docs) bằng tiếng Việt; chú thích code bằng tiếng Anh như hiện nay.
- Không thêm dependency. Xoá `postject`.
- Commit: tiếng Việt, kiểu `feat|fix|refactor|test|docs|chore(scope): …`, kết thúc bằng dòng `Co-Authored-By` theo hướng dẫn của phiên.

## Review Focus

1. **Font ở chế độ dev và ở bản đóng gói** sau khi chuyển `font.ts`: truyện thêm không có ảnh phải có thumbnail tự tạo. Kiểm ở Task 2 (smoke có thumbnail) và Task 6 (packaged e2e chạy xong một chương với truyện không ảnh).
2. **Tiến trình nền của bản đóng gói khi fuse `runAsNode` tắt**: hàng chờ phải chạy xong một chương. Task 6 thêm bước này vào `packaged.mjs`.
3. **Thư viện cũ có dòng `worker` tên `"cli"`** (khoá còn hạn khi mở app mới): UI hiện "Tiến trình khác đang chuyển thể", không crash. Task 5 thêm test trong `view.test.ts` cho `runner.name === "cli"`.
4. **Module test dựng dữ liệu khác CLI cũ** (ví dụ `initLibrary` không ghi `config.json`, app mở không thấy thư viện): e2e ở Task 3 là phép thử, chạy trước khi xoá CLI ở Task 4.
5. **CI cũ gọi `npm run test:e2e`** trước khi người dùng áp dụng mục D: script rỗng in thông báo, exit 0 (Task 4).

---

### Task 1: Chuyển `font.ts` và `version.ts` sang `src/main`

**Files:**
- Create: `src/main/font.ts` (chép từ `src/cli/font.ts`)
- Create: `src/main/version.ts` (chép từ `src/cli/version.ts`)
- Modify: `src/main/index.ts:3,11`, `src/main/worker-process.ts:3`

`src/boundaries/scan.ts` cấm `cli` import `main`, nên **chép** chứ không chuyển: `src/cli` giữ bản của nó cho tới khi Task 4 xoá cả thư mục. Hai bản trùng nhau chỉ tồn tại giữa Task 1 và Task 4.

**Interfaces:**
- Produces: `findFont(env?: Record<string, string | undefined>): string | undefined` trong `src/main/font.ts`; `VERSION`, `COMMIT`, `VERSION_LABEL` trong `src/main/version.ts` (giữ nguyên chữ ký và hành vi).

- [ ] **Step 1:** Chép hai file sang `src/main/`; trong `src/main/font.ts` bỏ cụm "(also next to cli.js)" ở chú thích. `version.ts` import `../../package.json` (cùng độ sâu, giữ nguyên).
- [ ] **Step 2:** Đổi import trong `src/main/index.ts` (`../cli/font` → `./font`, `../cli/version` → `./version`) và `src/main/worker-process.ts` (`../cli/font` → `./font`).
- [ ] **Step 3:** Run `rg -n "\.\./cli/" src/main src/preload src/renderer` → không kết quả.
- [ ] **Step 4:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 5:** Commit `refactor(main): app có font.ts và version.ts riêng, không còn import từ src/cli`.

### Task 2: Module test `lib-tools` và smoke mới

**Files:**
- Create: `scripts/e2e/lib/lib-tools.ts`
- Create: `scripts/build-e2e-tools.mjs`
- Modify: `scripts/paths.mjs` (thêm `libToolsFile`; giữ `cliFile` tới Task 4)
- Rewrite: `scripts/smoke.mjs`
- Modify: `package.json` (`build:e2e-tools`, `check`)
- Modify: `tsconfig.json` `include` thêm `"scripts/**/*.ts"` (hiện chỉ có `src/**/*`, nên `typecheck` chưa kiểm file mới)

**Interfaces:**
- Produces (từ `lib-tools.mjs`, mọi hàm mở rồi đóng `Library` trong lời gọi; `Env = Record<string, string | undefined>`):
  - `initLibrary(path: string, env: Env): Promise<{ path: string; created: boolean }>` — gọi `registerLibrary(path, opts, env)` (ghi thư viện hiện tại vào `config.json`).
  - `addStory(lib: string, p: { name: string; thumbnail?: string }, env: Env)` — trả đúng giá trị `Library.addStory`.
  - `addChapter(lib: string, slug: string, file: string, env: Env)` — `Library.addChapter(slug, { input: file })`.
  - `status(lib: string, slug: string | undefined, env: Env)` — `Library.getStatus(slug)`.
  - `showStory(lib: string, slug: string, env: Env)` — `Library.showStory(slug)`.
  - `runFakeQueue(lib: string, env: Env): Promise<RunSummary>` — `runQueue(lib, { provider: getProvider("fake", env), tools: await resolveFfmpeg({ env }) })`.
- Library options dùng chung (như `libOptions` của CLI cũ): `tools: () => resolveFfmpeg({ env })`, `fontPath`, `voiceProvider: (n) => getProvider(n, env)`.
- `fontPath` = `join(dirname(fileURLToPath(import.meta.url)), "fonts", "DejaVuSans.ttf")`; build chép `assets/fonts` vào `<outRoot>/e2e/fonts`.
- `paths.mjs`: `export const libToolsFile = join(outRoot, "e2e", "lib-tools.mjs");`

- [ ] **Step 1: Viết smoke mới (sẽ đỏ vì chưa có bundle)**

`scripts/smoke.mjs` import động `pathToFileURL(resolve(libToolsFile))`, trong thư mục tạm, với `process.env.N2A_FFMPEG = ffmpegStatic`, `process.env.N2A_FFPROBE = ffprobeStatic.path`, `env = { ...process.env, N2A_CONFIG_DIR: <tmp>/cfg }`:

```js
const t = await import(pathToFileURL(resolve(libToolsFile)).href);
await t.initLibrary(lib, env);
const story = await t.addStory(lib, { name: "Truyện thử" }, env);
writeFileSync(join(dir, "c1.txt"), "Chương 1: Mở đầu\n\nGió thổi rất nhẹ.\n", "utf8");
await t.addChapter(lib, story.slug, join(dir, "c1.txt"), env);
const done = await t.runFakeQueue(lib, env);
expectThat("run", done.done === 1, "1 chương xong", done);
const st = await t.status(lib, undefined, env);
expectThat("status", st.stories[0].chapters[0].state === "co-video", "co-video", st);
expectThat("thumbnail", existsSync(join(lib, story.slug, story.thumbnail)), "có file thumbnail", story.thumbnail);
for (const f of ["app/main/index.js", "app/preload/index.cjs", "app/renderer/index.html"])
  expectThat(`bundle ${f}`, existsSync(join(outRoot, f)), "có file", f);
```

Giữ kiểu báo lỗi `smoke FAIL …` và `process.exit(1)` khi hỏng như smoke cũ; bỏ phần `--version`, `--help`, `voices`.

- [ ] **Step 2:** Run `node scripts/smoke.mjs` → FAIL (không tìm thấy `lib-tools.mjs`).
- [ ] **Step 3:** Viết `lib-tools.ts` theo Interfaces và `scripts/build-e2e-tools.mjs` theo mẫu `scripts/build-cli.mjs` (esbuild, `platform: "node"`, `format: "esm"`, `target: "node24"`, cùng banner `createRequire` nhưng không shebang, `external: ["ffmpeg-static", "ffprobe-static"]`, `define: defines`), outfile `libToolsFile`, chép `assets/fonts` → `<dirname(libToolsFile)>/fonts`. `package.json`: `"build:e2e-tools": "node scripts/build-e2e-tools.mjs"`; `check` = `npm run typecheck && npm test && npm run build:cli && npm run build:app && npm run build:e2e-tools && npm run smoke` (`build:cli` bỏ ở Task 4).
- [ ] **Step 4:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS (smoke in không lỗi).
- [ ] **Step 5:** Commit `test: module lib-tools gọi thẳng core/library cho smoke và e2e; smoke không qua CLI`.

### Task 3: E2E Electron không qua CLI

**Files:**
- Modify: `scripts/e2e/lib/harness.mjs`, `scripts/e2e/app.mjs`, `scripts/e2e/worker-fail.mjs`, `scripts/e2e/packaged.mjs`, `scripts/e2e/flows/cache.mjs`, `scripts/e2e/flows/story-dialog.mjs`
- Modify: `package.json` không đổi script; chỉ sửa chú thích đầu các file e2e: "`npm run build:cli`" → "`npm run build:e2e-tools`"

**Interfaces:**
- Consumes: `lib-tools.mjs` (Task 2), import bằng `pathToFileURL(resolve(libToolsFile))`.
- Produces: `start()` của `harness.mjs` trả thêm `tools` (module `lib-tools` đã import) và **bỏ** `cli`; gọi bằng `env` của harness.

Thay thế (kết quả là đối tượng, bỏ `JSON.parse`):

| Cũ | Mới |
|---|---|
| `cli("library", "init", lib)` | `await t.initLibrary(lib, env)` |
| `cli("story", "add", "--name", "Truyện thử")` | `await t.addStory(lib, { name: "Truyện thử" }, env)` |
| `cli("chapter", "add", "truyen-thu", f)` | `await t.addChapter(lib, "truyen-thu", f, env)` |
| `JSON.parse(cli("status", "truyen-thu"))` | `await t.status(lib, "truyen-thu", env)` |
| `JSON.parse(cli("status"))` | `await t.status(lib, undefined, env)` |
| `JSON.parse(cli("story", "show", "truyen-thu"))` | `await t.showStory(lib, "truyen-thu", env)` |

`worker-fail.mjs` dựng dữ liệu bằng `cliEnv` (provider fake) như hiện nay. `story-dialog.mjs`: hàm `reasons` thành `async`, sửa các chỗ gọi cho `await`.

- [ ] **Step 1:** Sửa sáu file theo bảng. Không còn `execFileSync`, `cliFile` trong `scripts/e2e/`.
- [ ] **Step 2:** Run `rg -n "cliFile|dist/cli|execFileSync" scripts/e2e` → chỉ còn `interrupt.mjs` (xoá ở Task 4).
- [ ] **Step 3:** Run `export N2A_OUT_DIR=dist-e2e && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows` → mọi bước `ok`, kết thúc OK.
- [ ] **Step 4:** Run `npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged` (không đặt `N2A_OUT_DIR`) → `packaged e2e OK`.
- [ ] **Step 5:** Commit `test(e2e): dựng thư viện và đọc trạng thái bằng lib-tools thay cho CLI`.

### Task 4: Xoá CLI và các script, test, gói của nó

**Files:**
- Delete: `src/cli/` (toàn bộ), `scripts/build-cli.mjs`, `scripts/package-win.mjs`, `scripts/e2e/interrupt.mjs`, `scripts/e2e/ctrlc-helper.cs`
- Modify: `package.json` (bỏ `bin`, `build:cli`, `package:win`; `check` bỏ `build:cli`; `test:e2e` thành lệnh rỗng; bỏ devDependency `postject`, chạy `npm install` để cập nhật `package-lock.json`; bỏ `postject` khỏi `allowScripts` nếu có)
- Modify: `scripts/paths.mjs` (bỏ `cliFile`)
- Modify: `src/boundaries/scan.ts:28-29` và `src/boundaries/scan.test.ts` (bỏ luật `from: "cli"` và `"cli"` trong `forbiddenDirs` của `core`; bỏ các test `cli may not import…`, các `check("cli/…")`; test edge-tts/sqlite đang dùng đường dẫn `cli/…` thì đổi sang `main/…`)
- Modify: `.gitignore` nếu có dòng riêng cho `dist/cli` hoặc `n2a-windows`

- [ ] **Step 1:** `test:e2e` = `node -e "console.log('CLI đã bỏ (giai đoạn 4): bước này không còn tác dụng. Xoá khi đã áp dụng mục D của docs/ci-workflow-changes.md.')"`.
- [ ] **Step 2:** Xoá file, sửa `package.json`, `paths.mjs`, boundaries.
- [ ] **Step 3:** Run `rg -n "src/cli|dist/cli|cliFile|build:cli|n2a\.js|package:win|postject|interrupt\.mjs|ctrlc-helper" --glob '!docs/**' --glob '!package-lock.json'` → không kết quả (tài liệu sửa ở Task 7–8).
- [ ] **Step 4:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS; số test vitest giảm đúng bằng test của `src/cli` và luật `cli` (so số `Tests` với lần chạy ở Task 3).
- [ ] **Step 5:** Commit `chore: xoá CLI, gói zip SEA, kiểm Ctrl+C của CLI và luật boundaries cho cli`.

### Task 5: Dọn phần chỉ phục vụ CLI trong lõi và app

**Files:**
- Modify: `src/core/library/errors.ts` (bỏ `EXIT_CODES`; giữ các lớp lỗi và `errorCode`)
- Modify: `src/core/library/config.ts` (bỏ `resolveLibraryPath`), `src/core/library/index.ts:1`, `src/core/library/open.test.ts:5,44,47` (bỏ test của `resolveLibraryPath`)
- Modify: `src/core/library/library.ts:47`, `src/core/library/worker.ts:49,113` (`processName?: "app" | "other"`, mặc định `"app"`)
- Modify: `src/core/library/multiprocess-child.ts:7`, `src/main/controller.test.ts:166` (`"cli"` → `"other"`)
- Modify: `src/renderer/src/view.ts:156-158`, `src/renderer/src/view.test.ts:108-109`
- Modify: chú thích nhắc CLI trong `src/main/controller.ts`, `src/main/worker-exit.ts`, `src/main/worker-process.ts`, `src/core/library/library.ts:1605` và các chỗ `rg` tìm thấy

**Interfaces:**
- Produces: `processName?: "app" | "other"` ở `LibraryOptions` và `RunOptions`; `queueView` coi mọi `runner.name !== "app"` là tiến trình khác.

- [ ] **Step 1: Sửa test `view.test.ts` trước**

```ts
expect(queueView({ ...base, runner: { name: "other", since: 0 }, current: null } as any, names, clock))
  .toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể", detail: "từ 14:02", jobId: null });
expect(queueView({ ...base, runner: { name: "other", since: 0 }, current: cur } as any, names, clock))
  .toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể", detail: "từ 14:02 · Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", jobId: 7 });
// library.db from before phase 4: a lock row still named "cli"
expect(queueView({ ...base, runner: { name: "cli", since: 0 }, current: null } as any, names, clock))
  .toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể" });
```

- [ ] **Step 2:** Run `npx vitest run src/renderer/src/view.test.ts` → FAIL (tiêu đề cũ "CLI đang chuyển thể").
- [ ] **Step 3:** Sửa `view.ts` (`if (q.runner && q.runner.name !== "app")`, tiêu đề mới), rồi các file lõi/app còn lại theo danh sách Files. Kiểu của `runner.name` trong `QueueStatus` (nếu là union có `"cli"`) đổi thành `string`.
- [ ] **Step 4:** Run `rg -n 'n2a (library|story|chapter|run|status|cache|settings|convert|voices|job|queue)|"cli"|\bCLI\b' src` → chỉ còn chuỗi `"cli"` trong test Review Focus 3.
- [ ] **Step 5:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 6:** Commit `refactor: bỏ mã thoát, --library và tên tiến trình cli khỏi lõi; hàng chờ báo "Tiến trình khác đang chuyển thể"`.

### Task 6: Bộ cài không launcher, không `PATH`, fuse `runAsNode` tắt

**Files:**
- Delete: `tools/launcher/`, `installer/path.ps1`
- Modify: `installer/installer.nsh` (bỏ macro `customInstall`; trong `customUnInstall` bỏ hai dòng gọi `path.ps1`; giữ hộp hỏi xoá cấu hình), `electron-builder.yml` (bỏ `extraFiles` `bin`; `electronFuses.runAsNode: false`, xoá chú thích "The CLI needs runAsNode…"), `scripts/package-installer.mjs` (bỏ build CLI, chép `cli.js`, `mkdir bin`, `go build`; giữ chép `assets/fonts` → `resources/fonts` và ffmpeg vào `resources/tools`), `package.json` (bỏ `test:launcher`)
- Modify: `scripts/e2e/packaged.yml` (thêm khối `electronFuses` giống hệt `electron-builder.yml`), `scripts/e2e/packaged.mjs`

- [ ] **Step 1: Thêm bước hàng chờ vào `packaged.mjs` (Review Focus 1, 2)**

Trước khi launch: `initLibrary`, `const story = await t.addStory(lib, { name: "Truyện đóng gói" }, env)` (không ảnh: thumbnail tự tạo), `addChapter(lib, story.slug, <file nhỏ>, env)`. `env` thêm `N2A_FFMPEG: ffmpegStatic`, `N2A_FFPROBE: ffprobeStatic.path`. Sau các kiểm hiện có:

```js
const deadline = Date.now() + 60_000;
let state;
while (Date.now() < deadline) {
  state = (await t.status(lib, undefined, env)).stories[0].chapters[0].state;
  if (state === "co-video") break;
  await new Promise((r) => setTimeout(r, 500));
}
ok(state === "co-video", `tiến trình nền của bản đóng gói chạy xong một chương (runAsNode tắt): ${state}`);
const thumb = (await t.showStory(lib, story.slug, env)).thumbnail;
ok(existsSync(join(lib, story.slug, thumb)), "thumbnail tự tạo có file (font tìm thấy trong bản đóng gói)");
```

- [ ] **Step 2:** Run `npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged` → PASS, có hai dòng `ok` mới. Bước mới là lưới an toàn: nó đã xanh khi fuse còn bật, và phải còn xanh sau Step 3.
- [ ] **Step 3:** Sửa bộ cài theo Files; thêm `electronFuses` (`runAsNode: false`, `enableNodeCliInspectArguments: false`) vào `packaged.yml`.
- [ ] **Step 4:** Run lại lệnh Step 2 → `packaged e2e OK`, có hai dòng `ok` mới.
- [ ] **Step 5:** Run `rg -n "launcher|path\.ps1|runAsNode: true|bin\\\\|test:launcher|go build" --glob '!docs/**'` → không kết quả.
- [ ] **Step 6:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 7:** Commit `feat(installer): bỏ launcher và PATH, tắt fuse runAsNode; e2e bản đóng gói chạy xong một chương`.

(Build bộ cài thật cần Windows: kiểm ở giai đoạn 3c'.)

### Task 7: Tài liệu CI làm tay

**Files:**
- Modify: `docs/ci-workflow-changes.md` (thêm mục **D. Giai đoạn 4 — bỏ CLI**; giữ dòng `Trạng thái:` đúng định dạng mà `src/boundaries/workflows.test.ts` đọc)
- Modify: `docs/ci-e2e-app.md`, `docs/ci-installer.md`

Nội dung mục D (theo spec 3.7):
- `ci.yml`, job `check`: xoá bước "Build Ctrl+C helper", `- run: npm run test:e2e`, "Build Windows package", "Upload Windows package"; chú thích bước `npm run check` → `# typecheck → test → build app → build e2e tools → smoke`.
- Làm xong thì xoá script `test:e2e` (lệnh rỗng) khỏi `package.json`.
- Cảnh báo: chạy tay workflow CI (`workflow_dispatch`) trước khi áp dụng D sẽ đỏ ở bước "Build Windows package" (`package:win` không còn).
- `ci-e2e-app.md`: `build:cli` → `build:e2e-tools` trong khối job. `ci-installer.md`: bỏ bước `actions/setup-go` và `npm run test:launcher`; đoạn mô tả bỏ launcher/`PATH`; mục bảo mật giữ nguyên.

- [ ] **Step 1:** Viết mục D, sửa hai tài liệu kia.
- [ ] **Step 2:** Run `npx vitest run src/boundaries/workflows.test.ts` → PASS (test "the manual-change note exists and names its status").
- [ ] **Step 3:** Run `rg -n "build:cli|test:launcher|setup-go|test:e2e\b" docs/ci-*.md` → chỉ còn trong mục D (phần hướng dẫn xoá).
- [ ] **Step 4:** Commit `docs(ci): mục D bỏ CLI; khối e2e-app và installer khớp package.json mới`.

### Task 8: README, AGENTS, thiết kế, nghiệp vụ, ROADMAP

**Files:**
- Rewrite: `README.md` (người dùng app; điều kiện 8 của 3c)
- Modify: `AGENTS.md`, `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `docs/ROADMAP.md`

- [ ] **Step 1: README.** Mục: giới thiệu một đoạn (app đọc truyện thành audio/video bằng Edge hoặc gateway tương thích OpenAI); Trạng thái (link ROADMAP); Cài đặt (Windows, từ artifact `n2a-installer`, câu "workflow `Installer` chưa bật…" giữ nguyên cho tới 3c' — `workflows.test.ts` đọc câu này); Dùng hằng ngày (chọn thư viện, thêm truyện/chương `.txt`, hàng chờ, mở thư mục video, giữ cache giọng 48 giờ chỉnh trong Cài đặt); Khay hệ thống; Windows Defender/SmartScreen; Gỡ cài đặt; Phát triển (`npm ci`, `npm run check`, `npm run test:network`, `npm run build:app && npx electron .`, e2e app/flows/packaged với `build:e2e-tools`, `npm run package:installer` cần Windows). Không còn: lệnh `n2a`, WSL/crawler, zip, mã thoát, `npm link`.
- [ ] **Step 2: AGENTS.md.** Bỏ: dòng mở đầu nói CLI/`n2a convert`/`n2a run`, ghi chú SEA/top-level await, `bin`/`npm link`, "Run the CLI…", launcher/`runAsNode`, `build:cli`, `sweepWork` "at the end of `n2a run`", "the CLI prints them on stderr", "CLI is phase 2" (xuất/nhập), `tests that call…` giữ. Thêm: `build:e2e-tools` và `scripts/e2e/lib/lib-tools.ts` (module test, không phải CLI, không có hợp đồng); `font.ts`/`version.ts` ở `src/main`; luật boundaries còn lại. Dòng "New direction" đổi "phase 4 removes…" thành "phase 4 removed…".
- [ ] **Step 3: thiet-ke-he-thong.md.** Bỏ mục 3.1 CLI và phần CLI của mục 8 (dòng `cli/library-cli.ts`, `cli/font.ts`, mũi tên `cli/library-cli.ts ─▶`); thêm `main/font.ts`, `main/version.ts`; bỏ ghi chú [2026-12-13] về CLI ở đầu file (giữ phần về giai đoạn 5).
- [ ] **Step 4: nghiep-vu.md.** Mục 5 đổi tên "Quy trình chuyển một chương thành audio" và bỏ cú pháp lệnh, mã thoát CLI; giữ mọi quy tắc; ghi chú đầu file bỏ phần CLI.
- [ ] **Step 5: ROADMAP.md.** Đánh `[x]` các mục giai đoạn 4 kèm ngày; dòng "Spec / plan" gắn link spec và plan này; bảng "Đang ở đâu": giai đoạn đang làm → 3c'/5; bảng giai đoạn: 4 ✅.
- [ ] **Step 6:** Run `rg -n "n2a (convert|voices|run|status|library|story|chapter|job|cache|settings)|npm link|build:cli|cli-json|launcher" README.md AGENTS.md docs --glob '!docs/superpowers/specs/**'` → không kết quả (trừ mục D lịch sử trong `ci-workflow-changes.md`, nếu có).
- [ ] **Step 7:** Run `npx vitest run src/boundaries` → PASS.
- [ ] **Step 8:** Commit `docs: README cho người dùng app, AGENTS/thiết kế/nghiệp vụ bỏ CLI; ROADMAP đánh dấu giai đoạn 4`.

### Task 9: Kiểm tổng

- [ ] **Step 1:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 2:** Run `export N2A_OUT_DIR=dist-e2e && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows` → OK. Rồi `unset N2A_OUT_DIR && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged` → OK.
- [ ] **Step 3:** Đối chiếu điều kiện hoàn thành 1–6 của spec (mục 5); điều kiện 7 (Windows) ghi vào ROADMAP giai đoạn 3c' nếu chưa có.
