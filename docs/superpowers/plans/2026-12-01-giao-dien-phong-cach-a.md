# Giao diện phong cách A — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Làm lại toàn bộ giao diện renderer của app n2a theo phong cách A "Đêm đọc truyện" (tối, chàm + cam), có thanh bên, ô hàng chờ, lưới thẻ 16:9, job hai cột, icon SVG và font Be Vietnam Pro đóng gói.

**Architecture:** Viết lại `styles.css` thành bộ token + lớp dùng chung. Thêm một module thuần `view.ts` (không React, có test vitest) để tính chữ/tông màu/tỉ lệ cho nhãn trạng thái, ô hàng chờ, thẻ truyện và job. Các `*Screen.tsx` chỉ đổi markup, gọi `view.ts` và `lucide-react`. Logic, IPC, `core`, `preload` không đổi. `main` chỉ đổi phần giao diện cửa sổ.

**Tech Stack:** React 19, electron-vite, CSS thuần, `lucide-react`, `@fontsource/be-vietnam-pro`, vitest (env node), Playwright (e2e Electron).

**Spec:** `docs/superpowers/specs/2026-12-01-giao-dien-phong-cach-a-design.md` (mockup: `docs/superpowers/specs/2026-12-01-giao-dien-phong-cach-a-mockup.html`, mở bằng trình duyệt — nguồn tham chiếu trực quan cho mọi task giao diện).

## Global Constraints

- Mọi chữ trên UI bằng tiếng Việt. Giữ nguyên chữ của các nút hiện có, trừ dấu "+" ở đầu "+ Truyện" / "+ Thêm chương .txt" được thay bằng icon `Plus` (chữ còn lại: "Truyện", "Thêm chương .txt").
- Chỉ giao diện tối: `color-scheme: dark`, không có `@media (prefers-color-scheme…)`.
- Màu (spec §5.1): nền `#0F0F23`, thanh bên `#0B0B1C`, bề mặt `#17172F`, đang chọn `#1E1B4B`, đường kẻ `#26264A`, chữ `#E8E8F2`, tiêu đề `#FFFFFF`, chữ phụ `#9A9AB5`, nhấn `#F97316`, chữ trên nhấn `#1A0E05`, chữ nhấn `#FDBA74`, ok `#4ADE80`, lệch `#FBBF24`, lỗi `#F87171`, gradient đầu màn Truyện `#1E1B4B → #2A1A3A → #3A1E22`.
- Font Be Vietnam Pro 400/500/600/700 từ `@fontsource/be-vietnam-pro`, fallback `"Segoe UI", system-ui, sans-serif`. Không URL ngoài trong CSS/HTML.
- CSP trong `src/renderer/index.html` giữ nguyên từng ký tự.
- Không sửa `src/core`, `src/preload`, `src/shared`, `src/main/api.ts`, `src/main/controller.ts`. Ở `src/main/index.ts` chỉ đổi cấu hình cửa sổ (Task 1).
- Không còn emoji hay ký tự giả icon trong `src/renderer/src/*.tsx`: `← ≡ 🗑 ⚠ ✓ ✗ ⟳ ✕ ▶ ⏸ ●`.
- Giữ cho e2e: class `title` trên nút tiêu đề chương và `state <c.state>` trên nhãn video của chương, trong `ol.chapters`.
- Nút chỉ có icon phải có `aria-label`. Icon trang trí có `aria-hidden` (lucide mặc định đã có).
- Thumbnail luôn khung 16:9, `object-fit: cover`.
- `npm run check` xanh sau mỗi task. Commit kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Tiêu đề truyện/chương và thông báo lỗi rất dài (tiếng Việt, URL dài) phải xuống dòng hoặc cắt "…", không đẩy nút ra ngoài hay gây cuộn ngang — Task 8 kiểm tra không cuộn ngang ở cửa sổ tối thiểu.
2. Cửa sổ ở kích thước tối thiểu 960×600: thanh bên + lưới + job hai cột vẫn vừa — Task 8 đặt cửa sổ 960×600 và đo cuộn ngang ở cả ba màn.
3. Hàng chờ dừng vì dịch vụ đọc: câu dài trong ô thanh bên vẫn đọc được đủ và nút "Tiếp tục" còn bấm được — Task 2 test `queueView` trả đúng câu, Task 3 cho ô xuống dòng.
4. Người dùng chỉ dùng bàn phím: mọi nút icon có nhãn, focus nhìn thấy, Esc đóng hộp thoại — Task 8 kiểm tra không có nút rỗng thiếu `aria-label`.
5. App chạy offline / build Windows: font phải là Be Vietnam Pro chứ không rơi về font hệ thống — Task 1 test không có URL ngoài; Task 8 kiểm tra `document.fonts.check`.

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `src/renderer/src/styles.css` (viết lại) | Token, nền tảng, lớp dùng chung; mỗi màn thêm một khối có chú thích `/* ---- <màn> ---- */` |
| `src/renderer/src/view.ts` (mới) + `view.test.ts` | Hàm thuần: nhãn trạng thái, ô hàng chờ, thẻ truyện, job |
| `src/renderer/src/ui.tsx` | Thêm `Pill`, `Progress`, `ToneIcon`; restyle `Modal`, toast, confirm |
| `src/renderer/src/Sidebar.tsx` (mới, thay `StatusBar.tsx`) | Logo, điều hướng, ô hàng chờ |
| `src/renderer/src/App.tsx` | Khung hai cột |
| `LibraryScreen.tsx`, `StoryScreen.tsx`, `JobsScreen.tsx`, `SettingsScreen.tsx`, `Setup.tsx`, `StoryDialog.tsx` | Markup mới |
| `src/renderer/src/style-guard.test.ts` (mới) | Chặn URL ngoài, `prefers-color-scheme`, emoji/ký tự giả icon |
| `src/main/index.ts` | `nativeTheme.themeSource`, `backgroundColor`, `minWidth/minHeight` |
| `scripts/e2e/app.mjs` | Selector mới + kiểm tra Review Focus |

