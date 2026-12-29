### Task 2: Công tắc cách đọc

**Files:**
- Modify: `src/core/text/paragraphs.ts`, `src/core/text/normalize.ts`, `src/core/text/speech.ts`
- Test: `src/core/text/speech.test.ts`

**Interfaces:**
- Consumes: `RuleSet.reading`, `DEFAULT_READING` (Task 1).
- Produces:

```ts
export function splitParagraphs(cleaned: string, joinLines = true): Paragraph[];
export function normalizeForSpeech(paragraphs: Paragraph[], o?: { dots: boolean; colon: boolean }): Paragraph[]; // default: both true
// autoSpeech(raw, rules) keeps its signature and reads rules.reading
```

`paragraphs.ts` và `normalize.ts` không import `rules.ts`.

- [ ] **Step 1: Viết test**

```ts
const RAW = "Tiêu đề\n\nHắn nói:\n“Đi.”\n...\nHậu viện\nrất rộng.";
const read = (o: Partial<ReadingOpts>) => autoSpeech(RAW, { ...NO_RULES, reading: { ...DEFAULT_READING, ...o } });
test("each reading switch turns off its own step only", () => {
  expect(read({})).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "Hậu viện rất rộng."]);
  expect(read({ dots: false })).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "...", "Hậu viện rất rộng."]);
  expect(read({ colon: false })).toEqual(["Tiêu đề.", "Hắn nói:.", "“Đi.”", "Hậu viện rất rộng."]);
  expect(read({ lines: false })).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "Hậu viện.", "rất rộng."]);
});
test("a kept line of dots is read as a change of scene", () => {
  expect(speechParagraphs(read({ dots: false })).map((p) => p.kind)).toEqual(["heading", "text", "break", "text"]);
});
```

- [ ] **Step 2: Chạy** `npx vitest run src/core/text` → FAIL ở test mới.
- [ ] **Step 3: Cài đặt** theo chữ ký trên.
- [ ] **Step 4: Chạy lại** → PASS, gồm test vân tay của chunker không đổi (chứng tỏ không phải tăng `CHUNKER_VERSION`).
- [ ] **Step 5: Commit** `feat(text): công tắc cho ba bước chuẩn hoá cách đọc`

---

