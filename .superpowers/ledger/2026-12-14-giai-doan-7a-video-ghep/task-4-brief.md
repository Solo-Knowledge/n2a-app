### Task 4: Kho trong app — IPC, vòng nền, tab "Tài nguyên"

**Files:**
- Modify: `src/main/controller.ts` (`Dialogs.pickVideoFiles/pickSoundFiles`; `scheduleAssetPrep`, chạy khi mở thư viện và sau `addAssets`/`retryAsset`; abort và chờ trước khi đóng thư viện, như `stopSweep`)
- Modify: `src/main/api.ts`, `src/main/index.ts` (hộp chọn file), `src/shared/ipc.ts` (`AppEvent` thêm `{ type: "assets"; event: AssetEvent }`)
- Create: `src/renderer/src/AssetsScreen.tsx`
- Modify: `src/renderer/src/Sidebar.tsx`, `App.tsx` (tab `"assets"`, nhãn "Tài nguyên", icon `Clapperboard` từ `lucide-react`, đứng sau "Job"), `src/renderer/src/api.ts`, `view.ts` (`assetStateLabel(a: Asset): string`, `formatDuration(s: number): string` → `"4:12:00"` / `"3:05"`)
- Test: `src/main/controller.test.ts`, `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces lệnh IPC:
  - `listAssets()`;
  - `addAssets(kind)`: main mở hộp chọn, `multiSelections`. Bộ lọc video gồm `mp4 mkv mov webm avi m4v`; âm thanh gồm `mp3 m4a wav ogg flac opus aac`. Trả về `Asset[]` vừa thêm, hoặc `[]` khi người dùng huỷ.
  - `renameAsset(id, name)`, `removeAsset(id)`, `retryAsset(id)`.

- [ ] **Step 1: Viết test hỏng** trong `controller.test.ts` (dialog giả trả về file do `makeMedia` tạo):
  - `test("addAssets picks files in main, normalizes them in the background and pushes assets events")`;
  - `test("closing the library aborts asset prep and awaits it")`.

  Trong `view.test.ts`, test `assetStateLabel` (`"Đang chờ"`, `"Đang chuẩn hoá 42%"`, `"Sẵn sàng"`, `"Lỗi: <lý do>"`) và `formatDuration`.
- [ ] **Step 2: Chạy** `npx vitest run src/main src/renderer/src/view.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** phần main/IPC, rồi `AssetsScreen`:
  - hai khối "Video nguồn" và "Âm thanh nền";
  - mỗi dòng: tên (sửa tại chỗ), thời lượng, trạng thái, "Thử lại" (khi `loi`), "Xoá" (hỏi trước qua hộp xác nhận có sẵn trong `kit.tsx`);
  - nút "Thêm video…" và "Thêm âm thanh…";
  - dùng class có sẵn trong `styles.css`; `style-guard.test.ts` phải còn xanh.
- [ ] **Step 4: Chạy** `npm run typecheck && npx vitest run`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(app): tab Tài nguyên và chuẩn hoá ở nền`.

---