---

### Task 1: Nền tảng — phụ thuộc, token, lớp dùng chung, cửa sổ tối

**Files:**
- Modify: `package.json`, `package-lock.json`, `src/renderer/src/main.tsx`, `src/renderer/src/styles.css`, `src/main/index.ts:117-127`
- Create: `src/renderer/src/style-guard.test.ts`

**Interfaces:**
- Produces (lớp CSS mà mọi task sau dùng): `.btn` (mặc định = thường) với biến thể `button.primary`, `button.ghost`, `button.danger`, `button.icon`, `button.sm`, `button.link`; `.pill` + tông `.ok .warn .err .run .none`; `.chip`; `.progress > span` (+ `.progress.ok`); `.surface` (bề mặt bo 12px viền); `.muted`, `.grow`, `.error`, `.pre`, `.empty`; `.spin` (xoay, tắt khi `prefers-reduced-motion: reduce`). Mặc định mọi `button` có kiểu "thường" để màn chưa sửa vẫn dùng được.

- [ ] **Step 1: Cài phụ thuộc**

Run: `npm install -D lucide-react @fontsource/be-vietnam-pro`
Expected: cả hai vào `devDependencies` (renderer được bundle, như `react`). Nếu npm báo install script bị chặn thì chạy `npm install-scripts approve <pkg>`.

- [ ] **Step 2: Viết test chặn `style-guard.test.ts`**

```ts
// đọc styles.css, index.html và mọi *.tsx trong src/renderer/src (fs, đường dẫn từ import.meta.dirname)
test("styles.css không tải gì từ mạng và chỉ có giao diện tối", () => {
  expect(css).not.toMatch(/https?:\/\//);
  expect(css).not.toMatch(/@import\s+url/);
  expect(css).not.toMatch(/prefers-color-scheme/);
  expect(css).toMatch(/color-scheme:\s*dark/);
});
test("CSP của renderer giữ nguyên", () => {
  expect(html).toContain(`content="default-src 'self'; script-src 'self'; img-src 'self' data:"`);
});
```
(Test emoji thêm ở Task 7, khi mọi màn đã sạch.)

- [ ] **Step 3: Chạy test, thấy fail**

Run: `npx vitest run src/renderer/src/style-guard.test.ts`
Expected: FAIL ở `prefers-color-scheme` (styles.css hiện có media query sáng/tối).

- [ ] **Step 4: Viết lại phần nền của `styles.css`**

Token trên `:root` theo Global Constraints; `color-scheme: dark`; `body` nền `#0F0F23`, font Be Vietnam Pro 13.5px/1.5. Lớp dùng chung ở Interfaces theo spec §5.3: nút pill (`border-radius: 999px`), nút chính nền cam chữ `#1A0E05`, ô nhập nền `#0F0F23` viền `#26264A` bo 8px, focus `:focus-visible` = `outline: 2px solid #F97316; outline-offset: 2px`, ô nhập focus thêm `box-shadow: 0 0 0 3px rgb(249 115 22 / .2)`, pill nền = màu tông ~14%, chuyển màu 150ms. Giữ tạm các lớp cũ mà màn chưa sửa đang dùng (`.toolbar`, `.cards`, `.chapters`, `.panel`, `.field`, `.modal`, `.toasts`…) nhưng đổi sang token mới; task sau thay dần.

