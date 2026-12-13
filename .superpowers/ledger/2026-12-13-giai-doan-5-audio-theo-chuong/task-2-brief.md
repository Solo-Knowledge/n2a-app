### Task 2: Schema gộp phiên bản 9 và `LibraryTooOld`

Schema giữ **các cột hiện hành** (còn `video_*`, `bg_*`) để lõi chạy nguyên; Task 3 và 4 sửa phần tử này.

**Files:**
- Modify: `src/core/library/store.ts` (`MIGRATIONS` 1 phần tử, `BASE_VERSION`, `SCHEMA_VERSION`, `migrate`, `openDb`)
- Modify: `src/core/library/errors.ts` (`LibraryTooOld`), `src/core/library/index.ts` (export)
- Modify: `src/core/library/library.ts` (xoá `takeNotice`), `src/main/api.ts` (xoá `takeNotice`), `src/renderer/src/App.tsx:46`, `src/renderer/src/api.ts`, `src/shared/ipc.ts` (`AppState` thêm `{ kind: "too-old"; path: string }`), `src/main/controller.ts:142,178`, `src/renderer/src/Setup.tsx`
- Test: `src/core/library/open.test.ts` (viết lại), `src/core/library/library.test.ts:670-700` (xoá test migrate sang edge), `src/core/library/multiprocess.test.ts:73-87`, `src/main/controller.test.ts:~298`

**Interfaces:**
- Produces: `BASE_VERSION` (9), `SCHEMA_VERSION`, `class LibraryTooOld extends Error { code = "LibraryTooOld" }`, `AppState` có `"too-old"`.

- [ ] **Step 1: Write the failing tests** trong `open.test.ts` (xoá mọi test chuyển dữ liệu cũ: listen_positions, description, azure/google/openai + notice, work columns, work_cache_key — dòng 42–204):
  - `a new library is created at schema 9 without listen_positions or settings.notice`: `user_version === 9 === SCHEMA_VERSION`; `sqlite_master` không có `listen_positions`; `PRAGMA table_info(settings)` không có `notice`.
  - `a pre-phase-5 library is refused before anything is written` — `test.each([1, 5, 8])`: tạo `library.db` bằng `new DatabaseSync`, `PRAGMA user_version = v`, một bảng `stories` rỗng, đóng; giữ thêm một kết nối khác mở `BEGIN IMMEDIATE` (Review Focus 1); đọc bytes; `expect(() => openLibrary(root)).toThrow(LibraryTooOld)` và `initLibrary` rejects `LibraryTooOld`; bytes giống hệt, không có file `library.db-wal` mới.
  - `a database from a newer n2a is refused and left untouched` giữ nguyên (đã dùng `SCHEMA_VERSION + 1`).
  - `migrate skips steps another process already applied (CB-04)`: `migrate(db, 0)` rồi `migrate(db, SCHEMA_VERSION)` không ném, `user_version === SCHEMA_VERSION`.
- [ ] **Step 2:** Run `npx vitest run src/core/library/open.test.ts` → FAIL (`LibraryTooOld` chưa có, version 8 ≠ 9).
- [ ] **Step 3:** Implement: một phần tử `MIGRATIONS` = `CREATE TABLE` của schema hiện hành sau 8 bước (settings có `provider NOT NULL DEFAULT 'edge'`, `work_keep_hours NOT NULL DEFAULT 48`, không `notice`; stories có `provider`, `description`; chapters có `work_*` 7 cột), không `listen_positions`. `migrate(db, known)`: `for (let v = Math.max(known, BASE_VERSION - 1); v < SCHEMA_VERSION; v++)` áp `MIGRATIONS[v - (BASE_VERSION - 1)]`, đặt `user_version = v + 1`; `known === 0` bắt đầu ở bước 9. `openDb`: `const v = readVersion(path); if (v > SCHEMA_VERSION) throw new LibraryTooNew(); if (v > 0 && v < BASE_VERSION) throw new LibraryTooOld();`.
- [ ] **Step 4:** Controller: `e instanceof LibraryTooOld ? { kind: "too-old", path }`; dòng 178 thêm `"too-old"` vào danh sách thử lại. Setup: khối `too-old` với `<h2>` là câu thông báo ở Global Constraints và `<p>{state.path}</p>`; nút "Chọn thư viện khác". Test `controller.test.ts`: `a pre-phase-5 library gives appState too-old` (tạo DB `user_version = 8`, `appState().kind === "too-old"`).
- [ ] **Step 5:** Xoá `takeNotice` (lõi, main, renderer) và test của nó; sửa `multiprocess.test.ts` dòng 81: `SCHEMA_VERSION - 1` (= 8) giờ là thư viện cũ và bị từ chối, nên test CB-04 dùng DB rỗng (`user_version = 0`) để hai tiến trình cùng migrate lên 9.
- [ ] **Step 6:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 7:** Commit `feat(library): gộp schema thành phiên bản 9, từ chối thư viện cũ (LibraryTooOld)`.

