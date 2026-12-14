### Task 3: Kho tài nguyên trong core (`core/library/assets.ts`)

**Files:**
- Create: `src/core/library/assets.ts`
- Modify: `src/core/library/library.ts` (thêm `assetDir(kind)`; `sweepWork` gọi dọn `.part` của kho; uỷ quyền vài dòng)
- Modify: `src/core/library/index.ts` (export)
- Test: `src/core/library/assets.test.ts`

**Interfaces:**
- Consumes: Task 1 (bảng `assets`), Task 2 (`normalizeVideo`, `normalizeSound`, `AssetInvalid`).
- Produces:
  - `type AssetKind = "video" | "sound"`;
  - `type AssetState = "cho" | "dang-xu-ly" | "san-sang" | "loi"`;
  - `type Asset = { id: number; kind: AssetKind; name: string; state: AssetState; durationS: number | null; error: string | null; progress: number | null }` (`progress` 0..1, chỉ khi `dang-xu-ly`, giữ trong bộ nhớ);
  - `addAssets(lib, kind, paths: string[]): Asset[]`. `name` là tên file không đuôi, NFC. Đường dẫn không tồn tại thì ném `InputError`.
  - `listAssets(lib, kind?): Asset[]`, theo `added_at, id`;
  - `renameAsset(lib, id, name)`. Tên trim, rỗng thì `InputError`, dài tối đa 120 ký tự.
  - `removeAsset(lib, id): Promise<void>`. Tài nguyên đang được dùng bởi job video chưa xong thì ném `InputError("Đang được dùng bởi job video #N. Huỷ job đó trước.")`. Lỗi xoá file thì ghi vào `pending_deletes`.
  - `retryAsset(lib, id)`: `loi` → `cho`. Không còn `src_path` thì ném `InputError("Không còn file gốc, hãy thêm lại.")`.
  - `resetInterruptedAssets(lib)`: `dang-xu-ly` → `cho` và xoá mọi `_assets/*/*.part.*`. `openLibrary` gọi hàm này.
  - `runAssetPrep(lib, o: { tools: FfmpegTools; signal?: AbortSignal; onEvent?: (e: AssetEvent) => void }): Promise<void>`. Hàm làm lần lượt các dòng `cho` theo `id` cho tới khi hết, hoặc tới khi bị abort.
  - `type AssetEvent = { event: "asset-progress"; id: number; progress: number } | { event: "asset-done"; id: number } | { event: "asset-failed"; id: number; error: string }`.
  - Hàm nội bộ `assetsInUse(lib): Map<number, number>` (asset id → job id) đọc `video_jobs.mix` của job ở trạng thái `cho`, `dang-chay` hoặc `tam-dung`. Task 7 cũng dùng hàm này.

- [ ] **Step 1: Viết test hỏng:**
  - `test("an added video is normalized in the background and becomes san-sang")`: `addAssets` → `state 'cho'` → `runAssetPrep` → `state 'san-sang'`, `durationS ≈ 3`, file `_assets/video/<id>.mp4` tồn tại, `src_path IS NULL`, có sự kiện `asset-done`.
  - `test("a broken file ends in loi with the reason and leaves no file")`.
  - `test("source file removed before prep → loi 'Không tìm thấy file gốc'")`.
  - `test("prep interrupted (abort) → reopening sets dang-xu-ly back to cho and removes .part files")` (Review Focus 5).
  - `test("rename changes only the display name")`.
  - `test("remove is refused while an unfinished video job uses the asset, allowed after cancel")`: chèn tay dòng `jobs` (`kind 'video'`, `cho`) cùng dòng `video_jobs` có `mix` chứa id đó.
  - `test("a slug can never collide with _assets")`: `slugify("Assets") !== "_assets"` và `validateCustomSlug("_assets")` ném lỗi.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/assets.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.** Đặt `dang-xu-ly` trong một giao dịch ngắn. Ghi vào `<id>.part.<ext>`, đổi tên, rồi cập nhật `state`, `file`, `duration` và đặt `src_path = NULL` trong một giao dịch. Bắt `AssetInvalid` và `FfmpegError` → `loi` (thông điệp `AssetInvalid` giữ nguyên; lỗi ffmpeg thành "Không đọc được file."). Bị abort thì để dòng `dang-xu-ly`; lần mở sau `resetInterruptedAssets` lo.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(library): kho tài nguyên video nguồn và âm thanh nền`.

---

