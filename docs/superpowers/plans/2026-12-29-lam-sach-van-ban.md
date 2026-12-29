# Làm sạch văn bản trước khi gửi TTS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tự cắt watermark, khôi phục chữ bị che bằng `*` theo quy tắc ba cấp (nguồn, truyện, provider), và gom chỗ chưa chắc vào danh sách duyệt mà không chặn việc tạo audio.

**Architecture:** Một lớp quy tắc thuần (`core/text/rules.ts`) chạy trước `autoSpeech`; file văn bản gốc không đổi. Mỗi chương lưu `rules_hash` (NULL khi quy tắc không đổi chữ nào) để chỉ chương thật sự đổi chữ mới "lệch". Process chính quét nền các chương có `scan_key` cũ; worker tự quét chương nó sắp đọc.

**Tech Stack:** TypeScript, `node:sqlite`, React, vitest, playwright-core (e2e). Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-lam-sach-van-ban-design.md`

## Global Constraints

- Làm trên nhánh `lam-sach-van-ban`. Không sửa gì trong `.github/workflows/`.
- Chỉ làm đợt 1 của spec: không cắt lặng trong audio, không gọi AI, không bắt lỗi chính tả, không nhận biểu thức chính quy từ người dùng.
- Không bao giờ ghi vào file văn bản gốc vì quy tắc. Không tự tạo job audio.
- `core/text/*` thuần, không import `node:*`. `core/library/*` là nơi duy nhất đọc, ghi quy tắc.
- `contentHash(ch)` phải trả đúng giá trị như hiện nay khi `rules_hash` là NULL.
- `normalizeForSpeech` và `chunkParagraphs` không đổi, nên `CHUNKER_VERSION` giữ nguyên 2.
- Test và fixture dùng câu văn giả ("Đoạn giả số N…"), không chép văn bản truyện thật. Câu watermark và cụm từ trong spec thì dùng nguyên văn.
- Chữ cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.
- Không ghi mẫu quy tắc hay nội dung chương vào log.

## Review Focus

1. Câu truyện thật trông giống watermark (`Nguồn: sức mạnh của hắn.`, địa chỉ web giữa câu): không được mất chữ (Task 1).
2. Truyện thêm từ trước, đã có audio, không dính quy tắc nào: nâng cấp xong vẫn `co-audio`, không bị báo lệch (Task 2).
3. Quy tắc bị đổi đúng lúc worker đang đọc chương: audio xong phải hiện "lệch", không được coi là khớp (Task 2).
4. Đoạn đã sửa tay mà quy tắc cũng muốn sửa: chỗ sửa tay còn nguyên, kể cả sau khi thêm rồi xoá quy tắc (Task 2).
5. Mẫu người dùng nhập có ký tự đặc biệt (`(`, `.`, `*`, `\`), toàn khoảng trắng, hoặc thay bằng chuỗi rỗng: khớp đúng nghĩa đen hoặc bị từ chối bằng câu tiếng Việt, không làm hỏng việc quét (Task 1, Task 3).

---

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

### Task 2: Lưu quy tắc, quét chương và audio khớp đúng bản đã đọc

**Files:**
- Create: `src/core/library/text-rules.ts`
- Modify: `src/core/library/store.ts`, `library.ts`, `worker.ts`, `test-helpers.ts`, `index.ts`
- Test: `src/core/library/text-rules.test.ts`, `src/core/library/open.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces (`text-rules.ts`, chỉ import `type Library`, như `assets.ts`):

```ts
export type RuleScope = "nguon" | "truyen" | "provider";
export const FILE_SOURCE = "file"; // scope_key of stories with no source
export function effectiveRules(lib: Library, story: Row): RuleSet;     // uses the story's effective provider
export function isScanned(lib: Library, ch: Row, story: Row): boolean;
/** Scans one chapter if its scan_key is stale. True = its rules_hash or its issues changed. */
export function scanChapter(lib: Library, id: number): Promise<boolean>;
/** Scans every stale chapter that has text; returns how many changed. Stops at `signal`. */
export function scanStale(lib: Library, o?: { signal?: AbortSignal }): Promise<number>;
```

- `Library.speechReader(id)` giữ chữ ký. `Library.chapterReading(id)` trả thêm `rules: RuleSet`.

- [ ] **Step 1: Thêm migration 13 → 14**

```sql
CREATE TABLE text_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  pattern TEXT NOT NULL,
  replacement TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (scope, scope_key, kind, pattern)
);
CREATE TABLE text_issues (
  chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  line INTEGER NOT NULL,
  kind TEXT NOT NULL,
  phrase TEXT NOT NULL,
  key TEXT NOT NULL,
  snippet TEXT NOT NULL,
  suggestions TEXT NOT NULL
);
CREATE INDEX text_issues_chapter ON text_issues(chapter_id);
ALTER TABLE stories ADD COLUMN rules_off TEXT NOT NULL DEFAULT '';
ALTER TABLE chapters ADD COLUMN rules_hash TEXT;
ALTER TABLE chapters ADD COLUMN scan_key TEXT;
```

`rules_off` chứa `cat`, `che` cách nhau bằng dấu phẩy. `suggestions` là mảng JSON. Sửa hai chỗ `13` trong `open.test.ts` thành `14`, thêm `makeV13Library` vào `test-helpers.ts` theo mẫu `makeV11Library`.

- [ ] **Step 2: Viết test hỏng** trong `text-rules.test.ts`, theo cách dựng của `reading.test.ts`. Chèn quy tắc bằng SQL trực tiếp (API thêm quy tắc ở Task 3). `WM` = `Đoạn giả số 1. Nguồn: http://truyenfull.vn`

