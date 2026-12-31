# Điều khiển việc tải truyện Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tải truyện từ nguồn dừng gọn sau 2 lần thử lại, có nút Dừng/Tiếp tục, tải chương đã chọn, và tự kiểm mục lục lần mở app đầu tiên trong ngày.

**Architecture:** `PoliteClient` lo thử lại và báo lỗi có loại. `runDownloads` thành một bộ lập lịch: mỗi việc là một async generator, `yield` sau mỗi trang hoặc chương, và sau mỗi `yield` chọn lại việc ưu tiên nhất. Ba loại dừng nằm trong SQLite (`stories.paused`, `stories.fetch_error`, bảng `source_stops`); main và renderer chỉ gọi và hiển thị.

**Tech Stack:** TypeScript, Node 24 (`node:sqlite`), Electron 45, React, vitest, playwright-core.

**Spec:** [docs/superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md](../specs/2026-12-31-dieu-khien-tai-truyen-design.md)

## Global Constraints

- Nhánh `dieu-khien-tai-truyen`. Không thêm dependency. Không làm proxy hay đổi IP.
- Mỗi yêu cầu: 1 lần gọi + tối đa 2 lần thử lại. Mạng/quá giờ/5xx chờ 5 rồi 15 giây. 429 chờ đúng `Retry-After`, không có thì 30 rồi 60 giây; `Retry-After` quá 120 giây thì dừng ngay.
- Lượt `interactive`: 429 bắt chờ quá 10 giây thì báo ngay.
- Giữ nguyên: một lượt một lúc mỗi host, cách ít nhất 1 giây, `robots.txt`, user-agent `n2a/<phiên bản>`, tải xen kẽ, `LOCKED_STREAK = 5`, `AUTO_AUDIO_CAP = 50`.
- Quy tắc nghiệp vụ ở `core`; `core` không import Electron; renderer không so sánh id nguồn.
- Chữ cho người dùng tiếng Việt, comment tiếng Anh. Không emoji trong `*.tsx`. Không test nào gọi trang thật; không có nội dung truyện thật trong repo.
- Sau mỗi task: `npm run typecheck` và các test đã nêu đều PASS trước khi commit.

## Review Focus

1. Bấm Dừng khi client đang chờ 120 giây: dừng ngay, chương vẫn `chua-tai`, không có dấu dừng nguồn (Task 4).
2. Tắt app lúc đang chờ thử lại: mở lại thì tải tiếp, vì chưa phải là dừng (Task 7).
3. `Retry-After` là ngày HTTP, chuỗi rác hoặc số âm: ngày thì tính đúng, còn lại coi như không có (Task 1).
4. Truyện hoặc chương bị xoá khi đang xếp hàng "Tải nội dung": bỏ qua, không lỗi, không lặp vô hạn (Task 4).
5. Hai nguồn, một bị dừng: nguồn kia vẫn chạy hết việc (Task 4).

## File Structure

| File | Việc |
|---|---|
| `src/core/sources/http.ts`, `errors.ts` | Thử lại, nhường lane khi chờ, `SourceLimited` |
| `src/core/sources/types.ts`, ba nguồn | `openToc` đọc từng trang thay `toc` |
| `src/core/library/source-stop.ts` (mới) | Lỗi nào dừng cái gì |
| `src/core/library/store.ts`, `library.ts` | Schema 17, trạng thái dừng, danh sách việc |
| `src/core/library/downloads.ts` | `saveFromSource`, bộ lập lịch, việc tải |
| `src/core/library/chapter-fetch.ts` | Tải một chương, các kiểu sự kiện |
| `src/core/library/source-check.ts`, `source-sync.ts` | Kiểm toàn bộ, kiểm phần cuối, đồng bộ |
| `src/main/{controller,api,oplog,index}.ts` | Nối lệnh, tiến độ, tự kiểm theo ngày |
| `src/renderer/src/{StoryScreen,LibraryScreen,ChapterDrawer,StoryDetail}.tsx`, `view.ts` | Nút và câu trạng thái |

---

### Task 1: Client thử lại 2 lần và nói rõ loại lỗi

**Files:**
- Modify: `src/core/sources/http.ts`, `src/core/sources/errors.ts`, `src/core/sources/types.ts`, ba file nguồn (truyền `onWait`)
- Test: `src/core/sources/http.test.ts`

**Interfaces:**
- Produces, trong `errors.ts`:
  - `class SourceTransient` thêm `readonly status: number | null` (tham số thứ ba, mặc định `null`).
  - `class SourceLimited extends SourceTransient`, `code = "SourceLimited"`, `status = 429`, `readonly retryAt: number | null` (epoch ms). Constructor `(sourceName: string, retryAt: number | null)`. Message: `` `${sourceName} đang giới hạn lượt tải (HTTP 429)` `` + (`, nên thử lại sau HH:MM.` theo giờ máy, hoặc `.` khi `null`).
