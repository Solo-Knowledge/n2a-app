# Nguồn truyện metruyenchu.com.vn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm metruyenchu.com.vn làm nguồn của Discover: đề xuất, tìm kiếm, chi tiết, mục lục, tải chương.

**Architecture:** Một module `Source` mới trong `src/core/sources/`, theo mẫu `truyenhh-com.ts`. Chương đòi mã trả `locked`, chương trang để trống trả văn bản rỗng; phần tải sẵn có lo cả hai, nên không sửa `src/core/library`, `src/main` hay `src/renderer`.

**Tech Stack:** TypeScript, `node-html-parser` (đã có), vitest, playwright-core (e2e).

**Spec:** `docs/superpowers/specs/2026-12-30-nguon-metruyenchu-design.md`

## Global Constraints

- Làm trên nhánh `nguon-metruyenchu`. Không sửa gì trong `.github/workflows/`. Không thêm dependency.
- **Không gọi trang thật từ runner**: Cloudflare chặn máy GitHub. Fixture đã có sẵn trong repo; không chạy `scripts/capture-fixtures-metruyenchu.mjs`, không chạy `npm run test:network`. Đây không phải blocker.
- Không sửa tay fixture. Test cần HTML khác thì biến đổi chuỗi của fixture ngay trong test.
- Không có code nào lấy, đoán hay gửi mã mở chương. Không dùng `ignoreRobots`.
- `node-html-parser` chỉ import trong `src/core/sources/`; `core/sources` không import `core/library`.
- Không có văn bản truyện thật trong repo (test, tài liệu, commit, PR).
- Thiếu phần tử bắt buộc thì ném `SourceLayoutChanged`, không trả danh sách rỗng.
- Nhánh này không có code của `nguon-xtruyen` (chỉ có spec và plan của nó): không làm việc của plan xtruyen.
- Chữ hiện cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.

## Review Focus

1. Chương chỉ có `<p>&nbsp;</p>` hay `<br>`: là chương rỗng, chỉ chương đó lỗi, không dừng cả nguồn (Task 1).
2. Trang mục lục cuối có thêm chương mới giữa lúc đọc: vẫn nhận (Task 1).
3. Truyện vừa thêm chương thứ 101 nên có trang 2, trong khi "Số chương" còn ghi 100: đọc theo phân trang, không theo số đó (Task 1).
4. Chương từng khoá nay có chữ sau khi truyện có chương mới: được tải ở lần kiểm tra sau (Task 2).
5. Trang chặn của Cloudflare trả về với HTTP 200: mọi hàm báo `SourceLayoutChanged`, không lưu gì (Task 1).

## Fixture có sẵn

`src/core/sources/fixtures/metruyenchu-com-vn/`, nội dung chương và giới thiệu là văn bản giả:

| Tệp | Là gì |
|---|---|
| `home.html` | `#slide` (14 truyện) và khối "Truyện Đã Hoàn Thành" (12 truyện) |
| `search.html`, `search-empty.html` | Tìm "tuyết đầu mùa" (2 kết quả), không có kết quả |
| `story.html` | `/tuyet-dau-mua`: 10 chương, không phân trang, tác giả "Đang cập nhật" |
| `story-odd.html` | `/pham-vo-thanh-noi`: 74 mục, trang ghi 73, mục thứ 46 không có số |
| `story-long.html` | `/hoa-son-tai-khoi`: `bid` 118615, 100 chương đầu (từ chương 80), 19 trang |
| `toc-2.json`, `toc-last.json` | Trang 2 (100 mục), trang 19 (56 mục, đến chương 1937) |
| `toc-over.json` | Trang 20: web trả lại trang 1, không có `.paging` |
| `chapter-p.html`, `chapter-br.html` | Chương mở, 12 đoạn "Đoạn giả số N…", kiểu `<p>` và kiểu `<br>` |
| `chapter-locked.html`, `chapter-empty.html` | Chương đòi mã, chương để trống |

---

### Task 1: Module `metruyenchu-com-vn.ts`

**Files:**
- Create: `src/core/sources/metruyenchu-com-vn.ts`, `src/core/sources/metruyenchu-com-vn.test.ts`

**Interfaces:**
- Consumes: `Source`, `SourceCtx`, `TocEntry` (`types.ts`); `clean`, `paragraphs` (`html.ts`); `SourceLayoutChanged` (`errors.ts`).
- Produces: `export function makeMetruyenchuComVn(base?: string): Source`, `id` `"metruyenchu-com-vn"`, `name` `"metruyenchu.com.vn"`, mặc định `https://metruyenchu.com.vn/`.

- [ ] **Step 1: Viết test hỏng.** `rig` và `BLOCK` như `truyenhh-com.test.ts`. `B = "https://metruyenchu.com.vn/"`. `longToc` trả `story-long.html`, `toc-2.json`, `toc-last.json`; trang 3–18 sinh từ `toc-2.json` bằng cách đổi số chương, đuôi địa chỉ và số ở `a.active`.

