# Sửa chọn lọc các lỗi kiến trúc do deslop-please báo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bỏ hai vòng import lúc chạy trong `core/library`, sửa ba test chờ theo thời gian cố định, và ghi lỗi còn lại vào file allow.

**Architecture:** Dời code nguyên văn sang hai module mới: `stored-text.ts` (chuẩn hoá văn bản) và `chapter-fetch.ts` (tải từng chương), để import chỉ đi một chiều `downloads → source-check → chapter-fetch`. Không đổi hành vi, nên bộ test đang có là lưới an toàn.

**Tech Stack:** TypeScript, Vitest, deslop-please 0.3.0.

**Spec:** `docs/superpowers/specs/2026-12-30-deslop-chon-loc-design.md`

## Global Constraints

- Nhánh `deslop-chon-loc`, tách từ `main`.
- Thân hàm, chú thích đi kèm, thông báo tiếng Việt, sự kiện và schema giữ nguyên văn khi dời.
- `src/core/library/index.ts` xuất đúng những tên như trước; file cũ không xuất chuyển tiếp tên đã dời.
- Ngoài ba test ở Task 3, test chỉ đổi dòng import, không đổi phép so sánh.
- Không thêm `deslop-please` vào CI, `package.json` hay `npm run check`.
- Chạy `npm run check` với `N2A_OUT_DIR` là một thư mục tạm.

## Review Focus

Đây là việc dời code nên phần lớn hành vi đã có test (`downloads`, `source-check`, `sourced`, `text-rules`). Những chỗ dễ sót:

- Renderer chỉ được lấy **kiểu** từ `core/library`; lỡ import giá trị sẽ kéo module Node vào giao diện. Kiểm ở Task 2, Step 5 (`build:app`).
- Đếm chuỗi chương khoá và chuỗi mất kết nối vẫn nối qua các trang mục lục (`DrainMemo`). Test đang có ở `sourced.test.ts` và `downloads.test.ts`, chạy ở Task 2, Step 4.
- Test hỏng giữa chừng không được treo vì cổng chưa mở. Kiểm ở Task 3, Step 4, khi cố ý phá code.

---

### Task 1: `stored-text.ts`

**Files:**
- Create: `src/core/library/stored-text.ts`
- Modify: `src/core/library/{library,text-rules,rule-proposals,downloads,source-check}.ts`, `docs/thiet-ke-he-thong.md`

**Interfaces:**
- Produces: `normalizeStoredText(text: string): string` xuất từ `./stored-text`.

- [ ] **Step 1: Dời hàm.** Chuyển `normalizeStoredText` cùng chú thích từ `library.ts` sang `stored-text.ts`. File mới không import gì. Giữ nguyên ký tự BOM trong `startsWith`: sau khi dời, `grep -c $'\xEF\xBB\xBF' src/core/library/stored-text.ts` in `1`.
- [ ] **Step 2: Đổi import** ở năm module trên. Bốn module ngoài `library.ts` chỉ còn `import type { Library } from "./library"`.
- [ ] **Step 3: Kiểm hướng import.** `grep -n 'from "./library"' src/core/library/text-rules.ts` chỉ in một dòng, bắt đầu bằng `import type`.
- [ ] **Step 4: Tài liệu.** Thêm vào bảng module có dòng `core/library/naming.ts` của `docs/thiet-ke-he-thong.md`:

  `| core/library/stored-text.ts | normalizeStoredText: bỏ BOM, đổi \r\n thành \n; dùng ở mọi nơi đọc hoặc nhận văn bản chương |` (tên file, tên hàm và ký tự đặt trong dấu backtick như các dòng khác).
- [ ] **Step 5: Chạy** `npm run typecheck && npx vitest run src/core/library src/boundaries`. Mong đợi: tất cả qua.
- [ ] **Step 6: Commit** `refactor(library): tách normalizeStoredText khỏi library.ts`.

### Task 2: `chapter-fetch.ts`

**Files:**
- Create: `src/core/library/chapter-fetch.ts`
- Modify: `src/core/library/{downloads,source-check,index}.ts`, `src/renderer/src/{StoryScreen.tsx,view.ts}`, `docs/thiet-ke-he-thong.md`, `AGENTS.md`
- Test (chỉ dòng import): `src/core/library/{downloads,source-check,sourced}.test.ts`

**Interfaces:**
- Consumes: `normalizeStoredText` từ `./stored-text`.
- Produces, từ `./chapter-fetch`:

