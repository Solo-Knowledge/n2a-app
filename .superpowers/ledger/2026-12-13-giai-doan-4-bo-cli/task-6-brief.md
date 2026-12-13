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

