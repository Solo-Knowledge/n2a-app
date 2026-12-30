### Task 3: Quét, lưu và thêm quy tắc (schema 16)

**Files:**
- Create: `src/core/library/rule-proposals.ts`
- Modify: `src/core/library/store.ts`, `src/core/library/library.ts`, `src/core/library/text-rules.ts`, `src/core/library/index.ts`, `src/core/library/test-helpers.ts`
- Test: `src/core/library/rule-proposals.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2; `effectiveRules`, `insertRule` (export nó), `scanChapter`, `normalizeStoredText`.
- Produces:

```ts
// library.ts: summarizeStory uses it too
completeText(prompt: string, o?: { signal?: AbortSignal }): Promise<string>; // aiCall + withSafeRetry

// rule-proposals.ts
export const RUN_MAX = 300, BATCH = 60;
/** Reads every chapter that has text. No AI, no write. `items`: at most RUN_MAX not reviewed yet; `remaining`: how many more there are. */
export async function findCandidates(lib: Library, slug: string, o?: { signal?: AbortSignal }): Promise<{ items: Candidate[]; remaining: number }>;
/** One AI call for up to BATCH items; what it answered is saved before this returns. */
export async function reviewCandidates(lib: Library, slug: string, items: Candidate[], o?: { signal?: AbortSignal }): Promise<{ proposed: number; kept: number; unanswered: number }>;
export type Proposal = { key: string; phrase: string; action: "doc" | "sua" | "cat"; value: string; preselect: boolean; sure: boolean; count: number; chapters: number; snippets: string[] };
export function proposalsView(lib: Library, slug: string): { pending: Proposal[]; kept: number; dismissed: number };
/** All or nothing. A refused item is returned, not thrown: its phrase must not reach the log. */
export function addProposals(lib: Library, slug: string, items: { key: string; value: string }[]): { added: number; failed: { key: string; message: string } | null };
export function dismissProposals(lib: Library, slug: string, keys: string[]): void;
export function resetProposals(lib: Library, slug: string): void; // drops 'giu' and 'bo', keeps 'cho'
```

Bước migration 15 → 16:

```sql
CREATE TABLE text_proposals (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  phrase TEXT NOT NULL,
  action TEXT NOT NULL,      -- giu / doc / sua / cat
  value TEXT NOT NULL,
  sure INTEGER NOT NULL,
  count INTEGER NOT NULL,
  chapters INTEGER NOT NULL,
  snippets TEXT NOT NULL,    -- JSON string[]
  status TEXT NOT NULL,      -- cho / giu / bo
  created_at INTEGER NOT NULL,
  PRIMARY KEY (story_id, key)
);
```

Quy ước:

- `findCandidates` bỏ chương `fetch_state` khác NULL, thiếu file, hoặc file không khớp `text_hash`; nhường vòng lặp sự kiện (`setImmediate`) sau mỗi chương; dừng khi huỷ với lỗi "Đã huỷ." như `aiCall`. Loại các `key` đã có trong `text_proposals`.
- Loại quy tắc của một mục: `cat` → `cat` với cụm; cụm có `*`, `fitsExact(cụm, chữ thay)` và thử `che` có tác dụng → `che` với `pattern` = chữ thay; còn lại → `thay`.
- "Có tác dụng" = `applyRules(snippets[0], bộ quy tắc hiệu lực + quy tắc mới ở cấp truyện)` khác kết quả khi không có quy tắc mới. Kiểm cả lúc nhận câu trả lời lẫn lúc thêm. Lúc thêm, so với bộ quy tắc trước khi thêm bất kỳ mục nào.
- Câu trả lời hợp số nhưng không dùng được (`cat` cho loại khác `rac`/`lap`, chữ thay giống cụm, quá dài, không có tác dụng) lưu là `giu`, để không gửi lại. Cụm AI không trả lời thì không lưu.
- `preselect` = `sure` và không phải trường hợp `sua` mà cụm viết hoa đầu từ và không có `*` hay `�`.
- `known` = quy tắc `thay` riêng của truyện và đề xuất `doc` đang chờ, tối đa 100 mục mới nhất.
- Trước khi ghi kết quả: truyện còn tồn tại và thư viện còn mở; nếu không thì lỗi "Đã huỷ.".
- `proposalsView` giấu mục mà truyện đã có quy tắc riêng cho cụm đó.
- `addProposals`: quy tắc truyện đã có cùng loại và cụm (kể cả vừa thêm bởi mục khác trong cùng lần) thì coi là xong, không báo lỗi. Mục thêm xong bị xoá khỏi bảng. `key` lạ thì trả `failed` với "Đề xuất này không còn.".

- [ ] **Step 1: Test (fail).** Dùng `makeLibrary`, `textFile` như `text-rules.test.ts`; truyền `textProvider: () => new FakeTextProvider({ reply, fail })` qua `LibraryOptions`. Các test, mỗi dòng một `test`:

```ts
// upgrade: makeV15Library with one 'truyen' rule and a chapter with audio -> after open: same rules rows, chapter still "co-audio", text_proposals empty
// find: chapter 1 "Arthur đi.", chapter 2 fetch_state = 'cho', chapter 3 file removed -> items.map(phrase) equals ["Arthur"]; no throw
// find: 301 different foreign words -> items.length 300, remaining 1
// review: reply doc "A-thơ" sure -> pending[0] toMatchObject { phrase: "Arthur", action: "doc", value: "A-thơ", preselect: true }; findCandidates -> items []
// review: "sua" for "Arthur" sure -> preselect false; "sua" for "đựơc" -> "được" sure -> preselect true
// review: "cat" for "Arthur" -> pending [], kept 1
// two batches, the second provider call fails with PermanentProviderError -> the first batch's rows are there, findCandidates returns only the second batch's items
// aborted during the call -> rejects "Đã huỷ.", nothing written
// add: ["Arthur" -> "Ác-thơ"] (edited) -> { added: 1, failed: null }; cleanView(...).story.rules has thay "Arthur" -> "Ác-thơ"; pending []; after scanChapter the reading contains "Ác-thơ"; the file in text/ is byte for byte the same
// add: "nh*c nh*i" and "nh** nh*i", both "nhức nhối" -> failed null, exactly one rule kind "che" pattern "nhức nhối", pending []
// add: one good, one with value "" -> added 0, failed.key is the bad one, no rule written, both still pending
// view: a story rule for the same phrase was added by hand -> it is not in pending
// dismiss -> dismissed 1 and not found again; resetProposals -> found again, a pending one is still pending
// remove the story -> text_proposals has no row of it
```

- [ ] **Step 2: Chạy `npx vitest run src/core/library/rule-proposals.test.ts`, thấy FAIL**
- [ ] **Step 3: Migration, `makeV15Library`, `completeText`, `rule-proposals.ts`; export qua `core/library/index.ts`**
- [ ] **Step 4: `npx vitest run src/core` PASS; commit** `feat(library): đề xuất quy tắc, lưu sau mỗi lượt gọi (schema 16)`

