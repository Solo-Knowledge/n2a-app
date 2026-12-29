### Task 1: Lớp quy tắc thuần

**Files:**
- Create: `src/core/text/rules.ts`, `src/core/text/builtin-rules.ts`
- Modify: `src/core/text/speech.ts`
- Test: `src/core/text/rules.test.ts`, `src/core/text/speech.test.ts`

**Interfaces:**

```ts
// rules.ts
export type RuleKind = "cat" | "che" | "thay";
/** "che": `pattern` is the true phrase ("thở dốc"), `replacement` is "". "cat": `replacement` is "". */
export type TextRule = { kind: RuleKind; pattern: string; replacement: string };
/** Plain data: it crosses IPC. The groups a story switched off are already left out. */
export type RuleSet = {
  builtinCuts: boolean; builtinMasks: boolean;
  source: TextRule[]; story: TextRule[]; provider: TextRule[];
  ignored: string[]; // issue keys
};
export const NO_RULES: RuleSet;
export type IssueKind = "che" | "hong" | "rac";
export type TextIssue = { line: number; kind: IssueKind; phrase: string; key: string; snippet: string; suggestions: string[] };
export function applyRules(cleaned: string, rules: RuleSet): string;       // input = cleanText(raw)
export function findIssues(lines: string[], rules: RuleSet): TextIssue[];  // input = the final reading
/** True when `phrase` fits `masked` ("th* d*c"): same words, same letters per word. */
export function fitsMask(masked: string, phrase: string): boolean;
// builtin-rules.ts
export const BUILTIN_RULES_VERSION: number; // 1
export const BUILTIN_MASKS: string[];       // the 22 phrases of the spec
export const BUILTIN_CUTS: RegExp;
// speech.ts
export function autoSpeech(raw: string, rules?: RuleSet): string[];
```

- [ ] **Step 1: Viết test hỏng cho việc cắt watermark**

```ts
const R: RuleSet = { ...NO_RULES, builtinCuts: true, builtinMasks: true };
test.each([
  "Nguồn truyện: Truyện FULL", "Nguồn: http://truyenfull.vn",
  "Đọc Truyện Kiếm Hiệp Hay Nhất: http://truyenfull.vn", "Đọc Truyện Online Tại http://truyenfull.vn",
  "Bạn đang đọc truyện được lấy tại Truyenyy chấm cơm.", "Bạn đang đọc truyện được copy tại Truyện FULL",
  "Truyện Sắc Hiệp – http://truyenfull.vn", "Truyện Tiên Hiệp – Truyện FULL",
])("cuts %s after a finished sentence and alone, nothing else", (wm) => {
  expect(applyRules(`Đoạn giả số 1. ${wm}`, R)).toBe("Đoạn giả số 1.");
  expect(applyRules(`“Đoạn giả!” ${wm}`, R)).toBe("“Đoạn giả!”");
  expect(applyRules(`Đoạn giả số 1.\n${wm}\nĐoạn giả số 2.`, R)).toBe("Đoạn giả số 1.\n\nĐoạn giả số 2.");
  expect(applyRules(`Đoạn giả. ${wm}`, NO_RULES)).toBe(`Đoạn giả. ${wm}`);
});
test.each([
  "Hắn hỏi. Nguồn: sức mạnh của hắn.", "Đoạn giả. Bạn đang đọc truyện gì thế?",
  "Hắn mở http://truyenfull.vn rồi đọc tiếp.", "Truyện FULL là gì? Hắn không biết.",
])("keeps real text: %s", (t) => expect(applyRules(t, R)).toBe(t));
```

- [ ] **Step 2: Viết test hỏng cho chữ che**