```ts
test("upgrade: a clean chapter keeps its audio, one with a watermark becomes outdated", async () => {
  // makeV13Library: two chapters with files, audio_file + .mp3 on disk, audio_text_hash = text_hash
  expect(await scanStale(lib)).toBe(1);
  expect(await state(clean)).toMatchObject({ state: "co-audio" });
  expect(await state(dirty)).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
  expect(await scanStale(lib)).toBe(0);
});
test("what is read has no watermark, the text file keeps it, the audio is in step", ...);
  // sent().join(" ") không chứa "truyenfull"; file gốc còn nguyên; state "co-audio"; file .srt không chứa "truyenfull"
test("a rule that matches one chapter outdates only that one; removing it makes the old audio fit again", ...);
test("webnovel.vn stories get no built-in cuts; stories from a file do", ...);
test("rules_off = 'cat' turns off the built-in and the source's own cuts, not the masks", ...);
test("a provider rule applies only while the story uses that provider", ...);
test("a rule added while the chapter is being read leaves the new audio outdated", ...);
  // provider giả: trong synthesize đầu tiên, INSERT một quy tắc khớp chương; sau khi job xong và scanStale chạy: "lech"
test("a hand edit in the same paragraph survives adding and removing a rule", ...);
  // sửa tay từ khác trong đoạn có "nh*c nh*i"; thêm rồi xoá quy tắc; mine không đổi ở cả ba lần đọc
test("issues come from the final reading: fixing it by hand empties the list", ...);
test("a chapter whose file no longer matches text_hash is left alone, and still renders", ...);
test("deleting a story deletes its rules and issues", ...);
test("scanStale stops at the signal and the next call goes on", ...);
```

Mỗi `...` là thân test đúng theo tên và dòng chú thích bên dưới nó, dùng `state`, `sent` và `save` như `reading.test.ts`.

- [ ] **Step 3: Chạy test, thấy hỏng**

Run: `npx vitest run src/core/library/text-rules.test.ts`
Expected: FAIL.

- [ ] **Step 4: Viết `text-rules.ts`**