- [ ] **Step 5: Import font trong `main.tsx`**

`import "@fontsource/be-vietnam-pro/400.css"` và `500`, `600`, `700`, trước `./App`.

- [ ] **Step 6: Cửa sổ tối trong `src/main/index.ts`**

Thêm `nativeTheme` vào import từ `electron`; đặt `nativeTheme.themeSource = "dark"` trước khi tạo cửa sổ; thêm vào `new BrowserWindow({...})`: `backgroundColor: "#0F0F23"`, `minWidth: 960`, `minHeight: 600`. Không đổi gì khác.

- [ ] **Step 7: Chạy kiểm tra**

Run: `npx vitest run src/renderer/src/style-guard.test.ts && npm run typecheck && npm run build:app`
Expected: PASS; build tạo file font `.woff2` trong `dist/app/renderer/assets/`.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json src/renderer/src/main.tsx src/renderer/src/styles.css src/renderer/src/style-guard.test.ts src/main/index.ts
git commit -m "feat(app): nền giao diện tối phong cách A — token, font, icon, cửa sổ tối"
```

---

### Task 2: `view.ts` — hàm thuần cho nhãn, ô hàng chờ, thẻ truyện, job

**Files:**
- Create: `src/renderer/src/view.ts`, `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `REASON` từ `./ui` (nếu import `ui.tsx` kéo React vào test node thì chuyển `REASON`, `JOB_STATUS`, `ITEM_STATUS` sang `view.ts` và để `ui.tsx` re-export).
- Produces:
```ts
export type Tone = "ok" | "warn" | "err" | "run" | "none";
export type Badge = { tone: Tone; text: string };
export function videoBadge(c: { state: string; reasons: string[]; notes: string[] }): Badge;
export function jobBadge(j: { jobId: number; status: string; done: number; total: number; error: string | null } | null): Badge | null;
export function storyStats(chapters: { state: string; job: { status: string } | null }[]): { outdated: number; failed: number };
export function cardFacts(s: { slug: string; chapters: number; withVideo: number; outdated: number }, runningSlug: string | null): { ratio: number; full: boolean; running: boolean };
export const JOB_TONE: Record<string, Tone>;   // cho none, dang-chay run, tam-dung warn, xong ok, xong-co-loi err, da-huy none
export const ITEM_TONE: Record<string, Tone>;  // cho none, dang-lam run, xong ok, loi err, bo-qua warn
export function jobsHeadline(jobs: { status: string }[]): string;
export function jobCounts(j: { items: Record<string, number> }): { done: number; failed: number; total: number; ratio: number };
export type QueueStatus = Awaited<ReturnType<typeof import("./api").api.queueStatus>>;
export type QueueView = { tone: "run" | "idle" | "paused" | "warn"; title: string; detail: string | null; progress: string | null; ratio: number | null; jobId: number | null };
export function queueView(q: QueueStatus, nameOf: (slug: string) => string, clock: (ms: number) => string): QueueView;
export function nameLookup(stories: { slug: string; name: string }[] | undefined): (slug: string) => string; // không có → trả slug
```

- [ ] **Step 1: Viết test fail trong `view.test.ts`**