```ts
test.each([
  ["Tiếng th* d*c vang lên.", "Tiếng thở dốc vang lên."],
  ["Th* d*c, hắn g**t ch*t nó.", "Thở dốc, hắn giết chết nó."],
  ["đá hoa c**ng cứng", "đá hoa cương cứng"], // a neighbour that is not masked
  ["ức h**p, đây", "ức hiếp, đây"],
])("%s", (a, b) => expect(applyRules(a, R)).toBe(b));
test.each(["liễu diệp đao*, thế", "***", "************", "2*3"])("not a masked word: %s", (t) => {
  expect(applyRules(t, R)).toBe(t);
  expect(findIssues([t], R)).toEqual([]);
});
test("a story phrase wins over the source; two answers in one level are only suggested", () => {
  const che = (pattern: string) => ({ kind: "che" as const, pattern, replacement: "" });
  const two = { ...NO_RULES, source: [che("chết"), che("chút")] };
  expect(applyRules("một ch*t", two)).toBe("một ch*t");
  expect(findIssues(["một ch*t"], two)).toMatchObject([{ kind: "che", line: 0, phrase: "ch*t", suggestions: ["chết", "chút"] }]);
  expect(applyRules("một ch*t", { ...two, story: [che("chặt")] })).toBe("một chặt");
});
```

Thêm test duyệt cả 22 cụm: với mỗi cặp (cụm che trong `RUNS`, cụm đúng), `applyRules` trả đúng cụm. `RUNS` theo đúng thứ tự bảng của spec: `b**n th**`, `g**t ch*t`, `h**p`, `l*n đ*nh`, `ch* k*n`, `v**t v*`, `k*ch th*ch`, `c*m v**`, `đ**m`, `th* d*c`, `b*n r*`, `l*t tr*n`, `c**ng c*ng`, `đ*ng q**n`, `l**m l**m`, `kh*ng b*`, `c*ng tr**ng`, `l* m*ng`, `k** r*n`, `th* t*c`, `tr*n tr**ng`, `th*n d***`.

- [ ] **Step 3: Viết test hỏng cho "thay", thứ tự cấp và mẫu người dùng**

```ts
const thay = (pattern: string, replacement: string) => ({ kind: "thay" as const, pattern, replacement });
test("whole words, case kept, levels in order, the story replaces the source's rule", () => {
  expect(applyRules("Lí và Líu, lí", { ...NO_RULES, story: [thay("Lí", "Lý")] })).toBe("Lý và Líu, lí");
  expect(applyRules("50% (a.b)", { ...NO_RULES, provider: [thay("%", " phần trăm"), thay("(a.b)", "x")] })).toBe("50 phần trăm x");
  expect(applyRules("abc aXb", { ...NO_RULES, story: [thay("a.b", "z")] })).toBe("abc aXb");
  expect(applyRules("A", { ...NO_RULES, source: [thay("A", "B")], story: [thay("A", "C")] })).toBe("C");
  expect(applyRules("K*n đáo", { ...NO_RULES, story: [thay("k*n", "kín kẽ")] })).toBe("Kín kẽ đáo"); // a masked pattern ignores case
});
test("a cut added by hand: end of line, any case and spacing, never inside a word", () => {
  const cut = { ...NO_RULES, source: [{ kind: "cat" as const, pattern: "Đọc nhanh tại abc.xyz", replacement: "" }] };
  expect(applyRules("Đoạn giả – đọc  nhanh tại ABC.xyz", cut)).toBe("Đoạn giả –");
  expect(applyRules("Đọc nhanh tại abc.xyz nhé", cut)).toBe("Đọc nhanh tại abc.xyz nhé");
  expect(applyRules("Đọc nhanh tại abcxxyz", cut)).toBe("Đọc nhanh tại abcxxyz");
});
```

- [ ] **Step 4: Viết test hỏng cho `findIssues`**

```ts
test("finds what is left, skips what was ignored", () => {
  const lines = ["Đoạn giả nh*c nh*i thôi.", "Hắn n�i.", "※※� ��※", "Hắn đi. Đọc nhanh tại www.abc.xyz"];
  expect(findIssues(lines, R).map((i) => [i.line, i.kind, i.phrase])).toEqual([
    [0, "che", "nh*c nh*i"], [1, "hong", "n�i"], [3, "rac", "Đọc nhanh tại www.abc.xyz"],
  ]);
  expect(findIssues(lines, { ...R, ignored: ["nh*c nh*i"] })).toHaveLength(2);
});
```