- Produces, trong `types.ts`: `type SourceWait = { attempt: 1 | 2; until: number; status: number | null }`; `SourceCtx` thêm `onWait?: (w: SourceWait) => void`.
- Produces: `PoliteClientOptions` bỏ `backoffMs`, thêm `networkBackoffMs?: number[]` (`[5000, 15000]`) và `limitBackoffMs?: number[]` (`[30000, 60000]`). `getText`/`getBytes` nhận thêm `onWait` trong `ReqOpts`.

- [ ] **Step 1: Viết test hỏng.** Sửa các test cũ đang chờ dãy 5/15/45/120 và thêm:

```ts
const limited = (after?: string) => new Response("", { status: 429, headers: after ? { "retry-after": after } : {} });
const bg = { priority: "background" as const };

test("429: three requests in all, waiting what the site asks", async () => {
  const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("60")));
  const waits: SourceWait[] = [];
  const e = await r.client.getText(A, { ...bg, onWait: (w) => waits.push(w) }).catch((x) => x);
  expect(e).toBeInstanceOf(SourceLimited);
  expect(r.calls.filter((c) => c.url === A)).toHaveLength(3);
  expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([60_000, 60_000]);
  expect(waits.map((w) => [w.attempt, w.status])).toEqual([[1, 429], [2, 429]]);
});
test("429 without Retry-After waits 30 then 60 s and names no time", async () => {
  const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited()));
  const e = await r.client.getText(A, bg).catch((x) => x);
  expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([30_000, 60_000]);
  expect(e.retryAt).toBeNull();
});
test("Retry-After over 120 s: one request, no sleep, retryAt set", async () => {
  const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("240")));
  const e = await r.client.getText(A, bg).catch((x) => x);
  expect(r.calls.filter((c) => c.url === A)).toHaveLength(1);
  expect(e.retryAt).toBeGreaterThanOrEqual(240_000);
});
```

  Thêm các test, mỗi test một khẳng định chính:
  - `5xx and network errors wait 5 then 15 s, then SourceTransient with the status`: 3 lượt gọi; `status` là 503, hoặc `null` khi lỗi mạng.
  - `Retry-After as an HTTP date is honoured; garbage or a negative number counts as absent`: chờ đúng khoảng tới ngày đó; `"abc"` và `"-5"` cho dãy `[30_000, 60_000]`.
  - `robots.txt follows the same two retries`: 429 ở `robots.txt`, 3 lượt gọi `robots.txt`, 0 lượt gọi trang.
  - `an interactive request asked to wait over 10 s fails at once; 10 s or less is waited`: header `"11"` cho 1 lượt gọi và `SourceLimited`; `"10"` thì chờ rồi thành công.
  - `a waiting background request does not hold the lane`: lượt nền gặp 503 và đang chờ, lượt `interactive` khác trang chạy xong trước khi lượt nền gọi lần 2. Khoảng cách 1000 ms vẫn giữ.
  - `while the site's Retry-After is running, an interactive request fails without a request`: sau 429 với `"60"`, lượt `interactive` nhận `SourceLimited` và không thêm vào `calls`. Lượt nền không bị luật này chặn.
  - `abort while waiting rejects at once with AbortError`.
- [ ] **Step 2:** `npx vitest run src/core/sources/http.test.ts`. Expected: các test mới FAIL.
- [ ] **Step 3: Sửa client.** Vòng lặp thử lại nằm ngoài lane: lấy lane, gọi một lần (gồm `robots.txt` khi cần và các bước chuyển hướng), trả lane, rồi mới ngủ và xếp hàng lại. `robots.txt` và trang đếm số lần riêng. `Lane` thêm `restUntil`, đặt khi 429 có `Retry-After`. Bỏ `MAX_RETRY_AFTER_MS` kiểu cắt ngắn.
- [ ] **Step 4:** Ba nguồn truyền `onWait: ctx.onWait` trong lời gọi `getText`.
- [ ] **Step 5:** `npx vitest run src/core/sources src/core/library && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(sources): thử lại 2 lần, chờ đúng thời gian trang yêu cầu`.

### Task 2: Đọc mục lục theo từng trang

**Files:**
- Modify: `src/core/sources/types.ts`, `webnovel-vn.ts`, `truyenhh-com.ts`, `metruyenchu-com-vn.ts`, `src/core/library/fake-source.ts`, `downloads.ts`, `source-check.ts`, `.claude/skills/them-nguon-truyen/SKILL.md` (chỗ nói về `toc`)
- Test: test và `.network.test.ts` của ba nguồn (chuyển sang API mới; test mạng chỉ sửa cho qua typecheck, không chạy)

**Interfaces:**
- Produces, trong `types.ts`; `Source.toc` bị bỏ, thay bằng `openToc`:

```ts
export type TocPage = { entries: TocEntry[]; page: number; pages: number };
export interface TocReader {
  /** From page 1; a later page may raise it (metruyenchu). */
  readonly pages: number;
  /** Page 1 was read by openToc and costs no request. Any page may be read, in any order. */
  read(page: number, ctx: SourceCtx): Promise<TocPage>;
}
openToc(url: string, ctx: SourceCtx): Promise<TocReader>;
```

