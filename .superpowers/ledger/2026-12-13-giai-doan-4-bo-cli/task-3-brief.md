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

