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