- `effectiveRules`: nguồn = `story.source ?? FILE_SOURCE`; `builtinMasks` đúng với mọi nguồn; `builtinCuts` đúng với `truyenhh-com` và `file`; `rules_off` bỏ cả phần có sẵn lẫn quy tắc `nguon` cùng loại. `ignored` là `pattern` của các hàng `truyen`/`bo-qua`. Sắp quy tắc theo độ dài `pattern` giảm dần rồi theo `id`.
- `scan_key` = `sha256(JSON(rules) \0 BUILTIN_RULES_VERSION \0 text_hash \0 speech_hash)`.
- Quét: đọc file; nếu `sha256(normalizeStoredText(file)) !== text_hash` thì bỏ qua, trả `false` và không ghi `scan_key` (file đang được ghi dở hoặc bị sửa ngoài app). `rules_hash` = sha256 của `applyRules(cleanText(raw))` khi khác `cleanText(raw)`, ngược lại NULL. Chỗ nghi tìm trên bản đọc cuối (đã gộp sửa tay).
- Ghi trong một `tx`, chỉ khi `text_hash`, `speech_hash` và `effectiveRules` vẫn như lúc bắt đầu.
- `scanStale` tính `effectiveRules` một lần cho mỗi truyện, nhường vòng lặp sự kiện giữa các chương, một chương lỗi không dừng cả lượt.

- [ ] **Step 5: Nối vào `library.ts` và `worker.ts`**

- `contentHash`: khi `rules_hash` khác NULL là `sha256(text_hash \0 (speech_hash ?? "") \0 rules_hash)`; khi NULL giữ nguyên hai nhánh hiện có.
- `speechReader`: trả `undefined` chỉ khi không sửa tay, `rules_hash` NULL và chương đã quét; ngược lại dùng `autoSpeech(raw, rules)` với `rules` đọc ngay lúc gọi.
- `chapterReading` gọi `scanChapter` trước khi đọc hàng, để `token` không cũ ngay sau đó. `saveReading` tính `base` bằng `autoSpeech(raw, rules)` và gọi `scanChapter` sau khi lưu; `updateChapter` cũng gọi sau khi lưu. `deleteStory` xoá `text_rules` cấp `truyen`.
- `runChapter`: `scanChapter` trước `tx`; trong `tx` nếu `isScanned` sai thì quét lại, tối đa 3 lần rồi đi tiếp. Lỗi khi quét không làm hỏng chương: `convert` sẽ tự báo lỗi đọc file như hiện nay.

- [ ] **Step 6: Chạy toàn bộ test, thấy qua, rồi commit**

Run: `npm run typecheck && npx vitest run src/core src/boundaries`
Expected: PASS, gồm cả `reading.test.ts` không phải sửa.

```bash
git add src/core && git commit -m "feat(library): quy tắc làm sạch ba cấp, schema 14, chỉ chương đổi chữ mới lệch"
```

---

### Task 3: Thao tác duyệt, API và quét nền

