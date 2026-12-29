# Cấu hình chung cho normalize Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đặt quy tắc làm sạch và cách đọc một lần cho cả thư viện, mọi truyện kế thừa, truyện nào khác biệt thì ghi đè hoặc tắt.

**Architecture:** `RuleSet` (thuần, đi qua IPC) thêm cấp `global` và ba công tắc cách đọc, nên worker, quét nền và màn hình so sánh dùng chung một kết quả. `core/library/text-rules.ts` là nơi duy nhất tính cấu hình hiệu lực từ `library.db` (schema 15). Quy tắc dùng chung sửa ở Cài đặt, quy tắc riêng sửa ở hộp "Làm sạch".

**Tech Stack:** TypeScript, node:sqlite, React, vitest, playwright-core (e2e). Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-cau-hinh-chung-normalize-design.md`

## Global Constraints

- Làm trên nhánh `cau-hinh-chung-normalize`. Không sửa gì trong `.github/workflows/`.
- Thứ tự: Chung → Nguồn → Giọng đọc → Truyện, bên phải thắng. Mã cấp trong DB: `chung`, `nguon`, `provider`, `truyen`; `chung` có `scope_key` rỗng.
- Năm công tắc, mặc định đều bật: `cat`, `che`, `dots`, `colon`, `lines`. Chỉ có ở Chung và Truyện.
- Thư viện không có quy tắc tự thêm: nâng cấp xong không chương nào đổi trạng thái audio. Không tăng `CHUNKER_VERSION` và `BUILTIN_RULES_VERSION`.
- `contentHash` giữ nguyên công thức. `rules_hash` theo mục "Audio nào thành lệch" của spec.
- File trong `text/` không bao giờ bị quy tắc hay công tắc sửa. Sửa tay không bị đụng tới.
- `core/text/*` không import `node:*`. Người gọi khác của `splitParagraphs` (`naming.ts`, `library.ts`, `ai/prompts.ts`) giữ hành vi hiện tại.
- Không sửa migration cũ, chỉ thêm bước mới.
- API chỉ đọc phải có trong `READS` (`main/controller.ts`), nếu không giao diện tải lại vô hạn.
- Chữ cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.
- Không emoji trong `*.tsx` (`style-guard.test.ts`); icon từ `lucide-react`. Nút chỉ có icon phải có `aria-label`.
- Nhánh `bo-cuc-rong` đang làm song song và cũng sửa `App.tsx`, `StoryScreen.tsx`, `styles.css`, `view.ts`, `speech.ts`. Giữ thay đổi ở các file đó gọn, không sắp xếp lại code. Không gộp nhánh đó vào đây; chỉ gộp `origin/main` (Task 7).

## Review Focus

1. Truyện ghi đè `%` → `phân` còn Chung có `phân` → `x`: kết quả vẫn là `phân` (Task 1).
2. Chương sửa tay, tắt một công tắc chỉ đụng đoạn đã sửa tay: audio không lệch (Task 3).
3. Truyện tắt cụm đang có ở cả Nguồn và Chung: quy tắc Chung không hiện ra thay chỗ (Task 3).
4. Provider custom đã xoá nhưng còn quy tắc: vẫn hiện trong Cài đặt và xoá được (Task 4).
5. Đổi cấu hình chung khi thư viện có chương chưa tải hoặc mất file: các chương khác vẫn được quét, app không báo lỗi (Task 3).

---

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

### Task 3: Schema 15 và cấu hình hiệu lực

**Files:**
- Modify: `src/core/library/store.ts`, `src/core/library/text-rules.ts`, `src/core/library/index.ts`, `src/core/library/test-helpers.ts`, `scripts/smoke.mjs`
- Modify (giữ app chạy được): `src/main/api.ts`, `src/renderer/src/CleanDialog.tsx`
- Test: `src/core/library/text-rules.test.ts`, `src/core/library/open.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces (trong `text-rules.ts`, xuất qua `index.ts`):

```ts
export type RuleScope = "chung" | "nguon" | "provider" | "truyen";
export type SwitchId = "cat" | "che" | "dots" | "colon" | "lines";
export const SWITCH_IDS: readonly SwitchId[];
export type Switches = Record<SwitchId, boolean>;
export function globalSwitches(lib: Library): Switches;
/** Only the switches the story sets itself. */
export function storySwitches(story: Row): Partial<Switches>;
export function setGlobalSwitch(lib: Library, id: SwitchId, on: boolean): void;
export function setStorySwitch(lib: Library, slug: string, id: SwitchId, on: boolean | null): void; // null = follow
/** Turns an inherited phrase off (or on again) for one story. */
export function setRuleOff(lib: Library, slug: string, p: { kind: RuleKind; pattern: string; off: boolean }): void;
export type InheritedRule = RuleRow & { scope: "chung" | "nguon" | "provider" };
/** The shared rules that really act on the story: not off, not replaced by a more specific level, switch on. */
export function inheritedRules(lib: Library, story: Row): InheritedRule[];
// effectiveRules(lib, story): RuleSet keeps its signature
```

`setRulesOff` bị xoá.

**Migration 14 → 15:**

```sql
ALTER TABLE settings ADD COLUMN text_switches TEXT NOT NULL DEFAULT '{}';  -- JSON, a missing key = on
ALTER TABLE stories ADD COLUMN text_switches TEXT NOT NULL DEFAULT '{}';   -- JSON, a missing key = follow the library
UPDATE stories SET text_switches = CASE
  WHEN instr(rules_off, 'cat') > 0 AND instr(rules_off, 'che') > 0 THEN '{"cat":false,"che":false}'
  WHEN instr(rules_off, 'cat') > 0 THEN '{"cat":false}'
  WHEN instr(rules_off, 'che') > 0 THEN '{"che":false}'
  ELSE '{}' END;