```ts
test("videoBadge", () => {
  expect(videoBadge({ state: "co-video", reasons: [], notes: [] })).toEqual({ tone: "ok", text: "Có video" });
  expect(videoBadge({ state: "lech", reasons: ["noi-dung", "nen"], notes: [] })).toEqual({ tone: "warn", text: "Lệch: nội dung, nền" });
  expect(videoBadge({ state: "mat-file", reasons: [], notes: ["x"] })).toEqual({ tone: "warn", text: "Mất file video (x)" });
  expect(videoBadge({ state: "chua-co", reasons: [], notes: [] })).toEqual({ tone: "none", text: "Chưa có video" });
});
test("jobBadge", () => {
  expect(jobBadge(null)).toBeNull();
  expect(jobBadge({ jobId: 8, status: "cho", done: 0, total: 0, error: null })).toEqual({ tone: "none", text: "Chờ ở job #8" });
  expect(jobBadge({ jobId: 7, status: "dang-lam", done: 12, total: 31, error: null })).toEqual({ tone: "run", text: "Job #7 · đoạn 12/31" });
  expect(jobBadge({ jobId: 6, status: "loi", done: 0, total: 0, error: "mất mạng" })).toEqual({ tone: "err", text: "Lỗi ở job #6: mất mạng" });
  expect(jobBadge({ jobId: 6, status: "loi", done: 0, total: 0, error: null })).toEqual({ tone: "err", text: "Lỗi ở job #6" });
});
test("storyStats đếm lệch (lech + mat-file) và lỗi", () => {
  expect(storyStats([{ state: "lech", job: null }, { state: "mat-file", job: null }, { state: "chua-co", job: { status: "loi" } }, { state: "co-video", job: { status: "cho" } }])).toEqual({ outdated: 2, failed: 1 });
});
test("cardFacts", () => {
  expect(cardFacts({ slug: "a", chapters: 58, withVideo: 42, outdated: 1 }, "a")).toEqual({ ratio: 42 / 58, full: false, running: true });
  expect(cardFacts({ slug: "b", chapters: 30, withVideo: 30, outdated: 0 }, null)).toEqual({ ratio: 1, full: true, running: false });
  expect(cardFacts({ slug: "c", chapters: 0, withVideo: 0, outdated: 0 }, "a")).toEqual({ ratio: 0, full: false, running: false });
});
test("jobsHeadline", () => {
  expect(jobsHeadline([{ status: "dang-chay" }, { status: "cho" }, { status: "xong" }])).toBe("1 đang chạy, 1 đang chờ");
  expect(jobsHeadline([{ status: "cho" }, { status: "cho" }])).toBe("2 đang chờ");
  expect(jobsHeadline([{ status: "xong" }])).toBe("");
});
test("jobCounts", () => {
  expect(jobCounts({ items: { xong: 9, loi: 1 } })).toEqual({ done: 9, failed: 1, total: 10, ratio: 0.9 });
  expect(jobCounts({ items: {} })).toEqual({ done: 0, failed: 0, total: 0, ratio: 0 });
});
const base = { paused: false, pauseReason: null, pendingJobs: 0, runner: null, current: null };
const names = nameLookup([{ slug: "kiem-lai", name: "Kiếm Lai" }]);
const clock = () => "14:02";
test("queueView", () => {
  expect(queueView({ ...base, paused: true, pauseReason: "edge" } as any, names, clock)).toMatchObject({ tone: "warn", title: "Hàng chờ đã dừng", detail: "Không gửi được tới dịch vụ đọc. Kiểm tra mạng rồi bấm Tiếp tục." });
  expect(queueView({ ...base, paused: true } as any, names, clock)).toMatchObject({ tone: "paused", title: "Hàng chờ đang tạm dừng", detail: null });
  const cur = { jobId: 7, story: "kiem-lai", chapter: "Chương 43", done: 12, total: 31 };
  expect(queueView({ ...base, current: cur } as any, names, clock)).toEqual({ tone: "run", title: "Đang chuyển thể", detail: "Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", ratio: 12 / 31, jobId: 7 });
  expect(queueView({ ...base, runner: { name: "cli", since: 0 }, current: null } as any, names, clock)).toMatchObject({ tone: "run", title: "CLI đang chuyển thể", detail: "từ 14:02", jobId: null });
  expect(queueView({ ...base, pendingJobs: 2 } as any, names, clock)).toMatchObject({ tone: "idle", title: "2 job đang chờ" });
  expect(queueView(base as any, names, clock)).toMatchObject({ tone: "idle", title: "Hàng chờ trống." });
  expect(nameLookup(undefined)("x")).toBe("x");
});
```
CLI có `current` → title "CLI đang chuyển thể", detail "từ 14:02 · Kiếm Lai · Chương 43", có progress/ratio như job; `jobId` lấy từ `current`. Khi `paused` thì bỏ qua `current` (giống `StatusBar` hiện tại).

- [ ] **Step 2: Chạy, thấy fail**

Run: `npx vitest run src/renderer/src/view.test.ts` — Expected: FAIL (module chưa có).

- [ ] **Step 3: Viết `view.ts` theo Interfaces**

Ghi chú: `notes` nối sau text `" (" + notes.join(", ") + ")"` cho mọi trạng thái video, như `videoLabel` hiện tại. `ratio` khi `total`/`chapters` = 0 là 0. `full` = `chapters > 0 && withVideo === chapters`.

- [ ] **Step 4: Chạy, thấy pass**

Run: `npx vitest run src/renderer/src/view.test.ts && npm run typecheck` — Expected: PASS.

- [ ] **Step 5: Commit** — `git add src/renderer/src/view.ts src/renderer/src/view.test.ts` (+ `ui.tsx` nếu dời hằng số) · `feat(app): hàm thuần cho nhãn trạng thái, hàng chờ, thẻ truyện, job`

