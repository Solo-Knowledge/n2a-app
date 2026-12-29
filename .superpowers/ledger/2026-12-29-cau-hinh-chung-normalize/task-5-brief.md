### Task 5: Mục "Chuẩn hoá văn bản" trong Cài đặt

**Files:**
- Create: `src/renderer/src/TextRulesSettings.tsx`, `src/renderer/src/RuleBlock.tsx`
- Modify: `src/renderer/src/SettingsScreen.tsx`, `src/renderer/src/CleanDialog.tsx` (dùng `RuleBlock` tách ra), `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: IPC của Task 4.
- Produces:

```ts
// view.ts
export const SWITCH_LABELS: Record<SwitchId, { label: string; off: string }>;
export function impactQuestion(stories: number): string;
// RuleBlock.tsx: the list and the "Thêm" form of one level; the caller saves
export function RuleBlock(p: { rules: RuleRow[]; kinds: readonly RuleKind[]; busy: boolean; onAdd: (r: { kind: RuleKind; pattern: string; replacement: string }) => Promise<boolean>; onRemove: (r: RuleRow) => Promise<unknown> }): ReactNode;
// TextRulesSettings.tsx
export function TextRulesSettings(): ReactNode;
```

Chữ của công tắc (`label` / `off` là câu giải thích khi tắt):

| id | label | off |
|---|---|---|
| `cat` | Cắt watermark | Tắt: câu quảng cáo của trang nguồn được đọc thành tiếng. |
| `che` | Sửa chữ bị che | Tắt: chữ có dấu * được gửi đọc nguyên văn. |
| `dots` | Bỏ dòng chỉ có "..." | Tắt: dòng đó thành chỗ ngắt cảnh, nghỉ dài. |
| `colon` | Nối dòng sau dấu ":" | Tắt: nghỉ lâu hơn trước lời thoại. |
| `lines` | Nối dòng bị ngắt giữa câu | Tắt: mỗi dòng của file là một đoạn. |

`impactQuestion(3)` = `Áp dụng cho 3 truyện. Chương nào đổi bản đọc sẽ có audio cũ bị "lệch". Tiếp tục?`

- [ ] **Step 1: Viết test** cho `impactQuestion(3)`, và test mọi `SWITCH_IDS` đều có nhãn trong `SWITCH_LABELS`.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3: Cài đặt.** Thêm `{ id: "set-text", label: "Chuẩn hoá văn bản" }` vào `SECTIONS`, ngay sau `set-sources`, và `Card` tương ứng chứa `TextRulesSettings`:
  - nhóm "Mặc định cho mọi truyện": năm ô tick, dòng giải thích dưới mỗi ô, nút "Xem" mở danh sách chữ che có sẵn;
  - nhóm "Quy tắc": ô chọn cấp có nhãn (`aria-label`) `Cấp quy tắc`, gồm `Chung`, `Nguồn <tên>`, `Giọng đọc <tên>`, rồi `RuleBlock` của cấp đang chọn. Cấp giọng đọc chỉ có loại "Thay từ". Giữ class `.clean-rule-list` và `aria-label="Xoá quy tắc"`;
  - đổi công tắc, thêm hoặc xoá quy tắc: gọi `textImpact` rồi `confirm(impactQuestion(n))`, đồng ý mới lưu. Huỷ thì ô tick và chữ đang gõ giữ nguyên như trước khi bấm.
- [ ] **Step 4: Chạy** `npm run check` → PASS. Mở app dưới Xvfb với `N2A_PROVIDER=fake`, chụp mục này ở cỡ cửa sổ mặc định và nhỏ nhất; không tràn ngang, không có lỗi console.
- [ ] **Step 5: Commit** `feat(ui): mục Chuẩn hoá văn bản trong Cài đặt`

---