ALTER TABLE stories DROP COLUMN rules_off;
CREATE TABLE text_rules_off (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  pattern TEXT NOT NULL,
  PRIMARY KEY (story_id, kind, pattern)
);
```

**Cách tính `effectiveRules`:** công tắc = của truyện, thiếu thì của thư viện. `cat`/`che` tắt thì bỏ phần có sẵn và mọi quy tắc loại đó của `global`, `source`; quy tắc `truyen` vẫn giữ. Quy tắc kế thừa có (loại, cụm) trong `text_rules_off` bị bỏ khỏi cả ba cấp dùng chung. `builtinCuts` vẫn cần `CUT_SOURCES`. JSON hỏng hoặc sai kiểu đọc như `{}`.

**Cách tính `rules_hash` trong `scanWith`:**

```ts
const merged = (auto: string[]) => (hand ? mergeSpeech(base, mine, auto).lines : auto); // base/mine = the stored hand edit
const lines = merged(autoSpeech(raw, rules));
// Not computed twice when every reading switch is at its default.
const usual = isDefault(rules.reading) || sameLines(lines, merged(autoSpeech(raw, { ...rules, reading: DEFAULT_READING })));
const rulesHash = usual ? (applied !== cleaned.normalize("NFC") ? sha256(applied) : null) : sha256(`${applied}\0${lines.join("\n")}`);
```

- [ ] **Step 1: Viết test migration.** Thêm `makeV14Library` vào `test-helpers.ts` (như `makeV13Library`, bước 6). Test: thư viện v14 có bốn truyện với `rules_off` là `''`, `'cat'`, `'che'`, `'cat,che'` → `storySwitches` lần lượt `{}`, `{cat:false}`, `{che:false}`, `{cat:false,che:false}`; `text_rules` ba cấp cũ còn nguyên. Đổi số 14 thành 15 trong `open.test.ts` và `smoke.mjs`.
- [ ] **Step 2: Viết test nâng cấp giữ audio.** Nối tiếp mẫu của test "upgrade: a clean chapter keeps its audio…" với thư viện v14: một chương sạch có dòng `...` và dòng kết thúc bằng `:`, một chương có watermark mà audio đã khớp `contentHash` cũ (ghi `rules_hash` = `sha(applied)`), một chương sửa tay. Sau `scanStale`: cả ba là `co-audio`, `rules_hash` không đổi, lần `scanStale` thứ hai trả 0.
- [ ] **Step 3: Viết test cấu hình hiệu lực** trong `text-rules.test.ts`:
  - quy tắc `chung` có tác dụng với truyện từ file, truyện `webnovel-vn`, và truyện tạo **sau** khi thêm quy tắc;
  - `setGlobalSwitch(lib, "cat", false)`: `builtinCuts` là false và quy tắc cắt `chung`, `nguon` biến mất, quy tắc cắt `truyen` còn; `setStorySwitch(lib, slug, "cat", true)` đưa chúng trở lại cho riêng truyện đó; `null` thì lại theo chung;
  - `%` có ở `chung` và `nguon`, `setRuleOff(..., off: true)`: `effectiveRules` không còn quy tắc `%` nào ở ba cấp dùng chung, truyện khác không đổi; tắt vẫn còn sau khi xoá và thêm lại quy tắc; `off: false` thì có lại;
  - `inheritedRules`: cùng cụm ở `chung` và `nguon` chỉ trả bản `nguon`; truyện có quy tắc "thay" cùng cụm thì không trả; xoá truyện thì `text_rules_off` trống.
- [ ] **Step 4: Viết test audio lệch:**
  - chương A có dòng `...`, chương B không, cả hai đã có audio. Tắt `dots` ở Chung rồi `scanStale`: A `lech` vì `noi-dung`, B `co-audio`. Bật lại: A `co-audio`;
  - truyện đặt riêng `dots: true` không đổi khi Chung tắt `dots`;
  - chương sửa tay đúng đoạn `Hắn nói:` + `“Đi.”` (bản sửa tay thắng khi gộp nên bản đọc cuối giống nhau ở hai chế độ), đã có audio: tắt `colon` không làm lệch;
  - bản worker gửi đi trùng `chapterReading`: với cả 8 tổ hợp `dots`/`colon`/`lines`, mỗi tổ hợp một chương mới (cache giọng của chương cũ sẽ làm lượt gửi bị bỏ qua), chữ gửi cho `FakeProvider` (hàm `sent`) nối lại, bỏ khoảng trắng, bằng các dòng có chữ của bản đọc sau `chapterReading`;
  - một chương mất file `text/`: `scanStale` không ném lỗi và chương khác vẫn được quét.
- [ ] **Step 5: Chạy** `npx vitest run src/core/library` → FAIL ở test mới.
- [ ] **Step 6: Cài đặt.** `scanKey` đã gồm công tắc vì băm cả `RuleSet`. Test cũ dùng cột `rules_off` chuyển sang `setStorySwitch`. Trong `api.ts`, bỏ `setRulesOff`, thêm `setStorySwitch(slug, id, on)` có kiểm kiểu (`oneOf(id, SWITCH_IDS)`, `on` là boolean hoặc null); hai ô tick của `CleanDialog` gọi hàm này (Task 6 thay chúng).
- [ ] **Step 7: Chạy** `npm run check` → PASS.
- [ ] **Step 8: Commit** `feat(library): cấu hình normalize chung, truyện kế thừa hoặc ghi đè (schema 15)`

---

### Task 4: API cho Cài đặt và cho truyện

**Files:**
- Modify: `src/core/library/text-rules.ts`, `src/core/library/index.ts`, `src/main/api.ts`, `src/main/controller.ts` (`READS`)
- Test: `src/core/library/text-rules.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces:

