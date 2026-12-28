### Task 3: Module nguồn `truyenhh-com`

**Files:**
- Create: `src/core/sources/html.ts`, `src/core/sources/truyenhh-com.ts`
- Modify: `src/core/sources/webnovel-vn.ts` (dùng `html.ts`)
- Test: `src/core/sources/truyenhh-com.test.ts`

**Interfaces:**
- Consumes: `ignoreRobots` (Task 1), fixture (Task 2).
- Produces: `makeTruyenhhCom(base?: string): Source`, với `id: "truyenhh-com"`, `name: "truyenhh.com"`, gốc mặc định `https://truyenhh.com/`. `html.ts`: `clean(s: string): string`, `paragraphs(el: HTMLElement): string[]`.

- [ ] **Step 1: Tách `clean` và `paragraphs`** từ `webnovel-vn.ts` sang `html.ts`. `paragraphs` coi thêm `</p>` và `</div>` là ngắt dòng.

Run: `npx vitest run src/core/sources/webnovel-vn.test.ts`
Expected: PASS, không sửa test.

- [ ] **Step 2: Viết test hỏng**, dùng `rig` giống `webnovel-vn.test.ts`, trong đó `/robots.txt` trả `robots.txt` của fixture

```ts
const S = "https://truyenhh.com/truyen/tien-nhiem-deu-la-alpha/";
const L = "https://truyenhh.com/truyen/muc-than-ky/";

// suggestions
expect(rows.map((r) => r.title)).toEqual(["Đề cử hôm nay", "Truyện hot"]);
// each row: >= 5 items, url matches /^https:\/\/truyenhh\.com\/truyen\/[^/]+\/$/, cover under /wp-content/uploads/,
// and no name contains "(đã hoàn thành)"

// search
await src.search("  a & b#c+d  ", ctx);
expect(requested).toEqual(["/?s=a%20%26%20b%23c%2Bd"]);
// with search.html: contains { url: S, name: "Tiền Nhiệm Đều Là Alpha", author: "Ngôn Triều Mộ", chapters: 10 } with a cover;
// every hit is from .sr-list (no hit named "Siêu Cấp Cưng Chiều", which is only in the sidebar)
// blank query -> [] and no request; search-empty.html -> []
// "<html><body>Just a moment...</body></html>" -> SourceLayoutChanged
// a count written "1.988 chương" gives chapters: 1988

// story
expect(await src.story(S, ctx)).toMatchObject({
  url: S, name: "Tiền Nhiệm Đều Là Alpha", author: "Ngôn Triều Mộ", description: "Mô tả giả.",
  genres: ["Đam Mỹ", "Đoản Văn", "Khoa Huyễn", "Sủng"], chapters: 10, chaptersApprox: false,
});
// info.cover is the og:image; story-long.html -> chapters 1988

// toc, short: one request, one onPage(entries, 1, 1), 10 entries,
// first { url: `${S}chuong-1/`, title: "Chương 1", index: 1 }
// toc, long: 40 pages, requested[1] === "/truyen/muc-than-ky/?tc=2", last entry index 1988;
// entry 46 has title "Rồng kìa" (prefix "Chương 46: " removed)
// an aborted signal stops before the next page (AbortError)
// story-long.html without .chuong-pager -> SourceLayoutChanged and onPage is never called

// chapter
// chapter-open.html -> kind "ok", 12 paragraphs joined by "\n\n", first /^Đoạn giả số 1\./, title undefined
// .rh-chuong "Chương 46: Rồng kìa" -> title "Rồng kìa"
// '<div class="chuong-content"><p>Một &amp; hai</p><p>ba</p><div class="th-qc">QC</div><script>x</script></div>' -> text "Một & hai\n\nba"
// page without .chuong-content, and one with an empty .chuong-content -> SourceLayoutChanged

// owns: same cases as webnovel-vn (https only, host look-alikes and "@" refused, custom base accepted)
```

- [ ] **Step 3: Chạy, thấy hỏng**

Run: `npx vitest run src/core/sources/truyenhh-com.test.ts`
Expected: FAIL vì chưa có module.

- [ ] **Step 4: Viết `truyenhh-com.ts`**

Selector theo bảng trong spec. Các điểm test không tự nói ra:
- Tên truyện: bỏ `.screen-reader-text` trước khi lấy chữ.
- `search`: tác giả là `span` có `.fa-feather-alt`, số chương là `span` có `.fa-list-ol` (bỏ dấu chấm hàng nghìn). Không có `.sr-list` thì phải có `.empty-search-state`, nếu không là `SourceLayoutChanged`.
- `toc`: `data-total` của `.truyen-detail` lớn hơn số dòng của trang 1 mà không có `.chuong-pager` thì `SourceLayoutChanged`, trước khi gọi `onPage`.
- `chapter`: bỏ `script, style, .th-qc, .th-aff-slot` trong `.chuong-content`. Không bao giờ trả `locked`, vì chưa biết HTML của chương khoá; ghi comment điều này.

- [ ] **Step 5: Chạy lại, kèm kiểm kiểu**

Run: `npx vitest run src/core/sources && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit** `feat(sources): module nguồn truyenhh.com`

---