---

### Task 3: Khung app — thanh bên, ô hàng chờ, toast, `Pill`/`Progress`

**Files:**
- Create: `src/renderer/src/Sidebar.tsx`
- Delete: `src/renderer/src/StatusBar.tsx`
- Modify: `src/renderer/src/App.tsx`, `src/renderer/src/ui.tsx`, `src/renderer/src/styles.css`

**Interfaces:**
- Consumes: `queueView`, `nameLookup`, `Tone`, `Badge` (Task 2); lớp CSS Task 1.
- Produces (trong `ui.tsx`):
  - `ToneIcon({ tone }: { tone: Tone })` — ok `Check`, warn `TriangleAlert`, err `CircleX`, run `LoaderCircle` (class `spin`), none `Clock`; cỡ 13px.
  - `Pill({ badge, className }: { badge: Badge; className?: string })` → `<span className={"pill " + tone + " " + className}>` + `ToneIcon` + text.
  - `Progress({ ratio, ok }: { ratio: number; ok?: boolean })` → `.progress` với `role="progressbar"`, `aria-valuenow` = phần trăm làm tròn.
  - `Sidebar({ tab, go, openJob }: { tab: "library" | "jobs" | "settings"; go: (t: "library" | "jobs" | "settings") => void; openJob: (id: number) => void })`.

- [ ] **Step 1: `ui.tsx`** — thêm `ToneIcon`, `Pill`, `Progress`. Toast: thêm `ToneIcon` (ok→ok, warn→warn, error→err) trước chữ; lớp CSS toast theo spec §6.1 (bề mặt, vạch trái 3px màu loại, góc dưới phải `right:18px; bottom:18px`).

- [ ] **Step 2: `Sidebar.tsx`** — `<aside className="sidebar">`: logo (ô vuông cam 26px chữ "n2a" + chữ "n2a"), `<nav aria-label="Điều hướng">` ba `<button aria-current>` với icon `Library`, `ListChecks`, `Settings` và chữ "Thư viện", "Job", "Cài đặt"; nút Job có badge `pendingJobs` khi > 0 (`aria-label` của badge không cần: số đọc liền "Job 2" là chấp nhận được). Ô hàng chờ dưới cùng (`margin-top:auto`): chấm trạng thái (xanh khi `run`, vàng khi `warn`, xám khi khác) + `title`, `detail`, `Progress` nếu `ratio !== null`, `progress` chữ phụ; nếu `jobId !== null` thì cả phần chữ là nút mở job (`openJob`). Nút pill rộng hết ô: `paused` → "Tiếp tục" (icon `Play`, gọi `api.resumeQueue`), ngược lại "Tạm dừng" (icon `Pause`, `api.pauseQueue`), lỗi → `notify(errorText(e), "error")` như `StatusBar` cũ. Dữ liệu: `useLive(() => api.queueStatus(), [])` và `useLive(() => api.overview(), [])` cho `nameLookup`. `clock` = `fmtClock`. Chữ dài xuống dòng (`overflow-wrap: anywhere`).

- [ ] **Step 3: `App.tsx`** — `.app` thành lưới `grid-template-columns: 188px 1fr; height: 100vh`; `<Sidebar>` bên trái, `.content` cuộn dọc bên phải; bỏ `<header>` và `<StatusBar>`; xoá `StatusBar.tsx` và CSS `.statusbar`, `.dot`.

- [ ] **Step 4: Kiểm tra**

Run: `npm run check` — Expected: PASS.
Run: `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` — Expected: `app e2e OK` (selector "+ Truyện" vẫn còn vì Task 4 mới đổi).

- [ ] **Step 5: Commit** — `feat(app): thanh bên và ô hàng chờ thay thanh trạng thái`

---

### Task 4: Màn Thư viện — lưới thẻ 16:9

**Files:**
- Modify: `src/renderer/src/LibraryScreen.tsx`, `src/renderer/src/ui.tsx` (`Thumb`), `src/renderer/src/styles.css`, `scripts/e2e/app.mjs:26-29`

**Interfaces:**
- Consumes: `cardFacts` (Task 2), `Pill`, `Progress` (Task 3), `api.queueStatus()` (`current.story` là slug).