- Produces: `Fake` trong `fake-source.ts` có `openToc`; giữ `pages`, `entries`, `tocFn`, `order`, `calls.toc` (đếm số lần `openToc`). `tocFn(1)` và `order` `toc:1` chạy trong `openToc`.

- [ ] **Step 1: Viết test hỏng.** Ở mỗi file test nguồn, chuyển các test `toc` cũ sang `openToc` + `read(1..pages)` và giữ nguyên mọi khẳng định. Thêm cho mỗi nguồn:
  - `reads the last page straight after page 1`: `read(pages)` tốn đúng 1 yêu cầu, `index` của mục cuối đúng: truyenhh 1989, webnovel 3635, metruyenchu 1856.
  - `read(1) costs no request`.
  - truyenhh và metruyenchu: `a wrong page number still throws SourceLayoutChanged when pages are read out of order`.
- [ ] **Step 2: Test chương rỗng của truyenhh.** `an empty .chuong-content gives empty text`: `{ kind: "ok", text: "" }`, thay cho `SourceLayoutChanged`. Thiếu hẳn `.chuong-content` vẫn là `SourceLayoutChanged`.
- [ ] **Step 3:** `npx vitest run src/core/sources`. Expected: FAIL.
- [ ] **Step 4: Cài `openToc`** cho ba nguồn. Kiểm tra của từng trang giữ nguyên. metruyenchu tính `index = (k - 1) * rows + i + 1` với `rows` là số dòng trang 1. Kiểm tra địa chỉ trùng so với các trang reader này đã đọc; đọc lại cùng một trang không bị coi là trùng.
- [ ] **Step 5:** `downloads.ts` và `source-check.ts` lặp `read(1..pages)`, hành vi chưa đổi.
- [ ] **Step 6:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 7: Commit** `refactor(sources): đọc mục lục theo từng trang`.

### Task 3: Schema 17 và trạng thái dừng

**Files:**
- Create: `src/core/library/source-stop.ts`, `src/core/library/source-stop.test.ts`
- Modify: `src/core/library/store.ts`, `src/core/library/library.ts`
- Test: `src/core/library/sourced.test.ts`, `src/core/library/open.test.ts`

**Interfaces:**
- Consumes: `SourceLimited`, `SourceTransient.status` (Task 1).
- Produces, trong `source-stop.ts`:

```ts
export type StopKind = "limited" | "network" | "refused" | "layout";
export type SourceStop = { kind: StopKind; message: string; retryAt: number | null };
/** null = not an error that stops a source (404, a local write error). */
export function sourceStopOf(e: unknown): (SourceStop & { status: number | null }) | null;
```

- Produces, trong `Library`:
  - `setSourceStop(source: string, stop: SourceStop): void`, `clearSourceStop(source: string): void`
  - `sourceStops(): (SourceStop & { source: string; waitingChecks: number })[]`, với `waitingChecks` là số truyện của nguồn có `check_wanted > 0`
  - `reopenStory(slug: string): void`: xoá `fetch_error` của truyện và dấu dừng của nguồn
  - `pauseStory(slug: string): void`: `paused = 1`, `check_wanted = 0`, mọi `sync_wanted = 0`, mọi `force_open = 0`
  - `resumeFetch(slug: string): void`: `paused = 0` và `reopenStory`; **không** đụng chương `loi-tai`
  - `selectForDownload(slug: string, ids: number[]): { queued: number; skipped: number }`
  - `setTocProgress(storyId: number, next: number, pages: number): void`; `markTocDone` đặt `toc_next = NULL`
  - `queueDailyChecks(now: Date, enabled: (sourceId: string) => boolean): number`
  - `sourceWork()` trả thêm `tocNext: number | null` và `kind: WorkKind`, với `export type WorkKind = "selected" | "check" | "download" | "tail" | "sync"`
  - `storyInfo` thêm `paused: boolean`, `tocNext: number | null`, `tocPages: number | null`, `sourceStop: SourceStop | null`, `selectedPending: number`
- `check_wanted`: 0 không, 1 toàn bộ, 2 phần cuối.

- [ ] **Step 1: Thêm bước di chuyển 16 → 17** vào `MIGRATIONS`:

```sql
ALTER TABLE stories ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stories ADD COLUMN toc_next INTEGER;
ALTER TABLE stories ADD COLUMN toc_pages INTEGER;
ALTER TABLE settings ADD COLUMN daily_check TEXT;
CREATE TABLE source_stops (
  source TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  retry_at INTEGER,
  at INTEGER NOT NULL
);
UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, fetched_at = NULL
  WHERE fetch_state = 'loi-tai' AND instr(fetch_error, 'tạm thời không phản hồi') > 0;
```

