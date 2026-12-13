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

