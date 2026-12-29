### Task 4: Hộp thoại "Khoảng nghỉ"

**Files:**
- Create: `src/renderer/src/PauseDialog.tsx`
- Modify: `src/renderer/src/SettingsScreen.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: IPC của Task 3.
- Produces:

```ts
export function PauseDialog(p: { id: string; label: string; builtin: boolean; onClose: () => void }): JSX.Element;
// view.ts
export function parseSeconds(text: string): number | null; // → whole ms within 100..3000, else null
export function secondsText(ms: number): string;           // 450 → "0,45", 1200 → "1,2", 1000 → "1"
```

- [ ] **Step 1: Viết test hỏng**

```ts
test.each<[string, number | null]>([
  ["0,45", 450], ["0.45", 450], [" 1,2 ", 1200], [".5", 500], ["3", 3000], ["0,1", 100],
  ["", null], ["99", null], ["0,05", null], ["-1", null], ["1,2,3", null], ["abc", null],
])("parseSeconds(%j)", (t, ms) => expect(parseSeconds(t)).toBe(ms));
test.each([[450, "0,45"], [1200, "1,2"], [1000, "1"]])("secondsText(%i)", (ms, t) => expect(secondsText(ms)).toBe(t));
```

Run: `npx vitest run src/renderer/src/view.test.ts`
Expected: FAIL.

- [ ] **Step 2: Viết hai hàm, chạy lại, thấy PASS**

- [ ] **Step 3: Viết `PauseDialog.tsx`** theo hình trong mục "Giao diện" của spec, bằng `Modal`, `useCloseGuard`, `useUi` sẵn có

- Hai lựa chọn `Rút ngắn` và `Giữ nguyên như provider đọc`. Chọn cái sau thì ba ô bị tắt nhưng giữ số đang có.
- Nhãn ô: `Hết câu`, `Hết đoạn`, `Ngắt cảnh`. Ô sai hiện `Nhập từ 0,1 đến 3 giây.` ngay dưới ô (`aria-invalid`), và nút Lưu bị tắt.
- `Về mặc định` đưa biểu mẫu về `default`, chưa lưu. Khi `value` là `null` mà bật `Rút ngắn` thì điền `suggested`.
- Dòng giải thích: `Chỉ rút ngắn chỗ nghỉ dài hơn mức này. Áp dụng cho chương tạo từ bây giờ, audio cũ giữ nguyên.` Provider tự thêm có thêm dòng: `Provider này không gửi mốc câu, nên trong mỗi lượt đọc chỉ dùng mức hết câu.`
- Lưu xong báo `Đã lưu khoảng nghỉ của <tên>.`

- [ ] **Step 4: Thêm nút `Khoảng nghỉ`** vào mỗi hàng provider TTS trong `SettingsScreen.tsx`, trước nút `Giọng` hoặc `Sửa`. Hàng provider ảnh và văn bản không có nút này.

- [ ] **Step 5: Kiểm và commit**

Run: `npm run typecheck && npx vitest run src/renderer && npm run build:app`
Expected: PASS.

```bash
git add src && git commit -m "feat(ui): hộp thoại Khoảng nghỉ cho provider TTS"
```

---