- [ ] **Step 1: Markup theo spec §6.2** — đầu trang: `h1` "Thư viện", chữ phụ "· N truyện", nút "Convert chương chưa có video" (icon `Wand2`), nút chính icon `Plus` + "Truyện". Lưới `grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px`. Mỗi thẻ là `<button className="story-card">`: `Thumb` 16:9; badge góc trên trái: `running` → pill run "Đang làm", ngược lại `outdated > 0` → pill warn "N lệch"; dưới: tên (đậm, cắt "…" một dòng, `title` attr = tên đầy đủ), dòng "x/y chương có video" + bên phải "N lệch" (màu lệch) hoặc "Đủ" (màu ok) khi `full`, `Progress` (ok khi `full`). Ô cuối `<button className="add-tile">` icon `Plus` + "Thêm truyện", mở `StoryDialog` như nút trên. Rê chuột/focus: viền cam. Rỗng: `Empty` với icon `Library` + câu cũ (đổi "“+ Truyện”" thành "“Truyện”").
- [ ] **Step 2: `Thumb`** — luôn `aspect-ratio: 16/9; object-fit: cover`; khi chưa có ảnh: khối nền `#26264A`. Bỏ `.thumb.big`; kích thước do nơi dùng đặt.
- [ ] **Step 3: e2e** — dòng 26: `page.getByRole("button", { name: "Truyện", exact: true })`; dòng 28: `page.getByRole("dialog").getByRole("button", { name: "Thêm truyện", exact: true })`; dòng 29: `page.getByRole("dialog").getByRole("button", { name: "Tiếp tục" })` (thanh bên cũng có thể có nút "Tiếp tục").
- [ ] **Step 4: Kiểm tra** — `npm run check` PASS; `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` → `app e2e OK`.
- [ ] **Step 5: Commit** — `feat(app): màn thư viện dạng lưới thẻ 16:9`

---

### Task 5: Màn Truyện — phần đầu, thanh công cụ, danh sách chương

**Files:**
- Modify: `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/styles.css`

**Interfaces:**
- Consumes: `videoBadge`, `jobBadge`, `storyStats` (Task 2), `Pill`, `Thumb`.

- [ ] **Step 1: Phần đầu theo spec §6.3** — khối gradient bo 12px; `Thumb` rộng 200px; nút icon `ArrowLeft` (`aria-label="Quay lại thư viện"`, class `icon ghost`) + `h1` tên; chip `Mic` "Giọng: …(mặc định)", `Gauge` "Tốc độ …(mặc định)", `Link` URL nguồn (cắt "…", `title` đầy đủ) nếu có; nút chính `FolderOpen` "Mở thư mục video", nút `Pencil` "Sửa truyện", nút ghost danger `Trash2` "Xoá"; dòng số liệu: "x/y có video", "N lệch" (ẩn khi 0), "N lỗi" (ẩn khi 0) từ `storyStats`. Màn lỗi tải truyện: nút `ArrowLeft` "Quay lại".
- [ ] **Step 2: Thanh công cụ** — `Wand2` "Convert chương chưa có video", "Tạo job từ chương đã chọn (n)" (disabled khi 0), khoảng trống, nút chính `Plus` "Thêm chương .txt".
- [ ] **Step 3: Danh sách** — `ol.chapters` trong khối bề mặt; mỗi `li` lưới: checkbox (kiểu riêng màu cam, giữ `aria-label`), nút kéo icon `GripVertical` (giữ class `handle`, `aria-label`, xử lý phím ↑ ↓), số thứ tự, `button.link.title` (giữ class `title`, cắt "…" khi dài), `Pill` với `className={"state " + c.state}` và `videoBadge(c)`, nhãn job: `jobBadge(c.job)` là `button` kiểu link màu theo tông mở job (giữ hành vi `openJob`), "Tạo lại" (link cam, icon `RotateCw`) khi `lech`/`mat-file`, nút icon `Trash2` (giữ `aria-label` "Xoá chương N"). `li` có checkbox được chọn → class `sel` (nền cam ~7%); `li.over` → `box-shadow: inset 0 3px 0 #F97316`. Xoá hàm `videoLabel`.
- [ ] **Step 4: Gợi ý và kéo file** — dòng gợi ý: icon `GripVertical` "Kéo để đổi thứ tự (hoặc chọn rồi dùng phím ↑ ↓)" · icon `Upload` "thả file .txt vào để thêm chương" (giữ mũi tên ↑ ↓ vì đó là tên phím, không phải icon). `main.dropping`: `outline: 2px dashed #F97316; outline-offset: -8px; border-radius: 12px`.
- [ ] **Step 5: Kiểm tra** — `npm run check` PASS; e2e → `app e2e OK` (dựa trên `.chapters .title`, `.chapters .state.co-video`, "Mở thư mục video").
- [ ] **Step 6: Commit** — `feat(app): màn truyện theo phong cách A`

---

