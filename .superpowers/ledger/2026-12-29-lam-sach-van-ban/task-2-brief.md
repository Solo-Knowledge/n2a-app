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