- [ ] **Step 2: Viết test hỏng.**
  - `open.test.ts`, `step 16 -> 17 puts chapters lost to 429 back and keeps the rest`: ba chương `loi-tai` với lỗi `"truyenhh.com tạm thời không phản hồi (HTTP 429)."`, `"Trang không có nội dung chương."` và lỗi 404; chỉ chương đầu thành `chua-tai`. `fetch_error` của truyện giữ nguyên.
  - `source-stop.test.ts`: `SourceLimited` → `limited` kèm `retryAt`; `SourceTransient` → `network`; `SourceRefused` → `refused`; `SourceLayoutChanged` → `layout`; `SourceNotFound` và `new Error("EPERM")` → `null`.
  - `sourced.test.ts`:
    - `sourceWork orders selected, check, download, tail, sync`: năm truyện mỗi truyện một loại việc, `map(kind)` bằng đúng thứ tự đó.
    - `a paused story gives only selected and check work`, và việc `sync` yêu cầu sau khi dừng vẫn có.
    - `a stopped source gives no work, another source does`; `a story with fetch_error gives none`.
    - `pauseStory keeps chua-tai chapters and drops requests`.
    - `resumeFetch clears only this story's pause and error, and the stop of its source; loi-tai stays`.
    - `selectForDownload takes chua-tai, loi-tai and bi-khoa, skips chapters with text, from a file, gone, or of another story`: kiểm `queued`, `skipped`, `fetch_state = 'chua-tai'`, `force_open = 1`.
    - `selectForDownload, requestCheck, requestSync, retryFetch, retryFetchFailed, retryLocked, restoreRemoved reopen the story and its source` (`test.each`).
    - `requestCheck over a waiting tail check makes it a full one`.
    - `queueDailyChecks runs once a day`: lần 1 trả số truyện, lần 2 cùng ngày trả 0, ngày sau lại chạy. Truyện bị bỏ qua: đã dừng, `auto_check = 0`, `toc_done = 0`, `fetch_error` khác null, `checked_at` trong ngày, nguồn tắt. Truyện `check_wanted = 1` giữ 1.
    - `queueDailyChecks clears limited and network stops unless retryAt is still ahead; refused and layout stay`.
- [ ] **Step 3:** `npx vitest run src/core/library/sourced.test.ts src/core/library/open.test.ts src/core/library/source-stop.test.ts`. Expected: FAIL.
- [ ] **Step 4: Cài các hàm.** Ngày là `YYYY-MM-DD` theo giờ máy; "trong ngày" là `checked_at >=` nửa đêm giờ máy. `queueDailyChecks` ghi ngày và xếp hàng trong một giao dịch. Bỏ `flagDueChecks` và `CHECK_INTERVAL_MS` cùng test của chúng; ở controller tạm bỏ lời gọi trong `scanDueChecks` và test "the due scan flags…" (Task 7 thay bằng lượt theo ngày). `downloads.ts` tạm coi `check` và `tail` như nhau, `selected` như `download`. `stopSourceWork` giữ tới Task 7.
- [ ] **Step 5:** `npx vitest run src/core src/main && npm run typecheck`. Expected: PASS; các test cũ của `resumeFetch` sửa theo hành vi mới.
- [ ] **Step 6: Commit** `feat(library): schema 17, trạng thái dừng của truyện và nguồn`.

### Task 4: Bộ lập lịch, dừng ngay khi hết lượt thử

**Files:**
- Modify: `src/core/library/downloads.ts`, `src/core/library/chapter-fetch.ts`, `src/core/library/source-check.ts`
- Test: `src/core/library/downloads.test.ts`, `src/core/library/source-check.test.ts`

**Interfaces:**
- Consumes: `TocReader` (Task 2); `sourceStopOf`, `WorkKind`, các hàm `Library` (Task 3); `SourceWait` (Task 1).
- Produces:
  - `type TocCache = Map<number, { at: number; pages: number; read: Map<number, TocEntry[]> }>` (khoá là `storyId`), `TOC_CACHE_MS = 24 * 60 * 60 * 1000`, trong `source-check.ts`.
  - `RunOptions` thêm `tocCache: TocCache`.
  - `DownloadEvent` thêm `{ type: "source-stop"; source: string; slug: string; kind: StopKind; message: string; retryAt: number | null; status: number | null }` và `{ type: "wait"; slug: string; attempt: 1 | 2; until: number; status: number | null }`.
  - `downloadStory`, `downloadSelected`, `checkStory`, `syncStory` là `AsyncGenerator<void, void>`: `yield` sau mỗi trang mục lục và mỗi chương; lỗi dừng nguồn thì **ném ra**, bộ lập lịch xử lý một chỗ.

**Bộ lập lịch** (phần chữ ký và test không tự quyết được):

```text
active = Map<`${storyId}:${kind}`, generator>; idle = Set<key>
loop:
  if aborted: return
  candidates = active ∪ (lib.sourceWork() \ idle), source enabled, story exists
  pick lowest rank (selected, check, download, tail, sync), then sourceWork order
  none → emit idle, return
  step = await generator.next()
  done    → drop from active; if it never yielded, add its key to idle (no progress, no endless loop)
  throws  → aborted: return
            SourceNotFound from a toc → setStoryFetchError, "story-error", drop this story's generators
            stop = sourceStopOf(e) → setSourceStop, "source-stop", drop every generator of that source;
                   kind "layout" also → setStoryFetchError + "story-error"
            otherwise → "story-error" as today, drop the generator, add its key to idle
```

