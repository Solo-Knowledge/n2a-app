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

