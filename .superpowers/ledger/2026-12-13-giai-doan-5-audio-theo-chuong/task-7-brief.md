### Task 7: UI màn hình truyện: khoảng chương, shift+click, nhãn

**Files:**
- Modify: `src/renderer/src/view.ts` (thêm `rangeToggle`, `rangeJobPreview`), `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/LibraryScreen.tsx`, `src/main/tray-model.ts` (nếu có chữ "video"), các hộp xác nhận xoá
- Test: `src/renderer/src/view.test.ts`, `src/main/tray-model.test.ts`

**Interfaces:**
- Consumes: `api.createRangeJob` (Task 6), `chapterBadge` (Task 5).
- Produces:
  - `rangeToggle(selected: Set<number>, order: number[], anchor: number | null, clicked: number): Set<number>` — `order` là id theo thứ tự hiện; `anchor` là id.
  - `rangeJobPreview(chapters: { position: number; state: string }[], from: string, to: string): { ok: false } | { ok: true; todo: number; done: number }`.

- [ ] **Step 1: Write the failing tests** `view.test.ts`:
  - `rangeToggle selects the run from anchor to clicked when clicked becomes selected`: `rangeToggle(new Set([2]), [1,2,3,4,5], 2, 5)` → `{2,3,4,5}`.
  - `rangeToggle clears the run when clicked becomes unselected`: `rangeToggle(new Set([1,2,3,4]), [1,2,3,4], 1, 4)` → `new Set()` (trạng thái đích là trạng thái của `clicked` **sau** cú click: đang chọn → bỏ chọn cả dải).
  - `rangeToggle works upward` (anchor 4, clicked 2).
  - `rangeToggle: a vanished anchor acts like a plain click` (Review Focus 4): anchor 9 không có trong `order` → chỉ bật/tắt `clicked`.
  - `rangeJobPreview`: `("2","5")` trên 5 chương có chương 3 `co-audio` → `{ ok: true, todo: 3, done: 1 }`; `("", "5")`, `("0","2")`, `("3","2")`, `("1","6")`, `("1.5","2")` → `{ ok: false }` (Review Focus 3).
- [ ] **Step 2:** Run `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3:** Implement hai hàm thuần.
- [ ] **Step 4:** `StoryScreen.tsx`: state `anchor: number | null` (id); `onClick` của checkbox đọc `e.shiftKey` → `rangeToggle`, ngược lại bật/tắt và đặt `anchor`. Thanh công cụ theo sketch của spec mục 3.5: "Tạo audio chương chưa có", hai `<input type="number" min={1} max={n}>` với nhãn "Từ chương"/"đến", nút `Tạo audio (${todo} chương)` + ` (bỏ qua ${done} đã có)` khi `done > 0`, tắt khi `!ok || todo === 0`; sau khi tạo, `notify` nói số chương vào job, `alreadyDone`, `skipped.length`. Nhãn: "Mở thư mục audio", "x/y có audio". `LibraryScreen`, `tray-model`, hộp xác nhận xoá: "video" → "audio".
- [ ] **Step 5:** Run `rg -n -i "video" src/renderer src/main src/shared --glob '!*.test.ts'` → không còn chữ nào nói về đầu ra của chương (kiểm từng dòng; `src/main/index.ts:30` đổi thành "Chuyển truyện chữ tiếng Việt thành audio.").
- [ ] **Step 6:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 7:** Commit `feat(ui): tạo audio theo khoảng chương, shift+click chọn dải, nhãn audio`.