```ts
export type SharedScope = "chung" | "nguon" | "provider";
export type TextConfigView = {
  switches: Switches;
  builtinMasks: string[];
  groups: { scope: SharedScope; key: string; name: string; stories: number; rules: RuleRow[] }[];
};
/** `known` = the sources and the voice providers that exist now; a level that only has rules left is added after them. */
export function textConfigView(lib: Library, known: { sources: { key: string; name: string }[]; providers: { key: string; name: string }[] }): TextConfigView;
export function addSharedRule(lib: Library, p: { scope: SharedScope; key: string; kind: RuleKind; pattern: string; replacement: string }): { id: number };
/** Stories the change would touch. A rule is judged as if it existed already. */
export function textImpact(lib: Library, p: { switch: SwitchId } | { scope: SharedScope; key: string; kind: RuleKind; pattern: string }): number;
// addTextRule(lib, slug, p): p.scope also accepts "chung"
// cleanView(lib, slug).story: { id, rules, ignored, switches: Partial<Switches>, inherited: (InheritedRule & { levelName: string })[], off: { kind: RuleKind; pattern: string }[] }
// cleanView(...) also returns: globalSwitches: Switches, source: { key, name }, provider: { key, name }, builtinMasks: string[]
```

  - IPC mới: `textConfig()`, `textImpact(p)` (cả hai trong `READS`), `setGlobalSwitch(id, on)`, `addSharedRule(p)`, `setRuleOff(slug, p)`.

