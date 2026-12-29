### Task 6: Kế thừa và ghi đè trong hộp "Làm sạch"

**Files:**
- Modify: `src/renderer/src/CleanDialog.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/App.tsx`, `src/renderer/src/SettingsScreen.tsx`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `cleanView`, `setStorySwitch`, `setRuleOff`, `textImpact` (Task 4); `RuleBlock`, `SWITCH_LABELS`, `impactQuestion` (Task 5).
- Produces:

```ts
export type FixScope = "here" | "truyen" | "nguon" | "chung"; // fixRequest passes "chung" through like "nguon"
export function switchOptions(globalOn: boolean): { value: "" | "on" | "off"; label: string }[];
// StoryScreen: new prop openTextSettings: () => void. SettingsScreen: new optional prop section?: string, scrolled to once when it opens
```

- [ ] **Step 1: Viết test**

```ts
expect(switchOptions(true).map((o) => o.label)).toEqual(["Theo chung (Bật)", "Bật", "Tắt"]);
expect(switchOptions(false)[0].label).toBe("Theo chung (Tắt)");
expect(fixRequest(che, "nhức nhối", "chung")).toEqual({ here: false, scope: "chung", kind: "che", pattern: "nhức nhối", replacement: "" });
```

- [ ] **Step 2: Chạy** `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3: Cài đặt tab "Quy tắc"** theo bố cục trong spec, từ trên xuống:
  - năm ô chọn công tắc, nhãn lấy từ `SWITCH_LABELS`;
  - "Riêng truyện này": `RuleBlock` với cả ba loại;
  - "Kế thừa": mỗi dòng có tên cấp, quy tắc, nút "Ghi đè" (chỉ `thay`) và "Tắt"; nút "Mở Cài đặt" đóng hộp thoại rồi mở Cài đặt ở `set-text`. Danh sách trống thì ghi "Chưa có quy tắc dùng chung.";
  - "Ghi đè" mở ô nhập "Thay bằng" ngay tại dòng, điền sẵn giá trị kế thừa, nút "Lưu" gọi `addTextRule` với `scope: "truyen"`;
  - "Đã tắt cho truyện này" với nút "Bật lại"; "Đã bỏ qua" giữ như cũ. Hai phần này ẩn khi trống.
- [ ] **Step 4: Cài đặt tab "Cần xem":** `SCOPES` thêm `{ id: "chung", label: "Mọi truyện" }` ở cuối; phạm vi chọn sẵn không đổi. Phạm vi "Cả nguồn" và "Mọi truyện" hỏi `impactQuestion` trước khi lưu. "Mở Cài đặt" khi còn chữ chưa áp dụng vẫn qua `useCloseGuard`.
- [ ] **Step 5: Chạy** `npm run check` → PASS. Chụp tab "Quy tắc" có đủ bốn phần để kiểm bố cục.
- [ ] **Step 6: Commit** `feat(ui): truyện kế thừa, ghi đè hoặc tắt quy tắc chung`

---