### Task 6: Màn Job — hai cột

**Files:**
- Modify: `src/renderer/src/JobsScreen.tsx`, `src/renderer/src/styles.css`

**Interfaces:**
- Consumes: `JOB_TONE`, `ITEM_TONE`, `jobsHeadline`, `jobCounts`, `nameLookup` (Task 2), `Pill`, `Progress`, `JOB_STATUS`, `ITEM_STATUS`, `fmtTime`.

- [ ] **Step 1: Bố cục spec §6.4** — đầu trang `h1` "Job" + `jobsHeadline` (chữ phụ, ẩn khi rỗng). Lưới `grid-template-columns: 270px 1fr; gap: 16px`. Cột trái `<ul>` các `button.job-item` (`aria-current` khi chọn): "#id", "tự động"/"tay", `Pill` `{ tone: JOB_TONE[status], text: JOB_STATUS[status] }` (viết hoa chữ đầu), dòng phụ "x/y xong" + " · N lỗi" khi > 0 + " · " + `fmtTime(finishedAt ?? createdAt)`; `Progress` khi `dang-chay`. Cột phải: `JobDetail` hoặc `Empty` "Chọn một job để xem chi tiết."
- [ ] **Step 2: `JobDetail`** — đầu: `h2` "Job #id" + `Pill` trạng thái + các nút hiện có đúng điều kiện cũ (icon: `RotateCw` "Chạy lại job", `ListRestart` hoặc `RotateCw` "Tạo job từ chương lỗi", `ArrowUpToLine` "Đưa lên đầu", `X` danger "Huỷ", `Trash2` danger "Xoá"); bỏ nút ✕ đóng (chọn job khác hoặc bỏ chọn không cần nút). Dải tổng kết: số `xong`, `dang-lam`, `cho`, `loi` từ `j.items` + "tạo lúc" + "kết thúc" (ẩn khi chưa xong). Mỗi mục: tiêu đề "position title" ("(đã xoá)" như cũ) + tên truyện (`nameLookup`, chữ phụ), `Pill` `{ tone: ITEM_TONE, text: ITEM_STATUS }`, cột tiến độ (`Progress` + "đoạn i/N" khi có `progress`), lỗi/ghi chú (màu lỗi, xuống dòng), nút "Chạy lại chương" như cũ. Bảng `<table>` bị thay bằng danh sách.
- [ ] **Step 3: Kiểm tra** — `npm run check` PASS; mở `npm run dev:app`, tạo job từ màn Truyện, xem màn Job khớp mockup khung 3.
- [ ] **Step 4: Commit** — `feat(app): màn job hai cột`

---

### Task 7: Hộp thoại, Cài đặt, Setup, chặn emoji

**Files:**
- Modify: `src/renderer/src/ui.tsx` (`Modal`, confirm), `src/renderer/src/StoryDialog.tsx`, `src/renderer/src/StoryScreen.tsx` (`ChapterEditor`), `src/renderer/src/SettingsScreen.tsx`, `src/renderer/src/Setup.tsx`, `src/renderer/src/styles.css`, `src/renderer/src/style-guard.test.ts`

- [ ] **Step 1: Thêm test emoji vào `style-guard.test.ts`**

```ts
test("renderer không dùng emoji hay ký tự giả icon", () => {
  for (const [file, src] of tsxFiles) expect(src, file).not.toMatch(/[←≡🗑⚠✓✗⟳✕▶⏸●]|\p{Extended_Pictographic}/u);
});
```
Run: `npx vitest run src/renderer/src/style-guard.test.ts` — Expected: FAIL nếu còn sót (ví dụ "Upload lại file…" không sao, nhưng `Setup`/`Settings` có thể còn); sửa ở các bước sau cho tới khi PASS. Dòng gợi ý phím "↑ ↓" ở Task 5 không bị bắt vì regex không chứa ↑ ↓.