```ts
// suggestions, search
test("suggestions gives 'Truyện hot' (14) and 'Truyện đã hoàn thành' (12), each with url, name and cover")
//   rows[0].items[0].name === "Toàn Dân Hải Đảo Cầu Sinh: Ta Có Thể Nghe Được Vạn Vật Tiếng Lòng"; rows[1].items[0].name === "Thiên Kim Thiên Hộ"
//   every url starts with B, every cover with B + "media/book/"
test("search reads name, url, cover, chapters")
//   hits.length 2; hits[0] toMatchObject { url: B + "tuyet-dau-mua", name: "Tuyết Đầu Mùa", chapters: 10, author: undefined }; hits[1].author "Zhihu"
test("search encodes & # +; a blank query makes no request; search-empty gives []")   // "/search?q=a%20%26%20b%23c%2Bd"
test("a result page with neither items nor 'Không có kết quả nào' throws SourceLayoutChanged")

// story
test("story reads name, cover, genres, description and an approximate count")
//   { url, name: "Tuyết Đầu Mùa", genres: ["Ngôn Tình", "Ngược", "Sủng"], description: "Mô tả giả.", chapters: 10, chaptersApprox: true }, author undefined
//   cover B + "media/book/tuyet-dau-mua-WiXwS2Xx.jpg"; story-long: author "LuotNovel", chapters 1937
test("a story page without a name or without 'Số chương' throws SourceLayoutChanged")

// toc
test("a one-page story: one request, onPage(10 entries, 1, 1), index 1..10")
test("story-odd: 74 entries although the page says 73, index 1..74, entry 46 keeps its whole title")
test("a long story: 19 pages in order, index 1..1856 without a gap, first url has chuong-80-, last chuong-1937-")
//   requested: "/hoa-son-tai-khoi", then "/get/listchap/118615?page=2" … "?page=19"
test("titles lose the 'Chương N:' prefix; a chapter with only a number keeps 'Chương N'")
test("the site answering page 1 again (toc-over.json as page 3) throws and hands on nothing for that page")
test("a page whose active number is not the one asked, a repeated url, a middle page of 99, or an empty page throws")
test("the last page may hold any number from 1 to 100")
test("100 chapters without .paging: accepted when 'Số chương' is 100, refused when it is 101")
test("paging decides the pages even when 'Số chương' says 100")          // 100 entries + page 2 with one entry -> 101
test("no input[name=bid] while there are more pages, JSON that does not parse, or data that is not a string throws SourceLayoutChanged")
test("aborted between pages: AbortError and no further request")

// chapter
test("chapter-p and chapter-br both give the 12 paragraphs separated by a blank line")
test("the title loses its prefix; 'Chương 80' alone gives title undefined")
test("chapter-locked is { kind: 'locked' }, also when .truyen holds text next to #formcode")
test("chapter-empty is { kind: 'ok', text: '' }; so is .truyen holding only <p>&nbsp;</p>, <br> or blank div/span")
test("no .truyen, no .current-chapter, or .truyen with only an <img> throws SourceLayoutChanged")
test("scripts and styles inside .truyen are not read")
test("BLOCK throws SourceLayoutChanged in suggestions, search, story, toc and chapter")

// owns
test("owns only its own address")   // B + "a" true; "https://metruyenchu.com.vn.evil.com/a", B + "@evil.com", "https://metruyenchuvn.com/a" false
```

