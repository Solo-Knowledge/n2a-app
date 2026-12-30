# Nguồn truyện xtruyen.vn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm xtruyen.vn làm nguồn thứ ba của Discover: đề xuất, tìm kiếm, chi tiết, mục lục, tải chương.

**Architecture:** Một module `Source` mới trong `src/core/sources/`. Chữ của chương do `reading.js` của trang giải trong một cửa sổ Electron ẩn, không ra mạng; `core` chỉ biết cửa sổ đó qua hàm `render` trong `SourceCtx`. Mọi request vẫn đi qua `PoliteClient`.

**Tech Stack:** TypeScript, Electron (`BrowserWindow`, `session.protocol.handle`), `node-html-parser` (đã có), vitest, playwright-core (e2e).

**Spec:** `docs/superpowers/specs/2026-12-30-nguon-xtruyen-design.md`

## Global Constraints

- Làm trên nhánh `nguon-xtruyen`. Không sửa gì trong `.github/workflows/`. Không thêm dependency.
- User-agent luôn là `n2a/<phiên bản>`. Trang trả 401/403/429 hay trang thử thách khi lấy fixture thì **dừng và báo blocker**, không đổi user-agent, không dùng proxy, không tự bịa HTML.
- `ignoreRobots` của nguồn này chỉ dùng trong `toc`, cho đúng `/api/web/chapters`.
- `core` không import `electron`; `node-html-parser` chỉ import trong `src/core/sources/`; `core/sources` không import `core/library`.
- Không có văn bản truyện thật, `encodedData` thật hay `reading.js`/`pako.min.js` của trang trong repo (fixture, test, tài liệu, commit, PR).
- Đoạn xem trước trong HTML không bao giờ được trả về như nội dung chương.
- Chữ hiện cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.

## Review Focus

1. Trang đổi `reading.js`: sau 3 chương không giải được liên tiếp nguồn dừng, phần còn lại vẫn `chua-tai`, không biến cả nghìn chương thành lỗi (Task 4).
2. Quảng cáo trang chèn giữa thân chương khi giải (`htmlMiddle1`–`3`): không lọt vào văn bản đem đọc (Task 4).
3. Người dùng xem truyện trong lúc đang tải nền: hai lượt giải chữ xếp hàng, không trả nhầm chữ của chương kia (Task 2).
4. Thoát app hay đổi thư viện khi đang giải chữ: dừng ngay, không chờ hết 10 giây, không để lại cửa sổ (Task 2).
5. Truyện có chương mới giữa lúc đọc mục lục, nên nhóm cuối trả nhiều mục hơn `summary`: vẫn nhận, chỉ từ chối khi **thiếu** (Task 4).

---

### Task 1: Hợp đồng `render` và lỗi của riêng một chương

**Files:**
- Modify: `src/core/sources/types.ts`, `src/core/sources/errors.ts`, `src/core/library/errors.ts`, `src/core/library/downloads.ts` (`RunOptions`, `runDownloads`), `src/main/controller.ts` (`ControllerDeps`, `wakeDownloads`), `src/main/api.ts` (`ctxOf`)
- Test: `src/core/library/downloads.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
/** A page to finish offline: `html` and `scripts` are everything it may load. */
export type RenderRequest = {
  url: string;
  html: string;
  scripts: { url: string; body: string }[];
  /** The element to return; done when it exists and no longer has `pendingAttr`. */
  selector: string;
  pendingAttr: string;
};
/** Runs the page's own scripts in an isolated window without network; gives the element's innerHTML. Throws PageRenderFailed. */
export type RenderPage = (r: RenderRequest, signal?: AbortSignal) => Promise<string>;
```

- `SourceCtx` thêm `render?: RenderPage`; `RunOptions` và `ControllerDeps` thêm `render?: RenderPage`.
- Produces (`errors.ts`), cả hai có `code` trùng tên và **không** thuộc `isStop`:
  - `class PageRenderFailed extends Error { constructor(detail: string) }`: "Không giải được nội dung chương (<detail>)."
  - `class SourceBadChapter extends Error { constructor(sourceName: string, detail: string) }`: "Chương này trên <sourceName> bị hỏng (<detail>)."

- [ ] **Step 1: Viết test hỏng**

