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