Quy định:
- Thứ tự `groups`: Chung (`name: "Chung"`), các nguồn, `FILE_SOURCE` (`"Tệp văn bản"`), các giọng đọc (Edge trước). `known` do `api.ts` lấy từ `c.sources()` và `readCustomProviders(c.env, "tts")` cộng Edge. Cấp mồ côi dùng `key` làm tên.
- `addSharedRule` và `addTextRule` dùng chung một bộ kiểm tra. `provider` chỉ nhận `thay`; `chung` nhận `cat`, `che`, `thay`; `bo-qua` chỉ cho `truyen`. `chung` luôn lưu `scope_key` rỗng.
- `textImpact` của công tắc: số truyện không đặt riêng công tắc đó. Của quy tắc: số truyện mà quy tắc này có mặt trong `inheritedRules`, tính như thể nó đã tồn tại.

- [ ] **Step 1: Viết test** trong `text-rules.test.ts`:
  - `textConfigView` có đủ nhóm theo thứ tự trên; quy tắc của provider `c-gone` không có trong `known` vẫn có nhóm và `removeTextRule` xoá được;
  - `addSharedRule` từ chối `provider` + `cat`, `chung` + cụm trùng (`Quy tắc này đã có.`), cụm trống;
  - `textImpact`: ba truyện, một truyện có quy tắc riêng `%`, một truyện đã tắt `%` → quy tắc `chung` `%` cho 1; công tắc `dots` với một truyện đặt riêng cho 2; quy tắc `provider` chỉ đếm truyện đang dùng provider đó, kể cả theo mặc định; quy tắc `cat` khi `cat` tắt toàn bộ cho 0;
  - `cleanView` trả `inherited` kèm `levelName`, và `off` gồm cả cụm mà quy tắc gốc đã bị xoá.
- [ ] **Step 2: Viết test** trong `controller.test.ts`: `textConfig` và `textImpact` không phát `changed`; `setGlobalSwitch` phát `changed` và quét nền làm chương có dòng `...` thành lệch (theo mẫu test quét nền gần dòng 1954); tham số sai kiểu báo lỗi tiếng Việt.
- [ ] **Step 3: Chạy** `npx vitest run src/core/library src/main` → FAIL ở test mới.
- [ ] **Step 4: Cài đặt.** `CleanDialog` sửa vừa đủ để chạy với dạng mới của `cleanView`; giao diện đầy đủ ở Task 6.
- [ ] **Step 5: Chạy** `npm run check` → PASS.
- [ ] **Step 6: Commit** `feat(app): API cấu hình normalize chung`

---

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

