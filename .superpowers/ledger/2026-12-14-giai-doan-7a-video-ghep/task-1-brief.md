### Task 1: Schema 12

**Files:**
- Modify: `src/core/library/store.ts` (`MIGRATIONS`)
- Modify: `src/core/library/test-helpers.ts` (thêm `makeV11Library`)
- Modify: `scripts/smoke.mjs`
- Test: `src/core/library/open.test.ts`

**Interfaces:**
- Produces: `SCHEMA_VERSION === 12`; các bảng `assets`, `video_jobs`, `videos` và cột `stories.video_mix` (spec 4.2); `makeV11Library(root, seed?, o?)` (dừng ở bước 3).

- [ ] **Step 1: Viết test hỏng** `test.each([false, true])("a phase-6b library (schema 11) is lifted to 12 (wal=%s)")` trong `open.test.ts`:
  - dựng thư viện bằng `makeV11Library` với một truyện, rồi mở bằng `makeLibrary`;
  - kiểm `user_version = 12`, truyện còn nguyên với `video_mix IS NULL`, ba bảng mới tồn tại và đều rỗng;
  - sửa các chỗ đang kỳ vọng `toBe(11)` thành `SCHEMA_VERSION`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/open.test.ts`. Mong đợi: FAIL (`makeV11Library` chưa có).
- [ ] **Step 3: Thêm bước 3 (11 → 12) vào `MIGRATIONS`** với SQL của spec 4.2. Comment đầu bước: `// Step 3 (11 -> 12): asset store and composed videos (phase 7).` Thêm `makeV11Library` (`createDbAtStep(..., 3, ...)`).
- [ ] **Step 4: Smoke.** `scripts/smoke.mjs`: `"nâng 9 → 11"` đổi thành `"nâng 9 → 12"`, `userVersion === 12`.
- [ ] **Step 5: Chạy** `npx vitest run src/core/library && npm run build:app && npm run build:e2e-tools && npm run smoke`. Mong đợi: tất cả xanh.
- [ ] **Step 6: Commit** `feat(library): schema 12 cho kho tài nguyên và video ghép`.

---