- [ ] **Step 2: `Modal` và confirm** — lớp phủ `rgba(5,5,15,.6)` + `backdrop-filter: blur(2px)`; hộp bề mặt, bo 16px, bóng `0 20px 50px rgba(0,0,0,.5)`, rộng 460px (wide 640px), `h2` 18px; giữ `role`, `aria-modal`, `aria-label`, Esc, bấm nền để đóng. Confirm: nút "Huỷ" ghost + nút xác nhận `danger` dạng nền đỏ `#F87171` chữ `#1A0E05`.
- [ ] **Step 3: Form** — `.field` đổi thành nhãn trên ô (`display:grid; gap:5px`; nhãn 12px/600 `#C9C9E0`). `StoryDialog`: Giọng và Tốc độ đặt cạnh nhau (`.two` lưới 2 cột); `ImagePick` thành khối nét đứt: icon `Image`, tên file hoặc gợi ý cũ, nút sm "Chọn ảnh…", giữ kéo thả. Hàng nút cuối canh phải: "Huỷ" ghost + nút chính. `ChapterEditor`: textarea nền `#0F0F23`, 14px, line-height 1.6; "Upload lại file…" có icon `Upload`.
- [ ] **Step 4: Cài đặt** (spec §6.5) — `h1` "Cài đặt"; ba `section.surface` "Thiết lập mặc định", "Thư viện", "Cache" (tiêu đề 16px); checkbox "Tự tạo job cho chương mới" kiểu cam; nút "Đổi thư viện" icon `FolderOpen`, "Dọn cache" icon `Trash2`.
- [ ] **Step 5: Setup** — không thanh bên; căn giữa dọc và ngang; logo n2a lớn (ô cam 56px), các `h2`/câu hiện có, nút giữ chữ và hành vi (nút chính cam).
- [ ] **Step 6: Xoá CSS thừa** — bỏ các lớp cũ không còn dùng (`.toolbar` nếu không còn, `.cards`, `.card`, `.panel`, `.detail`, `.thumb.big`, `table`…). Kiểm tra bằng `grep` tên lớp trong `src/renderer/src/*.tsx`.
- [ ] **Step 7: Kiểm tra** — `npm run check` PASS (gồm test emoji); e2e → `app e2e OK`.
- [ ] **Step 8: Commit** — `feat(app): hộp thoại, cài đặt và màn chọn thư viện theo phong cách A`

---

### Task 8: Kiểm tra Review Focus trong e2e và đối chiếu mockup

**Files:**
- Modify: `scripts/e2e/app.mjs`

- [ ] **Step 1: Thêm kiểm tra vào e2e** (sau bước chờ 5 chương có video):

```js
// Font đóng gói, không rơi về font hệ thống (offline).
if (!(await page.evaluate(() => document.fonts.check('600 14px "Be Vietnam Pro"')))) throw new Error("thiếu font Be Vietnam Pro");
// Nút chỉ có icon phải có tên.
const unnamed = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => !b.textContent.trim() && !b.getAttribute("aria-label")).length);
if (unnamed) throw new Error(`${unnamed} nút không có chữ và không có aria-label`);
// Cửa sổ tối thiểu: không cuộn ngang ở Truyện, Thư viện, Job.
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 600));
const noHScroll = async (where) => {
  const over = await page.evaluate(() => { const c = document.querySelector(".content"); return c.scrollWidth - c.clientWidth; });
  if (over > 1) throw new Error(`${where}: cuộn ngang ${over}px ở 960×600`);
};
await noHScroll("Truyện");
const nav = page.getByRole("navigation");
await nav.getByRole("button", { name: /^Thư viện/ }).click(); await noHScroll("Thư viện");
await nav.getByRole("button", { name: /^Job/ }).click(); await noHScroll("Job");
```
Trước đó, cho một chương tiêu đề rất dài để thử tràn chữ: thêm vào vòng `chapter add` một file `99.txt` có dòng đầu `Chương 99: ` + "Một tiêu đề rất dài ".repeat(12) và đổi điều kiện chờ thành 6 chương / danh sách `want` tương ứng (chương 99 xếp cuối).

- [ ] **Step 2: Chạy** — `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` — Expected: `app e2e OK`.
- [ ] **Step 3: Đối chiếu mockup** — chụp màn hình Thư viện, Truyện, Job, hộp thoại Thêm truyện từ app thật (Playwright `page.screenshot` trong một script tạm ở scratchpad, không commit) và so với `docs/superpowers/specs/2026-12-01-giao-dien-phong-cach-a-mockup.html`. Sửa lệch rõ rệt (màu, khoảng cách, icon) trước khi commit.
- [ ] **Step 4: Cập nhật tài liệu** — `AGENTS.md`: một dòng về giao diện (token trong `styles.css`, hàm thuần trong `view.ts`, chỉ giao diện tối, icon `lucide-react`, font `@fontsource/be-vietnam-pro`). Roadmap §5.7: thêm "Giao diện: phong cách A, xem spec 2026-12-01-giao-dien-phong-cach-a".
- [ ] **Step 5: Kiểm tra cuối** — `N2A_OUT_DIR=$(mktemp -d) npm run check` PASS.
- [ ] **Step 6: Commit** — `test(e2e): font, nhãn nút icon, không cuộn ngang ở 960×600; docs giao diện`