- [ ] **Step 5: Chạy test, thấy hỏng**

Run: `npx vitest run src/core/text/rules.test.ts`
Expected: FAIL vì chưa có `./rules`.

- [ ] **Step 6: Viết `builtin-rules.ts` và `rules.ts`**

Các điểm test không tự quyết:
- Từ = `[\p{L}\p{N}*]+`. Bị che khi có `*` giữa hai **chữ cái**, hoặc có chữ cái mà bỏ `*` thì không còn nguyên âm (so trên NFD, nguyên âm gốc `a e i o u y`). Cụm = các từ bị che liền nhau chỉ cách bằng khoảng trắng.
- Khôi phục: một lượt với bảng của truyện, rồi một lượt với bảng của nguồn cộng bảng có sẵn (bỏ trùng). Mỗi lượt dò cửa sổ từ dài nhất tới ngắn nhất, trái sang phải, cửa sổ phải có ít nhất một từ bị che và các từ chỉ cách nhau bằng khoảng trắng. Ghép kết quả từng ký tự: vị trí không che giữ ký tự gốc, vị trí `*` lấy ký tự của cụm đúng.
- `BUILTIN_CUTS` cần cả câu dẫn lẫn tên trang; giữa `Đọc Truyện` và `Tại`/`:` cho tối đa 25 ký tự không gồm `.!?:`; thể loại sau `Truyện` tối đa 3 từ. Gạch nối nhận `-` và `–`.
- Mẫu người dùng luôn được escape trước khi dựng `RegExp`; khoảng trắng trong mẫu khớp `\s+`. Biên từ chỉ đặt ở đầu hoặc cuối nào của mẫu là chữ, số hay `*`. Kết quả thay phải là chuỗi nghĩa đen (dùng hàm thay, để `$&` không có nghĩa đặc biệt).
- Nghi "rac": dòng khớp `https?://`, `www\.`, `Truyện FULL`, `Truyenyy` hoặc `đang đọc truyện`; `phrase` là phần từ sau dấu kết câu cuối cùng đứng trước chỗ khớp tới hết dòng. Nghi "hong": từ (tách theo khoảng trắng) có `�` trong dòng có chữ hoặc số.
- `snippet` là phần quanh cụm, tối đa 40 ký tự mỗi bên, cắt ở ranh giới từ, thêm `…` khi bị cắt. `key` = `phrase` viết thường, NFC.

- [ ] **Step 7: Cho `autoSpeech` nhận quy tắc**

`autoSpeech(raw, rules = NO_RULES)` chạy `applyRules` trên `cleanText(raw)` trước `splitParagraphs`. Test trong `speech.test.ts`:

```ts
test("rules run before the automatic reading; a line that was only a watermark leaves no trace", () => {
  const raw = "Đoạn giả số 1\n\n…. Nguồn: http://truyenfull.vn\n\nTiếng th* d*c";
  expect(autoSpeech(raw, { ...NO_RULES, builtinCuts: true, builtinMasks: true })).toEqual(["Đoạn giả số 1.", "Tiếng thở dốc."]);
});
test("reading lines give the same paragraphs as the plain pipeline", () => {
  const raw = "Tiêu đề\n\nHắn nói:\n“Đi.”\n...\nChương 2: Tên\n————\nHết";
  const plain = normalizeForSpeech(splitParagraphs(cleanText(raw)));
  expect(speechParagraphs(autoSpeech(raw)).map((p) => p.kind)).toEqual(plain.map((p) => p.kind));
});
```

- [ ] **Step 8: Chạy lại, thấy qua, rồi commit**

Run: `npx vitest run src/core/text && npm run typecheck`
Expected: PASS.

```bash
git add src/core/text && git commit -m "feat(text): lớp quy tắc cắt watermark, khôi phục chữ che và tìm chỗ nghi"
```

---