```ts
// downloads.test.ts, with the fakes already used there
test("runDownloads hands render to the source")
// ctxs seen by the fake source: every one has ctx.render === the function given in RunOptions
test("a SourceBadChapter marks only that chapter loi-tai and the next one is downloaded")
// chapter 2 throws new SourceBadChapter("nguồn", "vỡ chữ"): states are ok, loi-tai, ok; its fetch error contains "vỡ chữ"

// controller.test.ts
test("a source called from Discover and one called by the downloads both get deps.render")
```

- [ ] **Step 2:** Chạy `npx vitest run src/core/library/downloads.test.ts src/main/controller.test.ts`. Expected: các test mới FAIL.
- [ ] **Step 3:** Thêm kiểu, hai lớp lỗi, và chuyển `render` qua `runDownloads`, `Controller`, `ctxOf`. Thêm hai `code` vào union và `errorCode` trong `src/core/library/errors.ts`; nơi nào TypeScript báo thiếu nhánh cho code mới thì hiện `message` của lỗi.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2 và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(sources): render trong SourceCtx và lỗi riêng cho một chương`.

---

### Task 2: Cửa sổ ẩn giải chữ

**Files:**
- Create: `src/main/page-renderer.ts` (logic, không import Electron), `src/main/page-window.ts` (phần Electron), `src/main/page-renderer.test.ts`
- Modify: `src/main/index.ts` (tạo, truyền vào `Controller`, đóng khi thoát)

**Interfaces:**
- Consumes: `RenderRequest`, `RenderPage`, `PageRenderFailed` (Task 1).
- Produces (`page-renderer.ts`):

```ts
/** What the window gets for a request while `job` is open. Only the page itself (main document) and its listed scripts exist. */
export function answerFor(job: RenderRequest | null, url: string): { status: 200; type: string; body: string } | { status: 404 };

export interface PageWindow {
  /** Loads the page of `job`; every request is answered by `answerFor(job, …)`. */
  load(job: RenderRequest): Promise<void>;
  /** innerHTML when `selector` exists without `pendingAttr`, else null. */
  read(selector: string, pendingAttr: string): Promise<string | null>;
  destroy(): void;
  onGone(cb: () => void): void;
}
export function makePageRenderer(o: { open: () => PageWindow; timeoutMs?: number; idleMs?: number; pollMs?: number }): { render: RenderPage; close(): void };
```

- Mặc định: `timeoutMs` 10 000, `idleMs` 60 000, `pollMs` 50.
- Produces (`page-window.ts`): `export function openPageWindow(): PageWindow`.

- [ ] **Step 1: Viết test hỏng** với `PageWindow` giả và fake timers

```ts
test("answerFor serves only the page and its listed scripts")
// page url -> 200 "text/html; charset=utf-8"; script url -> 200 "text/javascript; charset=utf-8"
// https://cdn.jsdelivr.net/npm/disable-devtool, another path of the same site, and any url with job null -> 404
test("render returns the element once pendingAttr is gone")      // read gives null, null, "<p>a</p>" -> "<p>a</p>"
test("render rejects with PageRenderFailed after 10 s and destroys the window; the next render opens a new one")
test("two renders at once run one after the other, each with its own page")  // second load starts after the first settled
test("abort while loading rejects with AbortError at once and destroys the window")
test("a queued render that is aborted never loads")
test("a window that dies rejects with PageRenderFailed, not a hang")
test("the window is reused, and destroyed 60 s after the last render")
test("close destroys the window, rejects the render in hand and the queued ones, and later renders reject")
```

- [ ] **Step 2:** Chạy `npx vitest run src/main/page-renderer.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Viết `page-renderer.ts`. Giới hạn 10 giây tính cả `load` và chờ giải. Chạy lại test. Expected: PASS.
- [ ] **Step 4:** Viết `page-window.ts`:
  - `BrowserWindow({ show: false, webPreferences: { session, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, backgroundThrottling: false } })`, không preload, tắt tiếng.
  - Phiên `session.fromPartition("n2a-page")` (trong bộ nhớ). `protocol.handle` cho cả `http` và `https` trả theo `answerFor`, đăng ký một lần cho phiên. `setPermissionRequestHandler` và `setPermissionCheckHandler` luôn từ chối; `will-download` bị huỷ. WebSocket không đi qua `protocol.handle`, nên thêm `webRequest.onBeforeRequest` huỷ `ws://*/*` và `wss://*/*`. WebRTC: `setWebRTCIPHandlingPolicy("disable_non_proxied_udp")`.
  - Huỷ mọi `will-navigate`, `will-redirect` do trang gây ra; `setWindowOpenHandler` từ chối.
  - `read` dùng `executeJavaScriptInIsolatedWorld`, `selector` và `pendingAttr` đưa vào bằng `JSON.stringify`; kết quả không phải chuỗi thì là `null`.
  - `onGone` gắn với `render-process-gone` và `closed`.
