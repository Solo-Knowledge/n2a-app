### Task 1: Quy tắc bốn cấp, thay từ một lượt

**Files:**
- Modify: `src/core/text/rules.ts`
- Test: `src/core/text/rules.test.ts`

**Interfaces:**
- Produces:

```ts
export type ReadingOpts = { dots: boolean; colon: boolean; lines: boolean }; // true = the step runs
export const DEFAULT_READING: ReadingOpts = { dots: true, colon: true, lines: true };
export type RuleSet = {
  builtinCuts: boolean;
  builtinMasks: boolean;
  global: TextRule[];    // new
  source: TextRule[];
  provider: TextRule[];
  story: TextRule[];
  ignored: string[];
  reading: ReadingOpts;  // new; applyRules ignores it, autoSpeech uses it (Task 2)
};
// NO_RULES: global [], reading DEFAULT_READING
```

- [ ] **Step 1: Viết test cho thứ tự và một lượt** (dùng helper `thay`, `che` sẵn có trong file)

```ts
test("the most specific level wins for the same phrase", () => {
  const all = { ...NO_RULES, global: [thay("A", "1")], source: [thay("A", "2")], provider: [thay("A", "3")], story: [thay("A", "4")] };
  expect(applyRules("A", all)).toBe("4");
  expect(applyRules("A", { ...all, story: [] })).toBe("3");
  expect(applyRules("A", { ...all, story: [], provider: [] })).toBe("2");
  expect(applyRules("A", { ...all, story: [], provider: [], source: [] })).toBe("1");
});
test("replaced text is never replaced again", () => {
  expect(applyRules("5%", { ...NO_RULES, story: [thay("%", " phân")], global: [thay("phân", "x"), thay("%", "y")] })).toBe("5 phân");
  expect(applyRules("a b", { ...NO_RULES, global: [thay("a", "b"), thay("b", "a")] })).toBe("b a");
});
test("overlapping phrases: the level first, then the longer phrase", () => {
  expect(applyRules("A Mạc Lí", { ...NO_RULES, global: [thay("A Mạc Lí", "dài")], story: [thay("Mạc", "ngắn")] })).toBe("A ngắn Lí");
  expect(applyRules("A Mạc Lí", { ...NO_RULES, global: [thay("Mạc", "ngắn"), thay("A Mạc Lí", "dài")] })).toBe("dài");
});
test("masks: story, then source, then the shared ones with the built-in table", () => {
  expect(applyRules("ch*t", { ...NO_RULES, source: [che("chút")], global: [che("chết")] })).toBe("chút");
  expect(applyRules("ch*t", { ...NO_RULES, global: [che("chết"), che("chút")] })).toBe("ch*t");
});
test("cuts add up from every level", () => {
  const cut = (pattern: string) => ({ kind: "cat" as const, pattern, replacement: "" });
  expect(applyRules("Hết. Tin một\nXong. Tin hai", { ...NO_RULES, global: [cut("Tin một")], story: [cut("Tin hai")] })).toBe("Hết.\nXong.");
});
```

- [ ] **Step 2: Chạy, thấy đỏ.** `npx vitest run src/core/text/rules.test.ts` → FAIL ở các test mới.
- [ ] **Step 3: Sửa `rules.ts`.**
  - Thứ tự cắt: mẫu có sẵn, `global`, `source`, `story`.
  - `levels(rules)` trả ba bảng: `story`; `source`; `global` cùng `BUILTIN_MASKS` (khi `builtinMasks`).
  - Thay `thayLevels` và vòng lặp `replaceRule` bằng một lượt: tìm mọi chỗ khớp của từng quy tắc trên **cùng một** văn bản (sau cắt và chữ che); xếp các chỗ khớp theo cấp (story, provider, source, global), rồi độ dài `pattern` giảm dần, rồi vị trí; nhận lần lượt chỗ nào không chồng lên chỗ đã nhận; ghép kết quả một lần. Giữ cách tạo regex, cách giữ chữ hoa của mẫu có `*`, và việc bỏ qua quy tắc hỏng như hiện nay.
- [ ] **Step 4: Chạy lại** cùng lệnh → PASS, gồm mọi test cũ không sửa. `npm run typecheck` còn lỗi thiếu trường ở `core/library/text-rules.ts`: thêm tạm `global: []`, `reading: DEFAULT_READING` ở đó → hết lỗi.
- [ ] **Step 5: Commit** `feat(text): quy tắc bốn cấp, thay từ trong một lượt`

---