Khi bị cắt (`return`), gọi `generator.return()` cho mọi generator còn lại.

- [ ] **Step 1: Viết test hỏng** trong `downloads.test.ts`. Bỏ các test `TRANSIENT_STREAK`; sửa test chương gặp `SourceTransient`.

```ts
test("a chapter that hits the limit stops the source at once and stays chua-tai", async () => {
  // chapterFn: chapter 3 throws new SourceLimited("Fake", 5_000)
  expect(src.calls.chapter).toEqual([1, 2, 3]);
  expect(states(id).slice(0, 3)).toEqual([null, null, "chua-tai"]);
  expect(c.lib.sourceStops()).toMatchObject([{ source: "fake-src", kind: "limited", retryAt: 5_000 }]);
  expect(c.lib.storyById(id).fetch_error).toBeNull();
  await run(); // a second run without a click
  expect(src.calls.chapter).toEqual([1, 2, 3]);
});
```

  Và:
  - `a toc page that fails stops the source; resuming reads on from that page`: hỏng ở trang 3; sau `resumeFetch`, `order` có `toc:1` rồi `toc:3`, không có `toc:2`.
  - `resuming finishes the pending chapters before the next toc page`.
  - `a remembered page past the end, or a middle page with nothing new, reads again from page 1`: không có chương trùng.
  - `the last remembered page with nothing new just ends`.
  - `a chapter page with a changed layout: loi-tai, fetch_error on the story, source stopped; resuming goes past it`.
  - `404 on the toc sets the error of that story only; the next story of the source goes on`.
  - `404 and empty chapters are loi-tai and the download goes on`.
  - `one source stopped, the other finishes all its work` (Review Focus 5).
  - `selected chapters of story B run between two chapters of story A, then A goes on without repeating a page`: kiểm `order`.
  - `a selected chapter is opened while its story is paused, and nothing else of that story`.
  - `a selected chapter keeps force_open when the source stops, and loses it once done, locked or failed`.
  - `selected chapters or a story deleted while waiting are skipped and the run ends with idle` (Review Focus 4).
  - `an abort while a request waits writes no stop and leaves the chapter chua-tai` (Review Focus 1): `chapterFn` treo tới khi `ctx.signal` abort.
  - `onWait of a request becomes a wait event with the slug`.
- [ ] **Step 2: Viết test hỏng** trong `source-check.test.ts`:
  - `a limit while reading the toc keeps check_wanted and the pages read; the next run reads only the rest`: 5 trang, hỏng ở trang 4; lần sau `order` là `toc:1, toc:4, toc:5`; mục lục áp dụng đủ.
  - `cached pages older than 24 h, or a new page count, are handled`: quá 24 giờ thì đọc lại hết; số trang đổi thì đọc lại trang cuối cũ, các trang giữa dùng lại.
  - `a limit while syncing keeps sync_wanted of the chapters not done, including the one in hand`.
  - `404 on the toc of a check sets fetch_error`.
  - `a manual check of a paused story adds the new chapters and leaves them chua-tai`: không tải chương mới, không mở tường khoá, vẫn có `check-done`.
  - Thay test `a transient toc error writes check_error…`: không còn ghi `check_error`, không đổi `checked_at`.