- [ ] **Step 5:** Trong `index.ts`: `const pages = makePageRenderer({ open: openPageWindow })`, truyền `render: pages.render` vào `Controller`, gọi `pages.close()` ở đầu `stopOnce`. Cửa sổ chỉ mở khi có lượt `render` đầu tiên.
- [ ] **Step 6:** Chạy `npm run typecheck && npx vitest run src/main src/boundaries && npm run build:app`. Expected: PASS. (Phần Electron chạy thật ở Task 5.)
- [ ] **Step 7:** Commit `feat(app): cửa sổ ẩn giải chữ, không ra mạng`.

---

### Task 3: Fixture

**Files:**
- Create: `scripts/capture-fixtures-xtruyen.mjs`, `src/core/sources/fixtures/xtruyen-vn/{robots.txt,home,search,search-empty,story,story-long,chapter-open}.html`, `toc-2.json`

**Interfaces:**
- Produces: fixture cho Task 4 và 5. `chapter-open.html` có `encodedData` là **base64 UTF-8** của 12 đoạn `<p>Đoạn giả số N. Đây là văn bản giả dùng cho thử nghiệm.</p>`; phần xem trước là một đoạn `<p>Xem trước giả.</p>` và còn `data-seo-preview="1"`.

- [ ] **Step 1:** Viết script theo `scripts/capture-fixtures-truyenhh.mjs` (user-agent, 2 giây, `robots.txt`), với các trang:

| Tên | Đường dẫn |
|---|---|
| `home` | `/` |
| `search` | `/?s=tuyết đầu mùa` (mã hoá) |
| `search-empty` | `/?s=zzqqxxyy` |
| `story` | `/truyen/tuyet-dau-mua/` (10 chương, một nhóm) |
| `story-long` | `/truyen/hoa-son-tai-khoi/` (265 chương, bắt đầu từ chương 80, ba nhóm) |
| `toc-2.json` | `/api/web/chapters?post_id=<từ story-long>&order=asc&slug=hoa-son-tai-khoi&offset=100&limit=100` (ngoại lệ `robots.txt` duy nhất) |
| `chapter-open` | `/truyen/tuyet-dau-mua/chuong-1/` |

  Khi dọn: bỏ `style`, `svg`, `noscript`, `iframe`, `link`, header, footer, bình luận (`#commentsSection` và khối thảo luận ở trang chủ) và mọi `script`, trừ ở `chapter-open` giữ hai thẻ `script[src]` của `pako.min.js`, `reading.js` và một `window.readingChapterConfig` chỉ có `encodedData` giả. Trang chủ chỉ giữ `#hot-stories-grid` và `.xt-shelf-section`. `#xtSynopsisBody` và các meta mô tả thành "Mô tả giả.".
- [ ] **Step 2:** Chạy `node scripts/capture-fixtures-xtruyen.mjs`. Expected: `saved` cho đủ 7 tệp và `robots.txt`.
- [ ] **Step 3:** Mở trang thật của chương và phần giới thiệu, chọn 3 câu mỗi nơi, `grep -rF` trong thư mục fixture; và `grep -rE '[A-Za-z0-9_-]{2000,}'` để tìm dữ liệu mã hoá còn sót. Expected: không có dòng nào.
- [ ] **Step 4:** Commit `test(sources): fixture xtruyen.vn, nội dung thay bằng văn bản giả`.

---

### Task 4: Module `xtruyen-vn.ts`

**Files:**
- Create: `src/core/sources/xtruyen-vn.ts`, `src/core/sources/xtruyen-vn.test.ts`

**Interfaces:**
- Consumes: Task 1, fixture Task 3, `clean` và `paragraphs` của `html.ts`.
- Produces: `export function makeXtruyenVn(base?: string): Source`, `id` `"xtruyen-vn"`, `name` `"xtruyen.vn"`, mặc định `https://xtruyen.vn/`; `export function lettersApart(text: string): boolean`.

- [ ] **Step 1: Viết test hỏng.** `rig` như `truyenhh-com.test.ts`, thêm `render` giả giải base64 trong `html`.

