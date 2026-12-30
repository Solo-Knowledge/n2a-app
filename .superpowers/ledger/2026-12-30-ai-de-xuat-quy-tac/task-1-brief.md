### Task 1: Gom cụm đáng ngờ

**Files:**
- Create: `src/core/text/syllable.ts`, `src/core/text/candidates.ts`
- Modify: `src/core/text/rules.ts`
- Test: `src/core/text/syllable.test.ts`, `src/core/text/candidates.test.ts`, `src/core/text/rules.test.ts`

**Interfaces:**
- Consumes: `applyRules`, `findIssues`, `cutPattern`, `RuleSet` (`rules.ts`).
- Produces:

```ts
// syllable.ts
export function isVietnameseSyllable(word: string): boolean; // case-insensitive, NFC inside

// rules.ts
/** The text a new "thay" or "cat" rule would see: after cuts and masks. `free` has the same length; every character an existing "thay" rule takes is "\uE000" there. */
export function openText(cleaned: string, rules: RuleSet): { text: string; free: string };

// candidates.ts
export type CandidateKind = "che" | "hong" | "rac" | "la" | "viet-tat" | "ky-hieu" | "lap";
export type Candidate = { kind: CandidateKind; key: string; phrase: string; count: number; chapters: number; snippets: string[] };
export class CandidateCollector {
  constructor(rules: RuleSet);
  add(chapterId: number, cleaned: string): void; // cleaned = cleanText(raw)
  result(): Candidate[]; // che/hong/rac first, then by count desc, then by phrase
}
```

Quy ước:

- `applyRules` phải dùng chung phần cắt, chữ che và dò "thay" với `openText`; không chép regex sang chỗ khác.
- `che`/`hong`/`rac` lấy từ `findIssues` trên các dòng của `free`, nên mục đã bỏ qua tự được loại. `key` = key của issue. Các nhóm khác `key` = `phrase` (giữ hoa thường). Trùng `key` thì nhóm đứng trước trong kiểu `CandidateKind` thắng.
- `la`: từ từ 2 chữ cái, chỉ gồm chữ cái, `isVietnameseSyllable` sai. Các từ `la` viết hoa đầu từ, cách nhau đúng một khoảng trắng, gộp thành một cụm; từ `la` đứng một mình là cụm riêng.
- `viet-tat`: viết hoa hết, từ 2 chữ cái, không dấu, có thể có số ở cuối. Từ đúng âm tiết tiếng Việt dài từ 3 chữ cái ("ANH") không tính. Thắng `la`.
- Từ bắt đầu bằng chữ số ("5kg", "100m") bỏ qua, vì quy tắc thay cho "kg" không khớp ở đó.
- `ky-hieu`: một trong `% ‰ ° ℃ $ € £ ¥ + × ÷ = / & @ # ~ ^ < > | _` đứng sát chữ hoặc số. Cạnh số thì cụm là ký hiệu và chữ cái liền sau nó ("50%" → `%`, "30°C" → `°C`); cạnh chữ thì cụm là cả từ ("km/h", "A+"). Địa chỉ web không tính.
- `lap`: cả dòng, từ 3 từ, tối đa 200 ký tự, không phải tiêu đề `Chương N`, không có `\uE000`, có ở ít nhất 5 chương khác nhau. Không giữ mọi dòng của truyện trong bộ nhớ: đếm theo hash, chỉ giữ chữ khi đủ 5 chương.
- Câu trích lấy từ `text` (không phải `free`), chứa trọn cụm, cách cắt như `snippetOf`, ưu tiên các chương khác nhau. Câu trích đầu tiên phải chạy được qua `applyRules` để thử quy tắc.

- [ ] **Step 1: Test âm tiết (fail)**

```ts
const YES = "a à ạ em anh nghiêng khuỷu quyết quốc gì giếng giặt giữ hoà hòa thuý thúy khoẻ khỏe ngoằn ngoèo nghuệch xoong ươn rượu hươu khuya yêu ý uỷ loè đọc cách thịch oẳn".split(" ");
const NO = "Arthur đựơc HP kg Smith wow jack khôngg nghanh kách đọng2 mạng1 aa cánǵ cat bat sêc".split(" ");
test.each(YES)("%s is a syllable", (w) => { expect(isVietnameseSyllable(w)).toBe(true); expect(isVietnameseSyllable(w.toUpperCase())).toBe(true); });
test.each(NO)("%s is not", (w) => expect(isVietnameseSyllable(w)).toBe(false));
```

