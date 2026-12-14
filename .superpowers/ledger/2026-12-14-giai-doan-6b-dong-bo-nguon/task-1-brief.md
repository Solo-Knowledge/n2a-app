### Task 1: Schema 11

**Files:**
- Modify: `src/core/library/store.ts` (`MIGRATIONS`)
- Modify: `src/core/library/test-helpers.ts` (thêm `makeV10Library`)
- Modify: `scripts/smoke.mjs`
- Test: `src/core/library/open.test.ts`

**Interfaces:**
- Produces:
  - `SCHEMA_VERSION === 11`;
  - các cột của spec 4.1, **trừ** `stories.new_chapters` (thay bằng `chapters.is_new`, xem Global Constraints);
  - thêm `chapters.is_new INTEGER NOT NULL DEFAULT 0` và `chapters.force_open INTEGER NOT NULL DEFAULT 0`;
  - bảng `source_removed(story_id, source_url)`;
  - `makeV10Library(root: string, seed?: (db: Db) => void, o?: { wal?: boolean }): Promise<void>`, như `makeV9Library` nhưng dừng ở bước 2.

- [ ] **Step 1: Viết test hỏng** trong `open.test.ts`:
  - `test("a phase-6a library (schema 10) is lifted to 11 with its data intact")`:
    - `makeV10Library` với một truyện `source = 'webnovel-vn'`, `toc_done = 1`, `created_at = 500`;
    - chương 1: có văn bản `text_hash = 'h1'`, `title = 'Một'`, `source_url` có giá trị;
    - chương 2: `fetch_state = 'bi-khoa'`, `title = 'Hai'`;
    - chương 3: thêm tay, `source_url = NULL`;
    - mở bằng `makeLibrary` cùng thư mục.
  - Kiểm:
    - `user_version = 11`;
    - chương 1: `source_hash = 'h1'`, `source_title = 'Một'`;
    - chương 2: `source_hash IS NULL`, `source_title = 'Hai'`;
    - chương 3: `source_title IS NULL`;
    - truyện: `checked_at = 500`, `auto_check = 1`, `auto_audio = 0`, `check_wanted = 0`;
    - `source_removed` rỗng.
  - Cùng test với `{ wal: true }` (`test.each([false, true])`).
  - Sửa hai chỗ đang kỳ vọng `toBe(10)` (dòng ~48 và ~127) thành `SCHEMA_VERSION`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/open.test.ts`. Mong đợi: FAIL (`user_version` là 10, `makeV10Library` chưa có).

- [ ] **Step 3: Thêm bước 2 (10 → 11) vào `MIGRATIONS`.** Dùng SQL của spec 4.1, bỏ `new_chapters`, thêm `is_new` và `force_open`. Comment đầu bước: `// Step 2 (10 -> 11): keeping sourced stories in step with their source (phase 6b).` Thêm `makeV10Library` vào `test-helpers.ts` (`createDbAtStep(..., 2, ...)`).

- [ ] **Step 4: Chạy** `npx vitest run src/core/library/open.test.ts src/core/library/multiprocess.test.ts`. Mong đợi: PASS.

- [ ] **Step 5: Smoke.** Trong `scripts/smoke.mjs`, bước "nâng 9 → 10" thành "nâng 9 → 11" (`userVersion === 11`). Thêm kiểm truyện cũ có `auto_check === 1`. Chạy `npm run build:app && npm run smoke`. Mong đợi: mọi dòng xanh.

- [ ] **Step 6: Commit** `feat(library): schema 11 cho đồng bộ với nguồn`.

---