**Files:**
- Modify: `src/core/library/text-rules.ts`, `src/core/library/library.ts` (`storyInfo`), `src/main/api.ts`, `src/main/controller.ts`
- Test: `src/core/library/text-rules.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces, trong `text-rules.ts`, mỗi hàm có lệnh IPC cùng tên trong `api.ts` (bỏ tham số `lib`):

```ts
export type RuleRow = { id: number; kind: RuleKind; pattern: string; replacement: string };
export type IssueGroup = {
  kind: IssueKind; key: string; phrase: string; suggestions: string[];
  count: number; places: { chapterId: number; position: number; line: number; snippet: string }[]; // the first 20
};
export function cleanView(lib, slug: string): {
  groups: IssueGroup[];                 // most places first
  staleAudio: number[];                 // chapter ids: has audio, reason "noi-dung", not in an unfinished job
  source: { key: string; name: string; stories: number; builtinCuts: number; builtinMasks: string[]; rules: RuleRow[] };
  story: { rules: RuleRow[]; ignored: { id: number; key: string }[]; off: { cat: boolean; che: boolean } };
  provider: { key: string; name: string; stories: number; rules: RuleRow[] };
};
export function addTextRule(lib, slug: string, p: { scope: RuleScope; kind: RuleKind | "bo-qua"; pattern: string; replacement: string }): { id: number };
export function removeTextRule(lib, id: number): void;
export function setRulesOff(lib, slug: string, off: { cat: boolean; che: boolean }): void;
export function fixIssueHere(lib, p: { chapterId: number; line: number; phrase: string; replacement: string }): Promise<void>;
```

- `storyInfo` có thêm `textIssues: number` = số nhóm (`kind`, `key`) khác nhau của truyện.

- [ ] **Step 1: Viết test hỏng cho các hàm trên**

Mỗi dòng một test:
- `cleanView` gộp `Nh*c nh*i` và `nh*c nh*i` ở hai chương thành một nhóm, `count` 2, đúng `position`.
- Chương lệch chỉ vì đổi tốc độ không có trong `staleAudio`; chương đang trong job cũng không.
- `addTextRule` cấp `nguon` cho truyện truyenhh.com ghi `scope_key` `truyenhh-com`, và làm lệch chương khớp của truyện **khác** cùng nguồn sau `scanStale`.
- Từ chối bằng `InputError`: `pattern` trống sau khi trim; trùng quy tắc (`Quy tắc này đã có.`); cấp `provider` với loại khác `thay`; `bo-qua` ngoài cấp `truyen`; `che` có chứa `*` hoặc không có chữ cái; `pattern` hay `replacement` có xuống dòng hoặc dài hơn 200 ký tự.
- `replacement` rỗng ở loại `thay` được chấp nhận (xoá cụm từ) và chương còn chữ để đọc.
- `fixIssueHere` đổi đúng dòng đó, chỗ giống ở dòng khác còn nguyên, chương thành sửa tay; dòng không còn chứa `phrase` thì báo `Chỗ này đã thay đổi, hãy xem lại danh sách.` và không ghi gì.
- `bo-qua` làm nhóm biến mất, xoá quy tắc đó thì nhóm hiện lại sau khi quét.

- [ ] **Step 2: Viết test hỏng cho `Controller`**

- Mở thư viện có chương chưa quét: chương được quét mà không cần thao tác gì, và chỉ phát **một** sự kiện `changed` cho cả lượt.
- Gọi `addTextRule` qua `invoke`: chương khớp được quét lại.
- `shutdown` trong lúc quét chờ lượt quét dừng rồi mới đóng DB.
- `cleanView` nằm trong `READS`: gọi nó không phát `changed`.
- Log của `addTextRule` không chứa `pattern`.

- [ ] **Step 3: Chạy, thấy hỏng**

Run: `npx vitest run src/core/library/text-rules.test.ts src/main/controller.test.ts`
Expected: FAIL.

- [ ] **Step 4: Viết các hàm và lệnh IPC**

`pattern` và `replacement` chuẩn hoá NFC; `pattern` được trim. `fixIssueHere` đi qua `chapterReading` và `saveReading`, không tự ghi bảng `chapter_speech`. Kiểm tham số trong `api.ts` bằng `str`, `int` sẵn có.

- [ ] **Step 5: Thêm `scheduleTextScan` / `stopTextScan` vào `Controller`**

Theo đúng mẫu `scheduleAssetPrep` / `stopAssetPrep`: chạy nối tiếp, có cờ `again`, gọi `scanStale`, phát `changed` một lần khi kết quả lớn hơn 0. Gọi khi mở hoặc đổi thư viện, và mỗi khi phát `changed` hoặc `downloads`. Lượt quét không tìm thấy gì thì không phát sự kiện, nên không lặp vô hạn. Gọi `stopTextScan` ở mọi chỗ đang gọi `stopAssetPrep`.

- [ ] **Step 6: Chạy lại, thấy qua, rồi commit**

Run: `npm run typecheck && npx vitest run src/core/library src/main`
Expected: PASS.

```bash
git add src && git commit -m "feat(app): API danh sách duyệt, quản lý quy tắc và quét nền"
```

---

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

### Task 5: E2e, đo thời gian quét và tài liệu

**Files:**
- Create: `scripts/e2e/lib/truyenhh-server.mjs`, `scripts/e2e/flows/clean.mjs`
- Modify: `scripts/e2e/flows/discover-truyenhh.mjs`, `scripts/e2e/flows/run-all.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`

- [ ] **Step 1: Tách server giả** của `discover-truyenhh.mjs` thành `startTruyenhhServer({ chapterHtml })`, `chapterHtml(n, html)` cho phép sửa trang chương. Chạy lại flow cũ, vẫn qua.

- [ ] **Step 2: Viết `clean.mjs`** và thêm `"clean"` vào `run-all.mjs`

Server chèn vào thân chương 1: `Đoạn giả A. Nguồn: http://truyenfull.vn`, `Tiếng th* d*c vang lên.`, `Đoạn giả nh*c nh*i thôi.` Các bước và điều phải kiểm:
1. Lưu truyện, chờ đủ 10 chương. Nút `Làm sạch` hiện số `1`.
2. Tạo audio chương 1: xong dù còn chỗ chưa duyệt. File `.srt` có `thở dốc`, không có `truyenfull`, còn `nh*c nh*i`. File văn bản gốc còn `truyenfull`.
3. Mở `Làm sạch`, sửa thành `nhức nhối` với phạm vi `Cả truyện`. Danh sách trống, hiện `1 chương có audio cũ khác bản đọc mới`.
4. Bấm `Tạo lại audio`, chờ xong: `.srt` có `nhức nhối`, chương là `co-audio`.
5. Tab Quy tắc có `nhức nhối`. Xoá nó: chương thành `lech`, nút lại hiện `1`.
6. Mở màn hình so sánh của chương 1: bên trái có `truyenfull`, bên phải không. Không có lỗi trong console.