- [ ] **Step 3:** `npx vitest run src/core/library/downloads.test.ts src/core/library/source-check.test.ts`. Expected: FAIL.
- [ ] **Step 4: Cài đặt.** `downloadStory`: nếu `tocNext > 1` thì tải hết `chua-tai` trước, `openToc`, rồi đọc từ `tocNext`; sau `appendTocEntries` gọi `setTocProgress(id, page + 1, pages)`; tải các chương của trang; hết trang thì `markTocDone`. Bỏ `TRANSIENT_STREAK`, `memo.transient`, `setCheckError`. `checkStory` xoá mục trong `tocCache` khi `applyToc` xong. Nguồn dừng ở bước mở tường khoá, sau khi mục lục đã áp dụng, thì phần tường còn lại để lần kiểm sau.
- [ ] **Step 5:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(library): dừng nguồn ngay khi thử lại không được, việc người dùng chọn chen lên trước`.

### Task 5: Kiểm phần cuối mục lục

**Files:**
- Modify: `src/core/library/source-sync.ts`, `src/core/library/library.ts`, `src/core/library/source-check.ts`, `src/core/library/downloads.ts`
- Test: `src/core/library/source-sync.test.ts`, `src/core/library/source-check.test.ts`

**Interfaces:**
- Consumes: bộ lập lịch, `TocCache` (Task 4), `TocReader` (Task 2).
- Produces:
  - `TAIL_MAX_PAGES = 5` và `planTailApply(known: KnownChapter[], entries: TocEntry[], removed: Set<string>): { add: { url: string; title: string }[]; order: (number | { url: string })[] }` trong `source-sync.ts`. Mỗi chương mới đứng ngay sau mục đã biết gần nhất trước nó trong `entries`; nếu không có thì ngay trước mục đã biết đầu tiên. Thứ tự các chương cũ không đổi.
  - `Library.applyTail(storyId: number, entries: TocEntry[]): { added: number; skippedAudio: number }`, một giao dịch: thêm chương như `applyToc` (`is_new`, `auto_audio`, trần 50), đặt `checked_at`, `check_error = NULL`, `check_wanted = 0`.
  - `checkTail(...)`: `AsyncGenerator<void, void>` cùng tham số với `checkStory`; phát cùng loại sự kiện, `check-done` với `retitled`, `gone`, `back` bằng 0.

- [ ] **Step 1: Viết test hỏng** cho `planTailApply`: thêm ở cuối; thêm giữa hai chương đã biết; bỏ qua bia mộ; chương người dùng đã chuyển chỗ không bị dời; mục trùng tên chương cũ nhưng tên đã đổi thì không đổi tên.
- [ ] **Step 2: Viết test hỏng** cho `checkTail` (mục lục giả 4 mục mỗi trang):
  - `nothing new: page 1 and the last page only, plus one locked chapter`: 5 trang → `order` là `["toc:1", "toc:5", "ch:<khoá đầu tiên>"]`; `check_wanted = 0`, `checked_at` được đặt.
  - `new chapters over three pages: walks back to the first page with a known chapter`: đúng thứ tự, tải nội dung, `added` đúng.
  - `no known chapter in 5 pages: turns into a full check without reading those pages again`.
  - `a one-page toc is applied as a full check`, có đánh dấu `gone`.
  - `never marks gone, renames or reorders`.
  - `a duplicate url in the tail falls back to a full check`.
  - `the first locked chapter opened: goes on with the wall until 5 locked in a row`.
  - `auto_audio queues at most 50 chapters`.
  - `a limit on the last page keeps check_wanted = 2 and stops the source`.
- [ ] **Step 3:** `npx vitest run src/core/library/source-sync.test.ts src/core/library/source-check.test.ts`. Expected: FAIL.
- [ ] **Step 4: Cài đặt.** Đọc trang 1, trang cuối, rồi lùi; dừng ở trang đầu tiên có chương đã biết với `gone_at` null. Chuyển sang toàn bộ: đặt `check_wanted = 1`, cho các trang đã đọc vào `tocCache`. Phần sau khi áp dụng (tải chương mới, tường khoá, tóm tắt) dùng chung với `checkStory`, tham số `wallProbe: 1 | 5` là số chương còn khoá liên tiếp thì dừng trước khi mở được chương nào.
- [ ] **Step 5:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(library): tự kiểm chỉ đọc phần cuối mục lục`.

### Task 6: Lưu truyện dùng thông tin vừa xem

**Files:**
- Modify: `src/core/library/downloads.ts` (`saveFromSource`), `src/main/api.ts` (`discoverStory`, `discoverSave`)
- Test: `src/core/library/downloads.test.ts` hoặc file đang test `saveFromSource`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `saveFromSource(lib, source, url, ctx, seen?: { info: StoryInfo; cover?: Uint8Array })`. Có `seen.info` thì không gọi `source.story`; có `seen.cover` thì không gọi `getBytes`.
- `api.ts` giữ tối đa 50 `StoryInfo` theo `${sourceId} ${url}`, cũ nhất bị bỏ; ảnh lấy từ `coverCache`.

- [ ] **Step 1: Viết test hỏng.**
  - `saving a story just viewed makes no request, cover included`.
  - `saving works while the source is stopped: the story waits with its toc not read and the stop stays`.
  - `without a viewed story it reads the page with background priority` (để có đủ 2 lần thử lại).
  - `the renderer cannot choose the name`: tham số thừa của `discoverSave` bị bỏ qua.