### Task 7: E2e, đo thời gian và tài liệu

**Files:**
- Create: `scripts/e2e/flows/text-config.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs`, `scripts/e2e/flows/clean.mjs` (nếu bước cũ đổi nhãn), `README.md`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`

- [ ] **Step 1: Viết luồng e2e `text-config`** (mẫu: `clean.mjs`, `speech.mjs`), hai truyện từ file, mỗi truyện một chương có `Đạt 50% rồi.` và một dòng `...`:
  1. Cài đặt > Chuẩn hoá văn bản, cấp Chung, thêm "Thay từ" `%` → ` phần trăm`; hộp xác nhận ghi "Áp dụng cho 2 truyện".
  2. Truyện B > Làm sạch > Quy tắc: thấy quy tắc ở "Kế thừa" với cấp "Chung", bấm "Ghi đè", đổi thành ` phân`.
  3. Tạo audio cả hai: `.srt` của A có `50 phần trăm`, của B có `50 phân`.
  4. Tắt công tắc `dots` ở Cài đặt: cả hai chương thành "lệch". Bật lại: cả hai về "có audio".
  5. B đặt công tắc `dots` là "Tắt": chỉ B lệch.
  6. File trong `text/` của hai chương không đổi byte nào, không có lỗi console.
- [ ] **Step 2: Chạy** `npm run build:e2e-tools && npm run build:app && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows` → mọi luồng PASS.
- [ ] **Step 3: Đo quét** bằng script tạm ngoài repo: truyện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả, ba trường hợp: mặc định; mặc định cộng 20 quy tắc "thay" ở Chung; tắt `dots`. Ghi thời gian và khoảng chặn vòng lặp sự kiện dài nhất vào nhật ký `docs/ROADMAP.md`, kèm cấu hình máy và mốc cũ 27 s / 17,8 ms. Trường hợp mặc định chậm hơn gấp đôi mốc cũ trên cùng máy (đo lại `main` để so) thì tìm nguyên nhân và sửa trước khi đi tiếp.
- [ ] **Step 4: Cập nhật tài liệu.**
  - `README.md`: mục "Làm sạch văn bản" thêm cấu hình chung trong Cài đặt, kế thừa, ghi đè, tắt.
  - `AGENTS.md`: mục "Text rules" theo schema 15, bốn cấp, công tắc, cách tính `rules_hash`, luồng e2e `text-config`; sửa câu nói về thứ tự thay từ cũ.
  - `docs/nghiep-vu.md`: bước 3 và 4, ghi rõ bước nào tắt được.
  - `docs/thiet-ke-he-thong.md`: schema 15, file mới.
  - `docs/ROADMAP.md`: thêm dòng 8.4 "Cấu hình chung cho normalize"; dòng 8.3 (AI đề xuất) ghi là làm sau 8.4; thêm spec này vào danh sách.
- [ ] **Step 5: Gộp `origin/main`.** `git fetch origin && git merge origin/main`, giữ ý định của cả hai bên khi có xung đột. Nếu sau khi gộp có `src/core/text/explain.ts` (từ `bo-cuc-rong`): `traceSpeech` phải dùng `rules.reading` cho `splitParagraphs` và `normalizeForSpeech`; thêm test `traceSpeech(raw, rules).lines` có chữ trùng `autoSpeech(raw, rules)` ở cả 8 tổ hợp công tắc, và với `raw` `"T.\n\nĐi thôi."` thì `reasons` rỗng ở mọi tổ hợp (không rơi vào nhánh dự phòng `khac`). Nếu chưa có file đó thì ghi việc này vào mô tả PR như việc phải làm khi gộp hai nhánh.
- [ ] **Step 6: Chạy** `npm run check` → PASS; nếu Step 5 có gộp commit mới thì chạy lại cả lệnh e2e của Step 2.
- [ ] **Step 7: Commit** `test(e2e): luồng cấu hình normalize chung, cập nhật tài liệu`
