### Task 1: Lý do thay đổi và từng chỗ sửa tay

**Files:**
- Create: `src/core/text/explain.ts`, `src/core/text/explain.test.ts`
- Modify: `src/core/text/speech.ts`, `src/core/text/speech.test.ts`

**Interfaces — Produces:**

```ts
// explain.ts
export type Reason = "cat" | "che" | "thay" | "cham" | "noi-dong" | "noi-hai-cham" | "ket-cau" | "khac";
export type SpeechTrace = {
  /** Same texts, same order as autoSpeech(raw, rules). No reasons = the line is in the text as it is. */
  lines: { text: string; reasons: Reason[] }[];
  /** Runs of lines that are not read, in front of lines[before] (before === lines.length: at the end). */
  dropped: { before: number; count: number; reasons: Reason[] }[];
};
export function traceSpeech(raw: string, rules?: RuleSet): SpeechTrace;

// speech.ts
/** base[from..to) became mine[at..at + lines.length). */
export type HandEdit = { from: number; to: number; at: number; lines: string[] };
export function handEdits(base: string[], mine: string[]): HandEdit[];
/** `mine` without that one edit. */
export function undoHandEdit(base: string[], mine: string[], edit: HandEdit): string[];
```

`reasons` không trùng nhau và theo đúng thứ tự khai báo của `Reason`.

- [ ] **Step 1: Viết test hỏng** trong `explain.test.ts`. Dùng `rules = { ...NO_RULES, builtinCuts: true, builtinMasks: true }`.

| Tên test | Đầu vào (`raw`) | Kỳ vọng |
|---|---|---|
| dấu chấm cuối | `"Tiêu đề\n\nĐi thôi"` | hai dòng, đều `["ket-cau"]` |
| dòng giữ nguyên | `"Tiêu đề.\n\nĐi thôi."` | `reasons` rỗng, `dropped` rỗng |
| nối dòng | `"T.\n\nHắn đi,\nrồi dừng."` | `lines[1]` = `{ text: "Hắn đi, rồi dừng.", reasons: ["noi-dong"] }` |
| nối sau `:` | `"T.\n\nHắn nói:\n\n“Đi thôi.”"` | `lines[1].reasons` = `["noi-hai-cham"]` |
| bỏ dòng chấm | `"T.\n\n...\n\nXong."` | `dropped` = `[{ before: 1, count: 1, reasons: ["cham"] }]` |
| từ bị che | `"T.\n\nHắn th* d*c."` | `lines[1]` = `{ text: "Hắn thở dốc.", reasons: ["che"] }` |
| cắt cuối dòng | `"T.\n\nXong. Truyện Sắc Hiệp – http://truyenfull.vn"` | `lines[1]` = `{ text: "Xong.", reasons: ["cat"] }` |
| cắt cả dòng đầu, cả dòng cuối | quy tắc `cat` `"abc xyz"`, `"abc xyz\n\nT.\n\nabc xyz"` | `dropped` = `[{before:0,count:1,reasons:["cat"]},{before:1,count:1,reasons:["cat"]}]` |
| thay | quy tắc `thay` `"A+"` → `"A cộng"`, `"T.\n\nLoại A+ đây."` | `lines[1].reasons` = `["thay"]` |
| nhiều lý do | `"T.\n\nHắn th* d*c,\nrồi dừng"` | `lines[1].reasons` = `["che","noi-dong","ket-cau"]` |
| khoảng trắng | `"T.\n\nĐi   thôi."` | `lines[1].reasons` = `["khac"]` |
| dòng rỗng | `""` | `{ lines: [], dropped: [] }` |

Thêm test "luôn khớp autoSpeech": với mọi `raw` ở trên, mọi file `.txt` trong `src/core/text/fixtures/` và các biến thể đổi `\n\n` thành `\n`, `traceSpeech(raw, rules).lines.map((l) => l.text)` bằng `autoSpeech(raw, rules)`.

- [ ] **Step 2: Test cho `speech.ts`**

```ts
const base = ["a.", "b.", "c.", "d."];
expect(handEdits(base, ["a.", "B.", "C.", "d."])).toEqual([
  { from: 1, to: 2, at: 1, lines: ["B."] }, { from: 2, to: 3, at: 2, lines: ["C."] }]);
expect(handEdits(base, ["a.", "c.", "d.", "e."])).toEqual([
  { from: 1, to: 2, at: 1, lines: [] }, { from: 4, to: 4, at: 3, lines: ["e."] }]);
// Undoing any single edit leaves the others; undoing all of them, last first, gives the base back.
expect(undoHandEdit(base, ["a.", "B.", "C.", "d."], { from: 1, to: 2, at: 1, lines: ["B."] })).toEqual(["a.", "b.", "C.", "d."]);
expect(undoHandEdit(base, ["a.", "c.", "d.", "e."], { from: 1, to: 2, at: 1, lines: [] })).toEqual(["a.", "b.", "c.", "d.", "e."]);
```

- [ ] **Step 3: Chạy, thấy hỏng.** `npx vitest run src/core/text/explain.test.ts src/core/text/speech.test.ts` → FAIL vì chưa có hàm.

- [ ] **Step 4: Làm `handEdits` và `undoHandEdit`** trên `editsOf` có sẵn; `at` là vị trí đã cộng dồn chênh lệch số dòng.

- [ ] **Step 5: Làm `traceSpeech`.** Không chép lại các quy tắc nối dòng. Cách làm:
  1. `cleanText(raw)` rồi tách dòng. Với từng dòng, chạy `applyRules` trên riêng dòng đó ba lần, mỗi lần thêm một nhóm (chỉ cắt; cắt và che; đủ), để biết nhóm nào làm dòng đổi. Ghi lại dòng gốc chưa `cleanText` để nhận ra `khac`.
  2. Lấy `splitParagraphs` và `normalizeForSpeech` của văn bản đã áp quy tắc. Mỗi đoạn kết quả là các dòng không rỗng liên tiếp nối bằng một dấu cách: đi từ đầu, ghép tham lam để biết đoạn gồm những dòng nào.
  3. Trong một đoạn nối nhiều dòng: mối nối mà vế trước kết thúc bằng `:` hoặc `：` và hai dòng thuộc hai đoạn khác nhau của `splitParagraphs` là `noi-hai-cham`, còn lại là `noi-dong`.
  4. Dòng gốc khác rỗng không vào đoạn nào là dòng bị bỏ: `cat` nếu quy tắc làm nó rỗng, `cham` nếu không. Các dòng bỏ liền nhau trước cùng một đoạn gộp làm một mục.
  5. Cuối cùng so với `autoSpeech(raw, rules)`. Khác nhau ở bất cứ đâu thì trả `lines` theo `autoSpeech`, dòng nào không có nguyên văn trong `raw` thì `["khac"]`, và `dropped: []`.

- [ ] **Step 6: Chạy lại, PASS.** Thêm `npx vitest run src/core/text src/boundaries` và `npm run typecheck`.
- [ ] **Step 7: Commit** `feat(core): lý do thay đổi của bản đọc và hoàn tác từng chỗ sửa tay`

---

