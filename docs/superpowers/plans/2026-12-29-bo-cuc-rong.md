# Bố cục rộng và màn hình so sánh bản đọc Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App dùng hết chiều ngang, menu rộng 15% và ẩn được, ngăn đọc co giãn, màn hình so sánh cho biết đoạn nào đổi, vì sao và ai đổi.

**Architecture:** Bề rộng tính bằng biến CSS và media query; React chỉ giữ trạng thái menu. Màn hình so sánh thành một trang trong `StoryScreen`, vẫn dùng CodeMirror `MergeView`. Lý do thay đổi do hai module thuần tính ra, rồi vẽ bằng decoration.

**Tech Stack:** TypeScript, React, CodeMirror 6 (`@codemirror/merge` 6.13), vitest, playwright-core. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-bo-cuc-rong-design.md`. Hình mẫu: `docs/superpowers/specs/2026-12-29-bo-cuc-rong-mockup.html`; spec thắng khi hai bên khác nhau.

## Global Constraints

- Làm trên nhánh `bo-cuc-rong`. Không sửa gì trong `.github/workflows/`.
- Menu: `max(200px, 15vw)`. Tự ẩn khi cửa sổ < 1000px, ở màn hình so sánh là < 1200px.
- Ngăn đọc: 40% phần còn lại sau menu, từ 460 đến 900px. Phần còn lại < 1000px thì ngăn phủ lên trang. Chữ tối đa 720px.
- `autoSpeech`, `mergeSpeech`, `CHUNKER_VERSION`, schema, IPC và cách lưu bản đọc không đổi.
- `src/core/text/*` không import `node:*`. Không nới CSP; CSS của trình soạn thảo nằm trong shadow root.
- Không đặt `transform`, `contain` hay `container-type` lên phần tử bọc `.modal` hoặc `.drawer`.
- Không emoji trong `*.tsx` (`style-guard.test.ts`); icon từ `lucide-react`. Nút chỉ có icon phải có `aria-label`.
- Chữ cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.
- E2e cần `npm run build:app && npm run build:e2e-tools` trước, và chạy bằng `xvfb-run -a node scripts/e2e/flows/<tên>.mjs`.

## Review Focus

1. Bản cập nhật tải xong khi đang so sánh và có chữ chưa lưu: app không tự khởi động lại (Task 4).
2. Bấm mục menu, ☰ hoặc job trong hàng chờ khi bản đọc chưa lưu: hỏi trước, chọn ở lại thì chữ còn nguyên (Task 4).
3. Chương lưu bằng một dấu xuống dòng, không có dòng trống: hai cột vẫn thẳng, chú thích không đè lên chữ (Task 5).
4. Quy tắc cắt mất cả dòng đầu hoặc dòng cuối chương: chú thích vẫn hiện, không văng lỗi (Task 1, Task 5).
5. Kéo cửa sổ từ rộng sang hẹp rồi rộng lại khi người dùng đã tự ẩn, hoặc chưa ẩn, menu: trở về đúng lựa chọn của họ (Task 2).

---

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

### Task 2: Khung app, menu và chiều rộng trang

**Files:**
- Create: `src/renderer/src/menu.tsx`, `scripts/e2e/flows/layout.mjs`
- Modify: `src/renderer/src/view.ts`, `view.test.ts`, `App.tsx`, `Sidebar.tsx`, `kit.tsx`, `LibraryScreen.tsx`, `StoryScreen.tsx`, `styles.css`, `scripts/e2e/lib/harness.mjs`, `scripts/e2e/app.mjs`, `scripts/e2e/flows/run-all.mjs`

**Interfaces — Produces:**

```ts
// view.ts
export type MenuMode = "docked" | "hidden" | "over";
export function menuMode(p: { narrow: boolean; userHidden: boolean; popped: boolean }): MenuMode;
// menu.tsx
export function MenuProvider({ children }: { children: ReactNode }): ReactNode;   // renders .app and sets its mode class
export function useMenu(): { mode: MenuMode; toggle(): void; close(): void };
export function useNarrowLimit(px: number): void;  // while mounted; default limit is 1000
export function MenuToggle(): ReactNode;           // the "Hiện menu" button; null while docked
```

`.app` có class `menu-hidden` hoặc `menu-over` khi không `docked`. Biến CSS trên `.app`: `--menu` = `max(200px, 15vw)` khi `docked`, ngược lại `0px`.

- [ ] **Step 1: Test hỏng cho `menuMode`**: `narrow: false` → `userHidden ? "hidden" : "docked"`, bất kể `popped`; `narrow: true` → `popped ? "over" : "hidden"`, bất kể `userHidden`. Đủ 8 tổ hợp.
- [ ] **Step 2: Làm `menuMode`**, `npx vitest run src/renderer/src/view.test.ts` PASS.
- [ ] **Step 3: Viết `flows/layout.mjs`** và thêm `"layout"` vào `run-all.mjs`. Đổi cỡ bằng `page.setViewportSize({ width, height: 900 })` để không phụ thuộc màn hình ảo, và kiểm `innerWidth` đúng trước khi đo; nếu Electron không nhận thì dùng CDP `Emulation.setDeviceMetricsOverride`. Kiểm:
  - Bề rộng menu (sai số 1px): 2560 → 384, 1920 → 288, 1366 → 205, 1100 → 200; 960 → menu không hiện.
  - Ở mỗi cỡ, trên Thư viện, Discover, Job, Tài nguyên, Cài đặt và trang truyện: `main` rộng bằng `innerWidth` trừ menu, không cuộn ngang.
  - 960: nút "Hiện menu" có ở cả sáu màn hình. Bấm thì menu phủ lên, `main` không đổi bề rộng. Esc, bấm lớp mờ, và chọn một mục đều đóng menu; Esc trả tiêu điểm về nút.
  - 1366: "Ẩn menu" → `main` rộng 1366. Về 960 rồi lại 1366 → vẫn ẩn. "Hiện menu", về 960 rồi 1366 → vẫn hiện.
  - Ẩn menu, `h.relaunch()`, đặt 1366 → vẫn ẩn.
  - Không có `pageerror`.
- [ ] **Step 4: Chạy, thấy hỏng** ở bề rộng menu 2560.
- [ ] **Step 5: Làm `menu.tsx`, `Sidebar` và CSS.**
  - `narrow` lấy từ `matchMedia("(max-width: <limit - 1>px)")`. Hết `narrow` thì `popped` về `false`.
  - Lưu lựa chọn vào `localStorage["n2a.menu-hidden"]` (`"1"`/`"0"`), bọc `try/catch`. Chỉ `toggle` khi không `narrow` mới ghi.
  - `Sidebar` thêm nút "Ẩn menu" (`ChevronsLeft`) cạnh logo. Khi `over`: `position: fixed`, rộng `max(200px, 15vw)`, có lớp mờ `.menu-shade`, đăng ký `useLayer`, chuyển tiêu điểm vào menu. Khi `hidden`: không nằm trong thứ tự Tab.
  - `MenuToggle` (`Menu` của lucide, tên "Hiện menu") đặt trước `h1` trong `PageHead` (`kit.tsx`), `LibraryScreen`, đầu truyện và cả trạng thái lỗi hoặc đang tải của `StoryScreen`. Có chấm khi `queueView(...).tone` là `run` hoặc `warn`; khi đó tên nút là "Hiện menu, hàng chờ đang chạy" hoặc "Hiện menu, hàng chờ bị dừng".
  - Màn hình `Setup` không dùng `MenuProvider`.
- [ ] **Step 6: Bỏ `max-width: 1100px` và `margin: 0 auto` của `main`.** Đoạn chữ giải thích và ô nhập một dòng tối đa 720px. `main.setup` giữ nguyên hình dáng hiện nay.
- [ ] **Step 7: Sửa helper `nav`** trong `harness.mjs` và chỗ dùng tương đương trong `app.mjs`: menu không hiện thì bấm "Hiện menu" trước.
- [ ] **Step 8: Kiểm** `npm run typecheck && npm test`, build, rồi `layout`, `paging`, `discover` và `xvfb-run -a npm run test:e2e:app`: đều OK.
- [ ] **Step 9: Commit** `feat(ui): menu rộng 15% ẩn được, trang trải hết chiều ngang`

---

### Task 3: Trang truyện và ngăn đọc

**Files:**
- Modify: `src/renderer/src/styles.css`, `StoryScreen.tsx`, `ChapterDrawer.tsx`, `kit.tsx`, `main.tsx`, `view.ts`, `view.test.ts`, `scripts/e2e/flows/layout.mjs`, và các flow dựa vào chữ hoặc cấu trúc dòng

**Interfaces — Consumes:** `--menu`, class `menu-hidden` / `menu-over` (Task 2). **Produces:** biến `--drawer`; `statusOf(...)` trả `ChapterStatusView`, không còn `null`.

- [ ] **Step 1: Sửa test `statusOf`** trước: chương có chữ, không audio, không job → `{ tone: "none", text: "Chưa có audio" }`. `co-audio` → `text: "Có audio"`, kèm `durationS` thì vẫn vậy; thêm `chapterLength(c): string | null` trả `"12:35"` cho `754.6` khi trạng thái là `co-audio` hoặc `lech`, còn lại `null`. `co-audio` và `gone` → `"Có audio · Không còn ở nguồn"`. Chạy, thấy hỏng, rồi làm. Ngăn đọc vẫn hiện `Có audio · 12:35`.
- [ ] **Step 2: Thêm vào `layout.mjs`** (chạy, thấy hỏng). Mở chương 1, sai số 1px:

| Cửa sổ | `.drawer` | `main` |
|---|---|---|
| 2560 | 870 | 1306 |
| 1920 | 653 | 979 |
| 1366 | 464 | 697 |
| 1100 | 460 | 900, ngăn phủ lên |
| 1000, đã bấm "Ẩn menu" | 460 | 540 |
| 960 | 460 | 960, ngăn phủ lên |

  Thêm: `.drawer-text` rộng nhất 720px; ở 1000px tên chương rộng ít nhất 120px; ở 1100px vẫn bấm được chương 2 bên cạnh ngăn; ngăn chi tiết ở Discover có cùng bề rộng (thêm vào `discover.mjs`, chỉ cỡ 1920); `.update-banner` không bị ngăn che ở 1100px.
- [ ] **Step 3: Làm CSS.** `--drawer: clamp(460px, calc((100vw - var(--menu)) * .4), 900px)`. Ngăn đẩy trang bằng `margin-right: var(--drawer)`; khi phủ thì không đẩy: menu `docked` và cửa sổ ≤ 1199px, hoặc menu ẩn và cửa sổ ≤ 999px. Dải cập nhật luôn chừa `--drawer`. Nội dung ngăn tối đa 720px, căn giữa.
- [ ] **Step 4: Danh sách chương.** Tiêu đề cột: `#`, `Tên chương`, `Trạng thái`, `Dài`. Đầu và dòng dùng chung một mẫu cột, thẳng nhau kể cả khi có thanh cuộn (`scrollbar-gutter: stable`). Trạng thái cố định 170px, các nút thử lại nằm trong cột này và được xuống hàng. Nút sửa, xoá, kéo hiện đè ở mép phải khi rê chuột hoặc có tiêu điểm, không chiếm cột riêng. Bỏ số "1–50 / 100" ở đầu bảng, vì chân bảng đã có.
- [ ] **Step 5: Gộp dòng trạng thái đầu truyện:** `Đang tải mục lục 1/104 … · 4 chương lỗi [Thử lại]`. Tên truy cập của nút vẫn là "Thử lại các chương lỗi". Thiếu phần nào thì bỏ phần đó và dấu `·`.
- [ ] **Step 6: Dòng vừa xem.** Đóng ngăn thì dòng đó có class `last` (nền `--accent` 8%), theo id chương; mở chương khác thì bỏ. Ghi cách nhập gần nhất vào `document.documentElement.dataset.input` (`"mouse"` khi `pointerdown`, `"key"` khi `keydown`, đặt trong `main.tsx`); với `"mouse"` thì `.chapters .title:focus-visible` không có viền. Kiểm trong `layout.mjs`: đóng bằng chuột → có `last`, không viền; mở và đóng bằng Enter, Esc → có viền.
- [ ] **Step 7: Kiểm** `npm run typecheck && npm test`, build, rồi `layout`, `paging`, `discover`, `discover-truyenhh`, `source-check`, `clean`, `cache`, `update` và `test:e2e:app`: đều OK.
- [ ] **Step 8: Commit** `feat(ui): ngăn đọc co giãn, danh sách có cột trạng thái và độ dài`

---

### Task 4: Màn hình so sánh thành một trang

**Files:**
- Modify: `src/renderer/src/SpeechEditor.tsx`, `StoryScreen.tsx`, `ChapterDrawer.tsx`, `UpdateBanner.tsx`, `ui.tsx` (bỏ `full` của `Modal`), `styles.css`, `scripts/e2e/flows/speech.mjs`, `clean.mjs`, `update.mjs`

**Interfaces:**
- Consumes: `useNarrowLimit(1200)`, `MenuToggle` (Task 2).
- Produces: `SpeechEditor` là `<main className="compare" aria-label="So sánh và sửa bản đọc" data-holds-text>`, nhận `{ chapterId, position, title, hasAudio, onClose }`. `ChapterDrawer` nhận `chapterId?: number` (ghim chương lúc mở) và `onCompare(c: { id; position; title; hasAudio })`.

- [ ] **Step 1: Sửa e2e trước.** Trong `speech.mjs` và `clean.mjs`, tìm màn hình bằng `getByRole("main", { name: "So sánh và sửa bản đọc" })`. Thêm vào `speech.mjs`:
  - Truyện có 60 chương, trang 2, lọc "Chưa có audio", chọn hai chương, cuộn danh sách. Mở so sánh rồi ←: trang, bộ lọc, hai ô chọn, vị trí cuộn và ngăn của đúng chương còn nguyên.
  - Sửa một chữ, bấm "Thư viện" → hộp "Xác nhận"; Huỷ → vẫn ở lại, chữ còn. Làm lại với nút Huỷ và với Esc.
  - Ở 1366px menu còn hiện; ở 1100px menu ẩn, có "Hiện menu"; mở menu rồi Esc chỉ đóng menu.
  - Không còn phần tử `.drawer` hay danh sách chương nào nhận Tab.

  Trong `update.mjs`: mở so sánh, sửa một chữ, đẩy `ready` → `installUpdate` **không** được gọi; bấm "Khởi động lại để cập nhật" → hỏi trước.
- [ ] **Step 2: Chạy ba flow, thấy hỏng.**
- [ ] **Step 3: Làm.** `StoryScreen` giữ `compare` trong state; khi có thì đóng ngăn, ẩn `main` của truyện bằng `hidden` và hiện `SpeechEditor` bên cạnh. Ẩn làm mất vị trí cuộn, nên lưu và đặt lại `.chapters-body.scrollTop`. Đóng thì mở lại ngăn đúng chương theo id. `SpeechEditor` dùng `useLayer`, Esc, `useCloseGuard` và `useLeaveGuard`.
- [ ] **Step 4: Bố cục.** Hàng 1: `MenuToggle`, ← ("Quay lại chương"), `Chương 1: <tên>`, câu "Lưu sẽ làm audio hiện có thành “lệch”." khi cần, Huỷ, Lưu. Hàng 2: các nút hiện có và "Bỏ hết sửa tay". Phần soạn thảo chiếm hết chỗ còn lại. Khi lỗi vẫn có hàng 1.
- [ ] **Step 5: `UpdateBanner`** không tự cài khi có `[role="dialog"], [data-holds-text]`.
- [ ] **Step 6: Kiểm** `npm run typecheck && npm test`, build, `speech`, `clean`, `update`, `layout`: đều OK.
- [ ] **Step 7: Commit** `feat(ui): so sánh bản đọc thành một trang cạnh menu`

---

### Task 5: Chú thích, màu, xung đột tại chỗ và gập đoạn

**Files:**
- Create: `src/renderer/src/speech-notes.ts`, `speech-notes.test.ts`
- Modify: `src/renderer/src/speech-merge.ts`, `SpeechEditor.tsx`, `styles.css`, `scripts/e2e/flows/speech.mjs`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`

**Interfaces:**
- Consumes: `traceSpeech`, `SpeechTrace`, `Reason`, `handEdits`, `undoHandEdit`, `HandEdit` (Task 1).
- Produces:

```ts
// speech-notes.ts — pure
export const REASON_TEXT: Record<Reason, string>;
export type SpeechNote =
  | { kind: "auto"; line: number; text: string }                    // below mine[line]
  | { kind: "hand"; line: number; edit: HandEdit }                  // below mine[line], the edit's last line
  | { kind: "cut"; before: number; text: string; edit?: HandEdit }; // in front of mine[before]; mine.length = the end
export function speechNotes(trace: SpeechTrace, mine: string[]): SpeechNote[];
// speech-merge.ts
export type SpeechStatus = { differences: number; auto: number; edits: number; conflicts: SpeechConflict[]; dirty: boolean };
// SpeechMerge gains:  onlyChanges(on: boolean): void;  showConflict(): void;
```

`REASON_TEXT`: `cat` "Cắt dòng rác", `che` "Khôi phục từ bị che", `thay` "Thay từ theo quy tắc", `cham` "Bỏ dòng chỉ có dấu chấm", `noi-dong` "Nối dòng bị ngắt giữa câu", `noi-hai-cham` "Nối câu sau dấu hai chấm", `ket-cau` "Thêm dấu chấm cuối câu", `khac` "App tự chuẩn hoá". Nhiều lý do nối bằng ` · `.

- [ ] **Step 1: Test hỏng cho `speechNotes`** (trace viết tay, `base` = `trace.lines` lấy `text`):
  - Không sửa tay: dòng có lý do cho một `auto`, `dropped` cho một `cut` với chữ `"Không đọc đoạn này · Bỏ dòng chỉ có dấu chấm"`; `count: 3` → `"Không đọc 3 đoạn này · …"`.
  - Dòng sửa tay chỉ có `hand`, không có `auto`, dù dòng tự động có lý do.
  - Người dùng xoá một dòng → `cut` `"Không đọc đoạn này · Sửa tay"` có `edit`, `before` đúng vị trí trong `mine`.
  - Có dòng thêm và bớt phía trước thì `line` và `before` theo chỉ số của `mine`; đoạn bị bỏ ở cuối → `before === mine.length`.
  - Một dòng tách thành hai → một `hand` ở dòng thứ hai.
- [ ] **Step 2: Làm `speechNotes`**, test PASS.
- [ ] **Step 3: Sửa và thêm e2e trong `speech.mjs`** (chạy, thấy hỏng). Trạng thái viết là `N tự chuẩn hoá · M sửa tay`, thêm ` · K chỗ cần chọn` khi có xung đột. Với `TEXT` hiện có, lúc mở là `4 tự chuẩn hoá · 0 sửa tay`. Thêm:
  - Bốn chú thích đúng chữ. Phép đo `aligned()` hiện có phải không lệch: lúc mở, khi có chú thích sửa tay, khi có khung xung đột, khi gập đoạn, và ở cả bề rộng 1100 lẫn 2560.
  - Chú thích không đè lên chữ: hình chữ nhật của nó không cắt dòng nào có chữ ở cột phải quá 3px.
  - Chạy lại phần mở màn hình với một chương nối bằng `\n` thay cho `\n\n`, có `...` ở giữa và ở cuối.
  - Sửa một dòng rồi "Về bản tự động" → `0 sửa tay`; Ctrl+Z trong cột phải → `1 sửa tay`. Xoá một dòng bên phải → có "Không đọc đoạn này · Sửa tay" và nút "Lấy lại".
  - Khung xung đột nằm ngay dưới đoạn liên quan; bấm "1 chỗ cần chọn" thì khung nằm trong tầm nhìn; cả hai nút đều cho đúng nội dung.
  - "Chỉ hiện chỗ khác" → có "N dòng giống nhau", mọi chú thích vẫn còn khi cuộn hết; bấm vào thì mở ra; tắt thì hiện lại đủ.
  - Văn bản lưu ra không chứa chữ nào của chú thích.
- [ ] **Step 4: Vẽ chú thích** bằng một `StateField` decoration ở trình soạn thảo bên phải, tính lại trong `report()`. Đổi chỉ số `mine` sang dòng của tài liệu, vì `speechLines` bỏ dòng trống. Cách đặt dưới đây đã đo là thẳng hàng:
  - `auto`, `hand`, xung đột: widget khối, `side: 1`, ở cuối dòng.
  - `cut` khi vị trí nằm trong một chunk có nội dung bên phải (`fromB < toB`): widget khối, `side: -1` ở đầu dòng `before` (cuối tài liệu: `side: 1`).
  - `cut` khi chunk rỗng bên phải (`fromB === toB`): widget nội dòng ở đầu dòng `before`, bên trong là phần tử `position: absolute; bottom: 100%; white-space: nowrap` (`.cm-line` là `position: relative`), không chiếm chiều cao. Ở cuối tài liệu thì `top: 100%` tại dòng cuối.
  - Mọi widget có `estimatedHeight` gần đúng, `eq` theo nội dung, và gọi `settle()` sau khi đổi. Nút trong widget dùng được bằng bàn phím.
  - Một chunk nhiều đoạn có thể lệch **bên trong** chunk như hiện nay; `aligned()` chỉ đo dòng giống nhau.
- [ ] **Step 5: Màu.** Cột trái: không nền, từ đổi có nền xám. Cột phải: dòng tự chuẩn hoá nền `#7c8cff` 8%, từ đổi 25%, chữ chú thích `#a9b8ff`; dòng sửa tay nền `--warn` 8%, vạch trái 3px `--warn`, từ đổi 25%, chú thích "Sửa tay" màu `--warn`. Bỏ đỏ và xanh lá. Vùng bù không còn gạch chéo.
- [ ] **Step 6: Nút.** "Về bản tự động" và "Lấy lại" gọi `undoHandEdit` rồi `setRight`, để vào lịch sử hoàn tác. Khung xung đột giữ nguyên câu chữ và hai nút hiện nay, thay cho danh sách ở cuối. "Chỉ hiện chỗ khác" (`aria-pressed`) gọi `reconfigure({ collapseUnchanged: { margin: 1, minSize: 2 } })`, tắt thì truyền `undefined`; dịch bằng `EditorState.phrases.of({ "$ unchanged lines": "$ dòng giống nhau" })` ở cả hai cột.
- [ ] **Step 7: Tài liệu.** `AGENTS.md`: mục App UI (menu, `--menu`, `--drawer`, ngưỡng) và mục Reading (`explain.ts`, `speech-notes.ts`, `data-holds-text`). `nghiep-vu.md`: phần "Sửa bản đọc bằng tay". `thiet-ke-he-thong.md`: bản đồ module. `ROADMAP.md`: nhật ký 2026-12-29 và liên kết spec.
- [ ] **Step 8: Kiểm toàn bộ:** `npm run check`, `xvfb-run -a npm run test:e2e:app`, `xvfb-run -a npm run test:e2e:flows`: đều OK.
- [ ] **Step 9: Commit** `feat(ui): chú thích lý do, xung đột tại chỗ và gập đoạn ở màn hình so sánh`