- [ ] **Step 2:** `npx vitest run src/core/library src/main/controller.test.ts -t "sav"`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4:** chạy lại lệnh ở Step 2 không có `-t`, và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(discover): lưu truyện không gọi lại trang vừa xem`.

### Task 7: Lệnh, tiến độ, tự kiểm theo ngày và log

**Files:**
- Modify: `src/main/controller.ts`, `src/main/api.ts`, `src/main/index.ts` (`showWindow`), `src/main/oplog.ts`, `src/shared/ipc.ts`, `src/core/library/library.ts` (bỏ `stopSourceWork`)
- Test: `src/main/controller.test.ts`, `src/main/oplog.test.ts`

**Interfaces:**
- Consumes: Task 3, 4, 5.
- Produces, lệnh cho renderer:
  - `pauseStory(slug)`: thay `stopSourceWork`. Gọi `lib.pauseStory`, xoá `tocCache` của truyện, luôn `stopDownloads({ io: false })` rồi `wakeDownloads()`.
  - `resumeFetch(slug)`
  - `downloadChapters(slug, ids: number[])` → `{ queued: number; skipped: number }`
  - `sourceStops()` → `{ source: string; name: string; kind: StopKind; message: string; retryAt: number | null; waitingChecks: number }[]`
  - `resumeSource(sourceId)` → `clearSourceStop` rồi `wakeDownloads()`
- Produces: `DownloadStatus` thêm `wait?: { attempt: 1 | 2; until: number; status: number | null }`, bị xoá ở sự kiện kế tiếp của truyện đó.
- Produces: `Controller.dailyChecks(): void`, gọi khi thư viện sẵn sàng (`start`, `retryOpen`, `chooseLibrary`) và trong `showWindow()`. Không gọi trong `tick()`. Bỏ `scanDueChecks`, `DUE_SCAN_MS`.
- `Controller` giữ một `TocCache` cho mỗi thư viện đang mở.

- [ ] **Step 1: Viết test hỏng** trong `controller.test.ts`:
  - `pauseStory cuts the running request, survives reopening the library, and resumeFetch goes on`.
  - `pauseStory on one story lets the others go on`.
  - `closing the app while a request waits: reopening goes on by itself` (Review Focus 2).
  - `a stopped source stays stopped after reopening until resumeSource`; `sourceStops` có tên nguồn và `waitingChecks`.
  - `downloadChapters checks its arguments`: slug lạ, mảng rỗng, id không phải số nguyên đều là `InputError`.
  - `downloadChapters makes no audio job`.
  - `dailyChecks: once at start, not again the same day, again when the window is shown after midnight` (`vi.setSystemTime`); `tick()` một mình qua nửa đêm không xếp hàng.
  - `downloadsStatus shows the wait and drops it when the request goes on`.
  - `oplog.test.ts`: `source-stop` → `["warn", "downloads.source-stop", { slug, source, kind, status, retryAt, message }]`; `wait` → `["info", "downloads.wait", { slug, attempt, status, until }]`.
- [ ] **Step 2:** `npx vitest run src/main`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Sự kiện `source-stop` xoá tiến độ của mọi truyện thuộc nguồn và phát `changed`.
- [ ] **Step 4:** `npx vitest run src/main src/core && npm run typecheck`. Expected: PASS (renderer còn gọi `stopSourceWork` thì đổi sang `pauseStory` ngay ở task này).
- [ ] **Step 5: Commit** `feat(app): lệnh dừng, tiếp tục, tải chương đã chọn và tự kiểm mỗi ngày`.

### Task 8: Giao diện

**Files:**
- Modify: `src/renderer/src/view.ts`, `StoryScreen.tsx`, `ChapterDrawer.tsx`, `LibraryScreen.tsx`, `StoryDetail.tsx`, `styles.css`; `JobsScreen.tsx` nếu nó hiện `DownloadStatus`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `storyInfo` (Task 3), các lệnh và `DownloadStatus` (Task 7).
- Produces, trong `view.ts`:

```ts
export type FetchLine = { tone: "run" | "wait" | "paused" | "error"; text: string; action: "pause" | "resume" };
/** null = nothing left to do: the line of the last check is shown instead. */
export function fetchLine(s: FetchLineStory, d: DownloadStatus | undefined, sourceName: string, clock: (ms: number) => string): FetchLine | null;
/** "Mục lục 3/12 trang · Nội dung 37/150 chương"; no toc part once it is done, no page count when unknown. */
export function fetchProgress(s: FetchLineStory): string;
export function stopText(stop: { kind: StopKind; message: string; retryAt: number | null }, sourceName: string, clock: (ms: number) => string): string;
```

  `FetchLineStory` là phần `storyInfo` cần dùng: `paused`, `tocDone`, `tocNext`, `tocPages`, `fetchError`, `fetchCounts`, `sourceStop`, `checkWanted`, `selectedPending`.

- [ ] **Step 1: Viết test hỏng** cho `view.ts`, câu chữ chính xác:

| Tình trạng | `text` | `tone` / `action` |
|---|---|---|
| Đang đọc mục lục | `Đang tải mục lục 3/12` | run / pause |
| Đang tải chương | `Đang tải chương 38/150` | run / pause |
| Kiểm, đồng bộ | câu của `sourceWorkText` hiện có, thêm `Đang ` | run / pause |
| Chờ sau 429 | `truyenhh.com giới hạn lượt tải · thử lại lần 1/2 lúc 10:41` | wait / pause |
| Chờ sau lỗi mạng | `Không kết nối được truyenhh.com · thử lại lần 2/2 lúc 10:41` | wait / pause |
| Còn việc, chưa tới lượt | `Đang chờ tới lượt` | wait / pause |
| Người dùng dừng, còn việc | `Đã dừng · ` + `fetchProgress` | paused / resume |
| Người dùng dừng, không còn việc | `Đã dừng · không tự kiểm và không tải chương mới` | paused / resume |
| Dừng `limited` | `truyenhh.com giới hạn lượt tải · nên thử lại sau 10:52` (không có giờ thì bỏ vế sau) | error / resume |
| Dừng `network` | `Mất kết nối tới truyenhh.com` | error / resume |
| Dừng `refused` | `truyenhh.com từ chối n2a` | error / resume |
| Dừng `layout`, hoặc `fetchError` | nguyên văn `message` / `fetchError` | error / resume |
| Người dùng không dừng và không còn việc, kể cả khi nguồn đang dừng | `null` | |

  Người dùng đã dừng thì câu "Đã dừng" thắng câu dừng nguồn. Truyện không còn việc thì không hiện dấu dừng của nguồn.
- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài `view.ts`**, chạy lại. Expected: PASS.
- [ ] **Step 4: Màn hình truyện.** Một khối trạng thái thay cho `tocLine`, `fetch-alert` và dòng Dừng của kiểm/đồng bộ: `text`, `fetchProgress` khi là lỗi, và một nút **Dừng** (`Square`) hoặc **Tiếp tục** (`Play`), `role="status"`, lỗi là `role="alert"`. "N chương lỗi · Thử lại" giữ nguyên. Nhãn `Tự kiểm` thành `Tự kiểm mỗi ngày`. Nút Kiểm tra chương mới không bị khoá khi truyện đang dừng.
- [ ] **Step 5: Chọn chương.** Nút **Tải nội dung** sau Tạo audio, chỉ với truyện có nguồn. Thông báo: `Đã đưa N chương vào hàng chờ tải.`, thêm ` Bỏ qua M chương đã có nội dung hoặc không lấy từ nguồn.` khi M > 0; N = 0 thì là cảnh báo. Bỏ chọn sau khi gửi. Khung chương `chua-tai` có nút chính **Tải chương này**; chương khoá giữ "Thử mở lại".
- [ ] **Step 6: Thư viện.** Thẻ truyện có nhãn `Đang dừng` khi `fetchLine` là paused hoặc error. Đầu trang, mỗi nguồn dừng mà `waitingChecks > 0` một dòng: `stopText` + ` · còn N truyện chưa kiểm` và nút **Tiếp tục kiểm tra** (`resumeSource`).
- [ ] **Step 7: Khung chi tiết Discover.** Lỗi khi lưu hiện tại chỗ (`role="alert"`) kèm nút **Thử lại**, thay cho thông báo nổi.
- [ ] **Step 8:** `npm run typecheck && npx vitest run src/renderer && npm run build:app`. Expected: PASS.
- [ ] **Step 9: Commit** `feat(ui): nút Dừng, Tiếp tục, Tải nội dung và câu báo rõ lý do`.

### Task 9: E2E và tài liệu

**Files:**
- Create: `scripts/e2e/flows/source-stop.mjs`
- Modify: `scripts/e2e/lib/fixture-server.mjs`, `scripts/e2e/flows/run-all.mjs`, các flow bấm nút cũ; `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`, `AGENTS.md`, `README.md` (chỗ mô tả tải truyện)

**Interfaces:**
- Consumes: giao diện (Task 8).
- Produces: máy chủ giả thêm `setLimit(o: { after: number; retryAfter: number } | null)`: sau `after` yêu cầu nữa thì mọi trang trừ `robots.txt` trả 429 kèm `Retry-After: retryAfter`; `null` để mở lại.

- [ ] **Step 1: Viết flow `source-stop`:**
  1. Lưu truyện với `setLimit({ after: 8, retryAfter: 300 })`. Chờ câu `giới hạn lượt tải · nên thử lại sau`. Không có chương `loi-tai`. Đợi 3 giây, `server.requests` không tăng.
  2. Đóng và mở lại app: vẫn dừng, `requests` không tăng.
  3. `setLimit(null)`, bấm **Tiếp tục**: tải thêm chương, không chương nào bị tải hai lần.
  4. `setDelay` lớn, bấm **Dừng**: hiện `Đã dừng`. Chọn 2 chương chưa tải, bấm **Tải nội dung**: đúng 2 chương đó có chữ, truyện vẫn dừng. Bấm **Tiếp tục**: xong.
  5. Đặt `settings.daily_check` và `checked_at` về hôm trước, `setState` thêm 2 chương, `setLimit({ after: 1, retryAfter: 300 })`, mở lại app: Thư viện hiện nút **Tiếp tục kiểm tra**. `setLimit(null)`, bấm nút: có thêm 2 chương, và số trang mục lục đọc không quá 3.
- [ ] **Step 2:** `npm run build:app && npm run build:e2e-tools && node scripts/e2e/flows/source-stop.mjs` (Linux không có màn hình thì thêm `xvfb-run -a`). Expected: mọi dòng `ok`.
- [ ] **Step 3: Sửa flow cũ** (`source-check`, `discover*`) theo nút và nhãn mới, rồi `npm run test:e2e:flows`. Expected: PASS.
- [ ] **Step 4: Tài liệu.** `nghiep-vu.md`: BR-10 (nhớ trang mục lục), BR-11 (bảng lỗi mới, ba loại dừng), BR-15 (tự kiểm thử một chương khoá), BR-19 (mỗi ngày một lần, chỉ phần cuối), và một BR mới cho Tải nội dung. `thiet-ke-he-thong.md`: `PoliteClient`, bộ lập lịch, schema 17. `ROADMAP.md`: mục này, nhật ký 2026-12-31, và proxy là việc kế tiếp. `AGENTS.md`: các dòng 6a, 6b và số schema.
- [ ] **Step 5:** `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit** `test(e2e): dừng và tiếp tục việc tải; docs: quy tắc tải mới`.
