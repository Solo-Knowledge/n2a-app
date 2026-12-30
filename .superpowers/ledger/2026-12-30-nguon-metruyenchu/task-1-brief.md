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