- [ ] **Step 2:** Chạy `npx vitest run src/core/sources/metruyenchu-com-vn.test.ts`. Expected: FAIL vì chưa có module.
- [ ] **Step 3:** Viết module theo bảng selector và mục "Mục lục" của spec.
  - "Số chương" là số ngay sau nhãn `Số chương :` trong `li` (trang truyện) hoặc `p.line` (tìm kiếm). Tác giả "Đang cập nhật" là `undefined`.
  - Số trang là `k` lớn nhất trong `onclick="page(<bid>,<k>);"` của `.paging`; các trang sau lấy ở `<base>get/listchap/<bid>?page=<k>`.
  - Kiểm một trang mục lục xong mới gọi `onPage` cho trang đó.
  - `chapter` kiểm theo thứ tự: thiếu phần tử, `#formcode`, chữ, rồi mới tới rỗng hay lạ. Ghi comment vì sao văn bản rỗng được phép ở đây: `acceptChapterText` biến nó thành lỗi của riêng chương đó và không bao giờ lưu.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2 và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(sources): module nguồn metruyenchu.com.vn`.

---

### Task 2: Đăng ký, e2e, tài liệu

**Files:**
- Create: `src/core/sources/metruyenchu-com-vn.network.test.ts`, `scripts/e2e/lib/metruyenchu-server.mjs`, `scripts/e2e/flows/discover-metruyenchu.mjs`
- Modify: `src/core/sources/index.ts`, `src/core/sources/index.test.ts`, `scripts/e2e/flows/run-all.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`

**Interfaces:**
- Consumes: `makeMetruyenchuComVn` (Task 1), fixture.
- Produces: `N2A_SOURCE_BASE_METRUYENCHU_COM_VN`; `startMetruyenchuServer(): Promise<{ base, requests, setState, close }>`, `useMetruyenchuEnv(base)` (đặt biến của nguồn này, `N2A_E2E`, `N2A_SOURCE_MIN_GAP_MS`; xoá biến của các nguồn khác).

- [ ] **Step 1:** Sửa `index.test.ts` trước: thứ tự `["webnovel-vn", "truyenhh-com", "metruyenchu-com-vn"]`, và với `N2A_E2E=1` chỉ có biến mới thì chỉ còn `metruyenchu-com-vn`. Chạy `npx vitest run src/core/sources/index.test.ts`, thấy FAIL; đăng ký trong `SOURCES`; chạy lại, PASS.
- [ ] **Step 2:** Viết `metruyenchu-server.mjs` theo `truyenhh-server.mjs`, phát fixture trên 127.0.0.1. `setState({ chapters })`, ban đầu 10, quyết định trang truyện `/tuyet-dau-mua` có bao nhiêu mục (`li` sinh theo mẫu của fixture). Chương cuối trả `chapter-locked.html`, chương 3 trả `chapter-empty.html`, còn lại luân phiên `chapter-p.html` và `chapter-br.html`.
- [ ] **Step 3:** Viết flow theo `discover-truyenhh.mjs` (nút kiểm tra chương mới: xem `source-check.mjs`), kiểm:

```js
// Discover shows "Truyện hot" and "Truyện đã hoàn thành"
// search "tuyết đầu mùa" -> card "Tuyết Đầu Mùa" -> "Lưu vào thư viện"
// 10 chapters: 8 with text starting "Đoạn giả số 1", chapter 3 loi-tai with "Trang không có nội dung chương.", chapter 10 bi-khoa
// setState({ chapters: 12 }), press "Kiểm tra chương mới"
// 12 chapters: 10 and 11 now have text, 12 is bi-khoa, 3 still loi-tai
// jobs table is empty
```

- [ ] **Step 4:** Thêm `"discover-metruyenchu"` sau `"discover-truyenhh"` trong `run-all.mjs`. Chạy `npm run build:app && npm run build:e2e-tools && N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/discover-metruyenchu.mjs`. Expected: mọi dòng ok, mã thoát 0.
- [ ] **Step 5:** Viết `metruyenchu-com-vn.network.test.ts` theo `truyenhh-com.network.test.ts`: đề xuất có hàng không rỗng; tìm "tuyết đầu mùa" có `/tuyet-dau-mua`; mục lục truyện đó có 10 chương; chương 1 `ok` và dài ít nhất 1.000 ký tự; chương 10 `locked`. Địa chỉ chương lấy từ `toc`. Chỉ kiểm bằng `npm run typecheck`, không chạy trên runner.
- [ ] **Step 6:** Tài liệu: sửa mọi chỗ `grep -n truyenhh AGENTS.md README.md docs/ROADMAP.md docs/thiet-ke-he-thong.md` chỉ ra có nói về danh sách nguồn. Riêng:
  - `README.md`: với metruyenchu.com.vn, chương mới nhất của mỗi truyện bị khoá nên truyện đang ra chậm một chương, truyện đã hoàn thành có thể thiếu chương kết; có truyện nhiều chương rỗng, các chương đó hiện lỗi tải.
  - `AGENTS.md`: module, fixture, biến môi trường, flow; `#formcode` là `locked` và không bao giờ lấy mã; văn bản rỗng chỉ dành cho trang thật sự để trống; fixture phải lấy từ máy người dùng vì Cloudflare chặn runner.
  - `docs/ROADMAP.md`: dòng "Đã xong", nhật ký §6, liên kết spec, và §5 ghi đủ các mục "Để lại sau" của spec, cộng: chưa thử tải hàng trăm chương liên tục.
- [ ] **Step 7:** Commit `feat(sources): đăng ký metruyenchu.com.vn, e2e và tài liệu`.

---

### Task 3: Kiểm tra toàn bộ

- [ ] **Step 1:** Chạy `npm run check`. Expected: PASS.
- [ ] **Step 2:** Chạy `xvfb-run -a npm run test:e2e:flows` và `xvfb-run -a npm run test:e2e:app`. Expected: mã thoát 0.
- [ ] **Step 3:** Chạy `git diff origin/main...HEAD --stat -- src/core/library src/main src/renderer .github`. Expected: không có dòng nào.
- [ ] **Step 4:** Trong phần cần người kiểm tra của PR, ghi: `npm run test:network -- metruyenchu` chưa chạy, cần chạy từ máy người dùng; và nhờ người dùng, với trang thật, lưu một truyện ngắn, tạo audio một chương và nghe; lưu một truyện trên 200 chương và xem có bị chặn khi tải lâu không.
