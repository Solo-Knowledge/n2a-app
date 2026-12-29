### Task 4: Hộp thoại "Làm sạch"

**Files:**
- Create: `src/renderer/src/CleanDialog.tsx`
- Modify: `src/renderer/src/StoryScreen.tsx`, `SpeechEditor.tsx`, `speech-merge.ts`, `view.ts`, `styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: các lệnh IPC của Task 3, `RuleSet` và `fitsMask` của Task 1.
- Produces:

```ts
// CleanDialog.tsx
export function CleanDialog(p: { slug: string; name: string; onClose: () => void }): JSX.Element;
// view.ts
export type FixScope = "here" | "truyen" | "nguon";
/** What "Sửa"/"Cắt" sends: a hand edit, or a rule. */
export function fixRequest(g: { kind: IssueKind; phrase: string }, value: string, scope: FixScope):
  | { here: true; replacement: string }
  | { here: false; scope: "truyen" | "nguon"; kind: RuleKind; pattern: string; replacement: string };
export function placesLabel(count: number, positions: number[]): string; // "3 chỗ · chương 12, 31"
```

- [ ] **Step 1: Viết test hỏng**

```ts
const che = { kind: "che" as const, phrase: "nh*c nh*i" };
expect(fixRequest(che, " nhức nhối ", "truyen")).toEqual({ here: false, scope: "truyen", kind: "che", pattern: "nhức nhối", replacement: "" });
expect(fixRequest(che, "đau", "nguon")).toEqual({ here: false, scope: "nguon", kind: "thay", pattern: "nh*c nh*i", replacement: "đau" });
expect(fixRequest(che, "nhức nhối", "here")).toEqual({ here: true, replacement: "nhức nhối" });
expect(fixRequest({ kind: "rac", phrase: "Đọc tại abc.xyz" }, "Đọc tại abc.xyz", "nguon")).toEqual({ here: false, scope: "nguon", kind: "cat", pattern: "Đọc tại abc.xyz", replacement: "" });
expect(fixRequest({ kind: "rac", phrase: "Đọc tại abc.xyz" }, "Đọc tại abc.xyz", "here")).toEqual({ here: true, replacement: "" });
expect(placesLabel(3, [12, 31, 31])).toBe("3 chỗ · chương 12, 31");
expect(placesLabel(9, [1, 2, 3, 4, 5, 6])).toBe("9 chỗ · chương 1, 2, 3, 4, 5…");
```

Run: `npx vitest run src/renderer/src/view.test.ts`
Expected: FAIL.

- [ ] **Step 2: Viết hai hàm trong `view.ts`, chạy lại, thấy PASS**

- [ ] **Step 3: Viết `CleanDialog.tsx`** theo hình trong mục "Giao diện" của spec, bằng `Modal`, `useUi`, `useCloseGuard` sẵn có

- Tab `Cần xem N` và `Quy tắc` (`role="tab"`). Không có chỗ nào: `Không còn chỗ nào cần xem.`
- Mỗi nhóm: tên, `placesLabel`, câu trích, ô nhập (nhãn `Sửa thành` hoặc `Cắt câu`) điền sẵn gợi ý đầu tiên hoặc câu nghi, chọn phạm vi `Chỉ chỗ này` / `Cả truyện` / `Cả nguồn`, nút `Sửa` hoặc `Cắt`, nút `Bỏ qua`. Mặc định `Cả truyện`; riêng nghi watermark mặc định `Cả nguồn`, chữ hỏng mặc định `Chỉ chỗ này`. Khi nhóm có nhiều chỗ và chọn `Chỉ chỗ này` thì áp dụng cho chỗ đang trích, và có nút sang chỗ kế tiếp.
- Tab Quy tắc: ba khối theo cấp, hai ô tick, danh sách có sẵn chỉ xem được, thêm và xoá quy tắc của mình, mục `Đã bỏ qua` với nút `Báo lại`. Form thêm ở cấp nguồn và provider ghi rõ `Áp dụng cho N truyện`.
- Chân hộp thoại: khi `staleAudio` không rỗng, hiện `N chương có audio cũ khác bản đọc mới` và nút `Tạo lại audio` gọi `createJob(slug, staleAudio)`.
- Tải lại khi có sự kiện `changed`, không làm mất chữ đang gõ ở nhóm khác.

- [ ] **Step 4: Thêm nút vào `StoryScreen.tsx`**, cạnh `Sửa truyện`: `Làm sạch`, kèm `textIssues` khi lớn hơn 0

- [ ] **Step 5: Màn hình so sánh dùng cùng quy tắc**

`openSpeechMerge` nhận thêm `rules` trong `start`, và dùng `autoSpeech(..., start.rules)` ở cả hai chỗ gọi. `SpeechEditor` đã truyền thẳng kết quả `chapterReading` nên chỉ cần kiểu khớp.

- [ ] **Step 6: Kiểm và commit**

Run: `npm run typecheck && npx vitest run src/renderer && npm run build:app`
Expected: PASS, gồm `style-guard.test.ts`.

```bash
git add src && git commit -m "feat(ui): hộp thoại Làm sạch với danh sách duyệt và quy tắc ba cấp"
```

---