```ts
// suggestions / search / story
test("suggestions gives Truyện hot and Truyện full, each with url, name and cover")
test("search reads .xt-archive-item: name, url, cover, author")       // has { url: BASE + "truyen/tuyet-dau-mua/", name: "Tuyết Đầu Mùa" }
test("search encodes & # + ; a blank query makes no request; '0 truyện' gives []")
test("search with neither items nor '0 truyện' throws SourceLayoutChanged")
test("story reads name, cover, author, genres, description")          // description "Mô tả giả."
test("story counts from the last group")                              // story 10, story-long 265, chaptersApprox false

// toc
test("one group: 10 entries, no api call")
test("three groups: pages 1..3 of 3, offsets 0/100/200 from the page, index 1..265, first url ends chuong-80/")
test("only /api/web/chapters is requested against robots.txt")        // story, chapter and search requests obey a robots.txt that forbids them
test("a title loses its 'Chương N:' prefix; a chapter with only a number keeps 'Chương N'")
test("a group with fewer items than its summary, ok:false, bad JSON, or a url already seen throws SourceLayoutChanged")
test("the last group with one chapter more than its summary is accepted")
test("data-volume-id >= 0 throws SourceLayoutChanged")
test("aborted between groups: AbortError, no further request")

// chapter
test("chapter returns the decoded text, never the preview")           // starts "Đoạn giả số 1.", 12 paragraphs, no "Xem trước giả"
test("the two scripts are fetched once for two chapters")
test("a script outside /assets/js/ of the site, or a missing one, throws SourceLayoutChanged without rendering")
test("no ctx.render, no #chapter-reading-content or no encodedData throws SourceLayoutChanged")
test("ads put into the body are dropped")                             // .xt-ad-slot, .aam-ad-container, [data-ad], script, style
test("an empty decoded body throws SourceBadChapter")
test("letters apart throws SourceBadChapter")                         // 200+ words of "C á c ng ư ơ i"
test("two failed renders reject with PageRenderFailed, the third in a row with SourceLayoutChanged")
test("a good chapter resets the count; letters apart does not add to it; an abort does not add to it")
test("a script changed by the site (new ?v=) is fetched again")

// lettersApart
// false for normal text, for exactly 40% one-letter words, for broken text under 200 words; true above 40% with 200 words
```

- [ ] **Step 2:** Chạy `npx vitest run src/core/sources/xtruyen-vn.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Viết module theo bảng selector trong spec:
  - Số trang mục lục là số `details.chap-group`; `post_id` và `slug` lấy từ `#chapterListSection`; `offset`, `limit` từ `data-*` của nhóm; `summary` khớp `/(\d+)\s*-\s*(\d+)/`. Nhóm đầu đọc từ `li a` trên trang, nhóm sau từ `items[].url/title` của JSON.
  - `chapter`: lấy hai script theo `src` trong trang (tên tệp `pako.min.js`, `reading.js`), nhớ theo địa chỉ đầy đủ; gọi `render` với `selector: "#chapter-reading-content"`, `pendingAttr: "data-seo-preview"`.
  - Bộ đếm giải hỏng và bộ nhớ script nằm trong closure của `makeXtruyenVn`. `builtinSources` tạo nguồn mới mỗi lần gọi, nên mỗi lượt tải bắt đầu đếm lại từ 0; điều này là chủ ý.
  - Từ trong `lettersApart` là `/\p{L}+/gu`, một chữ cái tính theo độ dài sau `normalize("NFC")`.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2 và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(sources): module nguồn xtruyen.vn`.

---

### Task 5: Đăng ký, e2e, tài liệu

**Files:**
- Create: `src/core/sources/xtruyen-vn.network.test.ts`, `scripts/e2e/lib/xtruyen-server.mjs`, `scripts/e2e/flows/discover-xtruyen.mjs`
- Modify: `src/core/sources/index.ts`, `src/core/sources/index.test.ts`, `scripts/e2e/lib/truyenhh-server.mjs` (bỏ biến của xtruyen), `scripts/e2e/flows/run-all.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`

**Interfaces:**
- Consumes: `makeXtruyenVn` (Task 4), cửa sổ ẩn (Task 2), fixture (Task 3).
- Produces: `N2A_SOURCE_BASE_XTRUYEN_VN`; `startXtruyenServer(): Promise<{ base, requests, close }>`, `useXtruyenEnv(base)`.

- [ ] **Step 1:** Sửa `index.test.ts` trước: thứ tự `["webnovel-vn", "truyenhh-com", "xtruyen-vn"]`, và với `N2A_E2E=1` chỉ có `N2A_SOURCE_BASE_XTRUYEN_VN` thì chỉ còn `xtruyen-vn`. Chạy, thấy FAIL; đăng ký trong `SOURCES`; chạy lại, PASS.
- [ ] **Step 2:** Viết `xtruyen-server.mjs`: phát fixture `story` với một nhóm thứ hai thêm vào (`data-offset="10" data-limit="10"`, "Chương 11 - 15"), API trả 5 chương đó, `pako.min.js` rỗng, và một `reading.js` **tự viết** (giải base64 `encodedData` vào `#chapter-reading-content` rồi bỏ `data-seo-preview`). Trang chương có thêm `<script src="/assets/js/xt-ads.js">` và một script gọi `fetch("/leak")` cùng `new WebSocket` tới `/leak-ws`. Chương 3 trả chữ bị tách rời.
- [ ] **Step 3:** Viết flow theo `discover-truyenhh.mjs`, kiểm:

```js
ok(true, "Discover hiện 'Truyện hot' và 'Truyện full'");
// search "tuyết đầu mùa" -> card "Tuyết Đầu Mùa" -> Lưu vào thư viện
// 15 chapters in the db; 14 with text starting "Đoạn giả số 1"; no text file contains "Xem trước giả"
// chapter 3 is loi-tai and chapters 4..15 were still downloaded
// requests has exactly one /api/web/chapters, one reading.js, no /assets/js/xt-ads.js, no /leak, no /leak-ws
// no job; then quitting the app ends its process within 10 s
```

- [ ] **Step 4:** Thêm `"discover-xtruyen"` sau `"discover-truyenhh"` trong `run-all.mjs`. Chạy `npm run build:app && npm run build:e2e-tools && N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/discover-xtruyen.mjs`. Expected: mọi dòng ok, mã thoát 0.
- [ ] **Step 5:** Viết `xtruyen-vn.network.test.ts`: đề xuất có hàng không rỗng; tìm "tuyết đầu mùa" ra đúng truyện; `hoa-son-tai-khoi` có mục lục ít nhất 265 chương, không trùng địa chỉ; `chapter` gọi `render` giả nhận HTML có `encodedData` và đủ hai script. Chạy `npm run test:network -- xtruyen`. Expected: PASS.
- [ ] **Step 6:** Tài liệu: sửa mọi chỗ `grep -n truyenhh AGENTS.md README.md docs/ROADMAP.md docs/thiet-ke-he-thong.md` chỉ ra có nói về danh sách nguồn. Riêng:
  - `AGENTS.md`: `ignoreRobots` dùng ở đúng hai nơi (`search` của truyenhh.com, `toc` của xtruyen.vn cho `/api/web/chapters`); `render` và luật cửa sổ ẩn không ra mạng.
  - `docs/thiet-ke-he-thong.md`: `render`, `page-renderer.ts`, `page-window.ts`, hai lỗi mới.
  - `docs/ROADMAP.md`: nhật ký §6, liên kết spec, và §5 ghi phần để lại sau theo mục "Để lại sau" của spec, cộng: chưa thử tải hàng trăm chương liên tục; nhóm theo quyển chưa gặp.
- [ ] **Step 7:** Commit `feat(sources): đăng ký xtruyen.vn, e2e và tài liệu`.

---

### Task 6: Kiểm tra toàn bộ và PR

- [ ] **Step 1:** Chạy `npm run check`. Expected: PASS.
- [ ] **Step 2:** Chạy `xvfb-run -a npm run test:e2e:flows` và `xvfb-run -a npm run test:e2e:app`. Expected: mã thoát 0.
- [ ] **Step 3:** Chạy `npm run test:network`. Expected: PASS; nguồn nào chặn (403/429) thì ghi vào PR là chưa chạy được.
- [ ] **Step 4:** Kiểm lại luật không có văn bản thật: lặp Step 3 của Task 3 trên `git diff main...HEAD`.
- [ ] **Step 5:** Hỏi người dùng trước khi push (trên runner thì runner tự mở PR). Trong PR nhờ người dùng, với trang thật: lưu một truyện ngắn, tạo audio một chương và nghe; lưu một truyện trên 200 chương và xem có bị chặn khi tải lâu không.