`cat`, `bat`, `sêc`: âm tiết kết thúc bằng c, ch, p, t phải có thanh sắc hoặc nặng.

- [ ] **Step 2: Chạy `npx vitest run src/core/text/syllable.test.ts`, thấy FAIL**
- [ ] **Step 3: Viết `isVietnameseSyllable`** bằng danh sách âm đầu và danh sách vần đóng kín (sau khi tách thanh); `gi` + vần bắt đầu bằng `i`, `qu`, và luật `ngh`/`gh`/`k` trước `e ê i y` là các trường hợp riêng. Chạy lại, thấy PASS.
- [ ] **Step 4: Test gom cụm (fail)**

```ts
const got = (chapters: string[], rules = NO_RULES) => { const c = new CandidateCollector(rules); chapters.forEach((t, i) => c.add(i + 1, cleanText(t))); return c.result(); };
const brief = (cs: Candidate[]) => cs.map((x) => [x.kind, x.phrase, x.count, x.chapters]);

test("foreign names, joined when they stand together", () => {
  expect(brief(got(["Hắn gặp Arthur Pendragon. Arthur cười.", "Arthur đi."]))).toEqual([["la", "Arthur", 2, 2], ["la", "Arthur Pendragon", 1, 1]]);
});
test("abbreviations, symbols", () => {
  expect(brief(got(["Mất 50% HP, còn 20% HP. Xe chạy 30 km/h. ANH ơi, nặng 5kg."])).sort()).toEqual([["ky-hieu", "%", 2, 1], ["ky-hieu", "km/h", 1, 1], ["viet-tat", "HP", 2, 1]].sort());
});
test("a flagged phrase comes first, an ignored one does not come", () => {
  const t = "Arthur và Arthur thấy nh*c nh*i.";
  expect(got([t])[0]).toMatchObject({ kind: "che", phrase: "nh*c nh*i", count: 1 });
  expect(got([t], { ...NO_RULES, ignored: ["nh*c nh*i"] }).map((x) => x.phrase)).toEqual(["Arthur"]);
});
test("what an existing rule handles, or writes, is not collected", () => {
  const r: RuleSet = { ...NO_RULES, global: [{ kind: "thay", pattern: "Arthur", replacement: "Akthur" }] };
  expect(got(["Arthur đi."], r)).toEqual([]);
});
test("a line repeated in 5 chapters, not in 4, not a heading", () => {
  const L = "Mời bạn ghé đọc";
  const ch = (n: number) => Array.from({ length: n }, (_, i) => `Chương 1: Tên\n\nĐoạn giả số ${i}.\n\n${L}`);
  expect(brief(got(ch(5)))).toEqual([["lap", L, 5, 5]]);
  expect(got(ch(4))).toEqual([]);
});
test("every candidate can be changed by a new story rule, on its own first snippet", () => {
  const text = "Arthur mất 50% HP.\nXe 30 km/h, hạng A+, 30°C.\nHắn nh*c nh*i đựơc.";
  for (const c of got([text])) {
    const rule: TextRule = { kind: "thay", pattern: c.phrase, replacement: "giả" };
    expect(applyRules(c.snippets[0]!, { ...NO_RULES, story: [rule] })).not.toBe(c.snippets[0]);
  }
});
test("openText marks only what an existing thay rule takes", () => {
  const { text, free } = openText("A+ và B", { ...NO_RULES, story: [{ kind: "thay", pattern: "A+", replacement: "x" }] });
  expect([text, free]).toEqual(["A+ và B", "\uE000\uE000 và B"]);
});
```

- [ ] **Step 5: Viết `openText` và `CandidateCollector`; chạy `npx vitest run src/core/text`, thấy PASS** (cả test cũ của `rules`, `speech`, `explain`).
- [ ] **Step 6: Đo gom nhầm.** Chạy collector trên các file `.txt` trong `src/core/text/fixtures`, ghi vào mô tả PR: tổng số từ, số cụm mỗi nhóm, và danh sách từ tiếng Việt thật bị gom vào `la`. Từ tiếng Việt thật nào bị gom thì sửa bảng vần và thêm vào `YES`.
- [ ] **Step 7: Commit** `feat(text): gom cụm đáng ngờ để đề xuất quy tắc`