```ts
export type CheckSummary = /* nguyên văn từ source-check.ts */;
export type SyncSummary = /* nguyên văn từ source-check.ts */;
export type DownloadEvent = /* nguyên văn từ downloads.ts */;
export type FetchOptions = { signal: AbortSignal; onEvent: (e: DownloadEvent) => void };
export type DrainMemo = { streak: number | null; transient: number };
export const LOCKED_STREAK = 5;
export const TRANSIENT_STREAK = 5;
export const MIN_CHAPTER_CHARS = 300;
export function acceptChapterText(text: string): string | null;
export const storyExists: (lib: Library, id: number) => boolean;
export const isStop: (e: unknown) => boolean;
export async function drainPending(lib: Library, source: Source, story: { storyId: number; slug: string }, ctx: SourceCtx, o: FetchOptions, memo?: DrainMemo): Promise<"done" | "stopped">;
```

- [ ] **Step 1: Dời code.** Chuyển các tên trên và `lockedBefore` (không xuất) sang `chapter-fetch.ts`. Chú thích dài hiện nằm trên `DrainMemo` mô tả `drainPending`, nên đặt lại ngay trên hàm đó. Module chỉ `import type` từ `./library`.
- [ ] **Step 2: Nối lại hai module cũ.** Trong `downloads.ts`: `export type RunOptions = FetchOptions & { sources: Source[]; http: PoliteClient; enabled: (sourceId: string) => boolean }`. Trong `source-check.ts`: `checkStory` và `syncStory` nhận `o: FetchOptions` thay cho `Pick<RunOptions, "signal" | "onEvent">`. Xoá import thừa.
- [ ] **Step 3: Đổi nơi dùng.**
  - `index.ts`: `acceptChapterText`, `LOCKED_STREAK`, `MIN_CHAPTER_CHARS`, `DownloadEvent`, `CheckSummary`, `SyncSummary` xuất từ `./chapter-fetch`; `runDownloads`, `saveFromSource` từ `./downloads`; `checkStory` từ `./source-check`.
  - `StoryScreen.tsx` và `view.ts`: đổi đường dẫn trong `import("…")` kiểu sang `../../core/library/chapter-fetch`.
  - Ba file test: các tên đã dời lấy từ `./chapter-fetch`.
- [ ] **Step 4: Kiểm.**
  - `npm run typecheck && npx vitest run src/core/library src/main src/renderer src/boundaries`: tất cả qua.
  - `grep -nE 'from "\./(downloads|source-check)"' src/core/library/chapter-fetch.ts` và `grep -n 'from "./downloads"' src/core/library/source-check.ts`: không in gì.
- [ ] **Step 5: Build và e2e.** `npm run build:e2e-tools && npm run build:app`, rồi chạy bằng `N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/<tên>.mjs` với `discover`, `discover-truyenhh`, `discover-metruyenchu`, `source-check`. Mong đợi: bốn flow thoát mã 0.
- [ ] **Step 6: Tài liệu.** `docs/thiet-ke-he-thong.md`: thêm dòng `core/library/chapter-fetch.ts` vào bảng có `core/library/source-check.ts`, vai trò: "Tải từng chương còn `chua-tai` của một truyện (`drainPending`), đếm chuỗi chương khoá và chuỗi mất kết nối, điều kiện nhận văn bản (`acceptChapterText`), kiểu sự kiện tải; `downloads.ts` và `source-check.ts` cùng dùng, không import ngược lại". `AGENTS.md`, mục "Sync with the source": thêm câu "`core/library/chapter-fetch.ts` holds what `downloads.ts` and `source-check.ts` share (`drainPending`, the streak limits, `DownloadEvent`); it never imports either of them."
- [ ] **Step 7: Commit** `refactor(library): tách chapter-fetch, bỏ vòng downloads và source-check`.

### Task 3: Ba test chờ đúng sự kiện

**Files:**
- Test: `src/core/library/jobs.test.ts` ("two runs at once: the second gets Busy"), `src/main/controller.test.ts` ("cancelAi stops a cover call that is still running"; "proposals: cancelAi during a call is 'Đã huỷ.' and nothing of that call is saved")

- [ ] **Step 1: Test `Busy`.** Thay `delayMs: 300` và lượt chờ 100 ms bằng cổng quanh `synthesize`:

```ts
    await story(1);
    let started!: () => void, open!: () => void;
    const called = new Promise<void>((r) => (started = r));
    const gate = new Promise<void>((r) => (open = r));
    const fake = new FakeProvider();
    const synthesize = fake.synthesize.bind(fake);
    fake.synthesize = async (...a) => (started(), await gate, synthesize(...a));
    const first = run(c.lib, fake);
    try {
      await called; // the first run holds the lock and is in the middle of a chapter
      const other = (await import("./library")).openLibrary(c.lib.root, c.lib.opts);
      try {
        await expect(runQueue(other, { provider: new FakeProvider(), tools: { ffmpeg: "x", ffprobe: "x" } })).rejects.toBeInstanceOf(Busy);
      } finally {
        other.close();
      }
    } finally {
      open();
      await first.catch(() => {});
    }
    expect((await first).summary.done).toBe(1);
```

- [ ] **Step 2: Test huỷ tạo ảnh.** Thêm biến `imageCalls` cấp file, đặt về 0 trong `beforeEach` cạnh `imageGate`, tăng lên ở đầu hàm `images` của `FakeImageProvider`. Thay lượt chờ 20 ms bằng `await vi.waitFor(() => expect(imageCalls).toBe(1), { timeout: 5000 })`. Đặt lượt chờ và `cancelAi` trong `try`, `open()` trong `finally`. Phép so sánh giữ nguyên.
- [ ] **Step 3: Test huỷ đề xuất.** Đếm lượt gọi bằng biến cục bộ tăng ở đầu hàm đưa cho `setText`, rồi chờ và mở cổng như Step 2.
- [ ] **Step 4: Chứng minh test bắt được lỗi.** Tạm phá từng chỗ, chạy, rồi hoàn lại bằng `git checkout -- <file>`:
  - `src/main/api.ts`, `cancelAi`: bỏ lời gọi `.abort()`. `npx vitest run src/main/controller.test.ts -t cancelAi`: hai test ở Step 2 và 3 đỏ, không treo.
  - `src/core/library/worker.ts`, khối `// ---- lock ----`: bỏ `throw new Busy(...)`. `npx vitest run src/core/library/jobs.test.ts -t "two runs at once"`: đỏ, không treo.
- [ ] **Step 5: Chạy lại khi code nguyên vẹn.** `git diff --stat` chỉ có hai file test; `npx vitest run src/main/controller.test.ts src/core/library/jobs.test.ts` qua 3 lần liên tiếp.
- [ ] **Step 6: Commit** `test: chờ provider được gọi thay vì chờ một khoảng thời gian`.

### Task 4: File allow, tài liệu và kiểm toàn bộ

**Files:**
- Create: `.deslop-please.allow`
- Modify: `AGENTS.md`

- [ ] **Step 1: Cài công cụ ngoài repo.** Lấy `install.sh` từ tag `v0.3.0` của `deterministic-machines/deslop-please`, chạy với `DESLOP_PLEASE_VERSION=0.3.0` và `DESLOP_PLEASE_INSTALL_DIR` là một thư mục tạm.
- [ ] **Step 2: Xem kết quả trước khi ghi.** `deslop-please --lang ts --ignore wide-directory`: không còn `module-cycle` của `downloads` và `source-check`, và không có lỗi nào chưa có trong bản chạy trên `main`. Có lỗi mới thì dừng và tìm nguyên nhân, không ghi vào file allow.
- [ ] **Step 3: Tạo file.** `deslop-please --lang ts --ignore wide-directory --update-allow .deslop-please.allow`. `grep -vc '^#' .deslop-please.allow` in `27`.
- [ ] **Step 4: Kiểm.** `deslop-please --lang ts --ignore wide-directory --allow .deslop-please.allow` thoát mã 0.
- [ ] **Step 5: `AGENTS.md`.** Thêm vào cuối mục "Validation":

```markdown
Optional structure check, not in CI: `deslop-please --lang ts --ignore wide-directory --allow .deslop-please.allow`
([deslop-please](https://github.com/deterministic-machines/deslop-please) 0.3.0). `.deslop-please.allow` holds the
findings accepted on 2026-12-30 (spec `docs/superpowers/specs/2026-12-30-deslop-chon-loc-design.md`). For a new finding,
look for the cause first; add it to the file only when the user agrees. `time-in-test` is recorded per file, so a new
sleep in a test file already listed is not reported.
```

- [ ] **Step 6: Kiểm toàn bộ.** `N2A_OUT_DIR=$(mktemp -d) npm run check` qua.
- [ ] **Step 7: Commit** `chore: file allow của deslop-please và cách chạy`.