Run: `npm run build:app && npm run build:e2e-tools && xvfb-run -a node scripts/e2e/flows/clean.mjs`
Expected: `clean OK`.

- [ ] **Step 3: Đo quét truyện lớn**

Script tạm, không commit: thư viện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả, đo `scanStale` lần đầu và lần hai (không còn gì để quét), cùng khoảng chặn vòng lặp sự kiện dài nhất. Ghi số đo và cấu hình máy vào mục đợt 1 trong `docs/ROADMAP.md`. Khoảng chặn vượt 100 ms thì sửa `scanStale` để nhường thường xuyên hơn.

- [ ] **Step 4: Cập nhật tài liệu**

- `AGENTS.md`: một mục "Text rules" gồm schema 14, thứ tự áp dụng, ý nghĩa `rules_hash` và `scan_key`, phải tăng `BUILTIN_RULES_VERSION` khi đổi bảng có sẵn, và nguyên tắc file văn bản gốc không bao giờ bị sửa. Cập nhật câu "Schema 13" ở mục bản đọc nếu cần.
- `README.md`: cách dùng nút Làm sạch và việc audio cũ có thể thành "lệch" sau khi nâng cấp.
- `docs/ROADMAP.md`: đợt 1 đã xong; đợt 2 (cắt lặng theo provider) và đợt 3 (AI đề xuất) còn mở; thêm spec vào danh sách.
- `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`: luồng làm sạch và các module mới.

- [ ] **Step 5: Kiểm toàn bộ rồi commit**

Run: `npm run check && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows`
Expected: tất cả PASS.

```bash
git add -A && git commit -m "test(e2e): luồng làm sạch văn bản, cập nhật tài liệu"
```
