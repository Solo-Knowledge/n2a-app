# Nguồn truyện truyenhh.com Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm truyenhh.com làm nguồn thứ hai của Discover: đề xuất, tìm kiếm, chi tiết, mục lục, tải chương.

**Architecture:** Một module `Source` mới trong `src/core/sources/`, cùng hợp đồng với `webnovel-vn.ts`; `core/library`, `src/main` và `src/renderer` không đổi. `PoliteClient` có thêm cờ `ignoreRobots` mà chỉ tìm kiếm của nguồn này dùng, và `parseRobots` hiểu `*` và `$`.

**Tech Stack:** TypeScript, `node-html-parser` (đã có), vitest, playwright-core (e2e).

**Spec:** `docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md`

## Global Constraints

- Làm trên nhánh `nguon-truyenhh`, tạo từ `main`. Không sửa gì trong `.github/workflows/`.
- truyenhh.com có thể chặn IP của máy CI (403 hoặc trang thử thách). Khi đó **không** đổi user-agent, dùng proxy hay lách cách khác. Ở Task 2 thì dừng và báo blocker, không tự bịa HTML; ở network test của Task 4 thì ghi vào PR là chưa chạy được và làm tiếp.
- Không thêm dependency. `node-html-parser` chỉ import trong `src/core/sources/`; `core/sources` không import `core/library`.
- User-agent luôn là `n2a/<phiên bản>`, không giả trình duyệt.
- `ignoreRobots` chỉ xuất hiện ở `search` của `truyenhh-com.ts`, cho `/?s=`.
- Fixture **không chứa văn bản truyện thật**: thân chương là "Đoạn giả số N…", mô tả là "Mô tả giả.".
- Chữ hiện cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.

## Review Focus

1. Truyện hơn 50 chương mà không đọc được phân trang: phải báo lỗi, không lưu mục lục bị cụt (Task 3).
2. Từ khoá có `&`, `#`, `+`: phải được mã hoá, không làm đứt địa chỉ (Task 3).
3. Trang chặn trả HTTP 200 thay cho kết quả hay chương: phải báo `SourceLayoutChanged`, không hiện "không có kết quả" và không lưu thành chương (Task 3).
4. Khối quảng cáo nằm trong thân chương: không được lọt vào văn bản đem đọc (Task 3).
5. Tìm kiếm bị chuyển hướng sang đường dẫn bị cấm khác: ngoại lệ không đi theo chuyển hướng (Task 1).

---

### Task 1: `robots.txt`: ký tự đại diện và ngoại lệ có chủ ý

**Files:**
- Modify: `src/core/sources/robots.ts`, `src/core/sources/http.ts`
- Test: `src/core/sources/robots.test.ts`, `src/core/sources/http.test.ts`

**Interfaces:**
- Produces: `PoliteClient.getText(url: string, o: ReqOpts & { ignoreRobots?: true })`, kiểu trả về không đổi. `parseRobots(text, agent)` giữ nguyên chữ ký.

- [ ] **Step 1: Viết test hỏng cho `parseRobots`**

```ts
test("* matches any run of characters, $ anchors the end, other characters are literal", () => {
  const ok = parseRobots("User-agent: *\nAllow: /wp-content/uploads/\nDisallow: /?s=*\nDisallow: *?replytocom\nDisallow: */attachment/*\nDisallow: /*.pdf$\n", "n2a");
  expect(ok("/?s=abc")).toBe(false);
  expect(ok("/xs=abc")).toBe(true); // "?" is not a wildcard
  expect(ok("/a/?replytocom=1")).toBe(false);
  expect(ok("/a/attachment/b")).toBe(false);
  expect(ok("/a/b.pdf")).toBe(false);
  expect(ok("/a/b.pdf?x=1")).toBe(true);
  expect(ok("/truyen/a/?tc=2")).toBe(true);
  expect(ok("/wp-content/uploads/a.jpg")).toBe(true);
});
```

- [ ] **Step 2: Viết test hỏng cho `ignoreRobots`** trong `http.test.ts`, dùng `rig` sẵn có với robots `User-agent: *\nDisallow: /?s=*\nDisallow: /w/`

```ts
test("ignoreRobots lets that one request through; the next one still follows robots.txt")
// getText("https://a.test/?s=x", { priority: "interactive", ignoreRobots: true }) resolves "hi"
// the same url without the flag rejects with SourceRefused

test("ignoreRobots keeps the gap and the User-Agent")
// two ignoreRobots calls in a row start >= 1000 ms apart; every call has ua "n2a/1.2.3"

test("ignoreRobots does not follow a redirect into a disallowed path")
// /?s=x answers 302 to /w/x -> rejects with SourceRefused, and /w/x is never requested
```

- [ ] **Step 3: Chạy, thấy hỏng**

Run: `npx vitest run src/core/sources/robots.test.ts src/core/sources/http.test.ts`
Expected: các test mới FAIL, test cũ PASS.

- [ ] **Step 4: Sửa `robots.ts`**

Khớp luật bằng cách tách theo `*` rồi dò từng mảnh bằng `indexOf` từ trái sang (không dựng `RegExp` từ dữ liệu của trang). `$` chỉ có nghĩa ở cuối luật: mảnh cuối phải nằm đúng cuối đường dẫn. Luật dài nhất vẫn thắng, bằng nhau thì `Allow`.

- [ ] **Step 5: Sửa `http.ts`**

Chuyển `ignoreRobots` qua `get` tới `run`. Trong `run`, chỉ bỏ qua `allowed()` ở lượt đầu (`hops === 0`); sau chuyển hướng thì kiểm như thường. `getBytes` không nhận cờ này.

- [ ] **Step 6: Chạy lại lệnh ở Step 3**

Expected: PASS toàn bộ.

- [ ] **Step 7: Commit** `feat(sources): robots.txt hiểu ký tự đại diện, thêm ngoại lệ ignoreRobots`

---

### Task 2: Fixture của truyenhh.com

**Files:**
- Create: `scripts/capture-fixtures-truyenhh.mjs`, `src/core/sources/fixtures/truyenhh-com/*`

**Interfaces:**
- Produces: các file `robots.txt`, `home.html`, `search.html`, `search-empty.html`, `story.html`, `story-long.html`, `toc-last.html`, `chapter-open.html`.

- [ ] **Step 1: Viết script**, theo khuôn của `scripts/capture-fixtures-webnovel.mjs` (cùng user-agent, nghỉ 2 giây giữa hai lượt, bỏ qua đường dẫn bị `robots.txt` cấm). Riêng `/?s=` được miễn, kèm comment dẫn tới spec.

| File | Đường dẫn |
|---|---|
| `home` | `/` |
| `search` | `/?s=` + `encodeURIComponent("ngôn triều mộ")` |
| `search-empty` | `/?s=zzqqxxyy` |
| `story` | `/truyen/tien-nhiem-deu-la-alpha/` (10 chương, không phân trang) |
| `story-long` | `/truyen/muc-than-ky/` (1.988 chương, 40 trang) |
| `toc-last` | `/truyen/muc-than-ky/?tc=40` |
| `chapter-open` | `/truyen/tien-nhiem-deu-la-alpha/chuong-1/` |

Làm sạch mỗi trang:
- Trong `<body>` chỉ giữ `#th-main`. Riêng `home` chỉ giữ `.home-decu` và `.home-hot` bên trong đó.
- Bỏ `script, style, svg, noscript, link, iframe, form, .cmt-wrap, .th-aff-slot`.
- Các thẻ meta mô tả, `.truyen-intro-body` và `.sr-intro` thành "Mô tả giả.".
- `.chuong-content` của `chapter-open` thành 12 thẻ `<p>Đoạn giả số N. Đây là văn bản giả dùng cho thử nghiệm.</p>`; thiếu `.chuong-content` thì script báo lỗi.

- [ ] **Step 2: Chạy script**

Run: `node scripts/capture-fixtures-truyenhh.mjs`
Expected: 7 dòng `saved …`.

- [ ] **Step 3: Kiểm không còn văn bản thật**

Run: `grep -rlE "Hạ Lâm|Khải Ân|Beta chính hiệu|Tần Mục|Đại Khư" src/core/sources/fixtures/truyenhh-com; grep -c "Đoạn giả số" src/core/sources/fixtures/truyenhh-com/chapter-open.html`
Expected: lệnh đầu không in gì, lệnh sau in số lớn hơn 0. Đọc lướt thêm từng file để chắc chắn.

- [ ] **Step 4: Commit** `test(sources): fixture truyenhh.com đã thay nội dung`

---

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

### Task 4: Đăng ký nguồn, e2e và tài liệu

**Files:**
- Modify: `src/core/sources/index.ts`, `scripts/e2e/flows/run-all.mjs`, `README.md`, `AGENTS.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`
- Create: `src/core/sources/index.test.ts`, `src/core/sources/truyenhh-com.network.test.ts`, `scripts/e2e/flows/discover-truyenhh.mjs`

**Interfaces:**
- Consumes: `makeTruyenhhCom` (Task 3).
- Produces: `builtinSources(env)` trả `[webnovel-vn, truyenhh-com]`. Với `N2A_E2E=1`, nguồn không có biến địa chỉ gốc (`N2A_SOURCE_BASE_WEBNOVEL_VN`, `N2A_SOURCE_BASE_TRUYENHH_COM`) bị bỏ khỏi danh sách. Nhờ vậy e2e không bao giờ gọi trang thật và các flow webnovel cũ không phải sửa.

- [ ] **Step 1: Viết test hỏng**

```ts
const ids = (env: Record<string, string>) => builtinSources(env).map((s) => s.id);
const T = "http://127.0.0.1:5000/";
expect(ids({})).toEqual(["webnovel-vn", "truyenhh-com"]);
expect(ids({ N2A_SOURCE_BASE_TRUYENHH_COM: T })).toEqual(["webnovel-vn", "truyenhh-com"]);
expect(builtinSources({ N2A_SOURCE_BASE_TRUYENHH_COM: T })[1]!.owns(`${T}a/`)).toBe(false);
expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_WEBNOVEL_VN: T })).toEqual(["webnovel-vn"]);
expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_TRUYENHH_COM: T })).toEqual(["truyenhh-com"]);
expect(ids({ N2A_E2E: "1" })).toEqual([]);
```

Run: `npx vitest run src/core/sources/index.test.ts`
Expected: FAIL.

- [ ] **Step 2: Sửa `index.ts`**, rồi chạy `npx vitest run src/core/sources src/main src/core/library`

Expected: PASS.

- [ ] **Step 3: Viết network test** (cùng khuôn `webnovel-vn.network.test.ts`): đề xuất có hàng không rỗng; tìm "tiền nhiệm đều là alpha" có đúng địa chỉ truyện; truyện có 10 chương; chương 1 là `ok` và dài ít nhất 1.000 ký tự.

Run: `npm run test:network -- truyenhh`
Expected: PASS với trang thật.

- [ ] **Step 4: Viết flow `discover-truyenhh.mjs`**

Server nhỏ ngay trong file phục vụ fixture trên 127.0.0.1 (`/`, `/?s=`, trang truyện ngắn, `chuong-1` đến `chuong-10` đều trả `chapter-open.html`, ảnh trả webp nhỏ như `fixture-server.mjs`) và đổi `https://truyenhh.com/` thành địa chỉ của nó. Đặt `N2A_E2E=1`, `N2A_SOURCE_BASE_TRUYENHH_COM`, `N2A_SOURCE_MIN_GAP_MS=20`. Kiểm:
1. Discover hiện "Đề cử hôm nay" và "Truyện hot".
2. Tìm "ngôn triều mộ", mở "Tiền Nhiệm Đều Là Alpha", bấm "Lưu vào thư viện".
3. Trong 60 giây, `library.db` có 10 chương `fetch_state IS NULL`, văn bản bắt đầu bằng "Đoạn giả số 1", và không có job nào.

Thêm `"discover-truyenhh"` ngay sau `"discover"` trong `run-all.mjs`.

- [ ] **Step 5: Build rồi chạy ba flow liên quan**

Run (từng nhóm; ba flow dùng thư mục tạm riêng nên chạy song song được):

```bash
export N2A_OUT_DIR=dist
npm run build:app & npm run build:e2e-tools & wait
for f in discover discover-truyenhh source-check; do N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/$f.mjs > /tmp/n2a-$f.log 2>&1 & done; wait
tail -n 3 /tmp/n2a-discover.log /tmp/n2a-discover-truyenhh.log /tmp/n2a-source-check.log
```

Expected: mỗi log kết thúc bằng `… OK (… ms)`.

- [ ] **Step 6: Cập nhật tài liệu**

- `README.md`: Discover hiện có webnovel.vn và truyenhh.com.
- `AGENTS.md`, mục "Story sources": module, fixture, script lấy fixture và biến môi trường mới; `ignoreRobots` chỉ dành cho tìm kiếm của truyenhh.com; luật bỏ nguồn thiếu địa chỉ gốc khi `N2A_E2E=1`.
- `docs/ROADMAP.md`: §3 "Nguồn truyện" thêm "Ngoại lệ: tìm kiếm truyenhh.com (`/?s=`) bỏ qua `robots.txt`, chỉ khi người dùng bấm Tìm; người dùng chấp nhận rủi ro vì dùng cá nhân (2026-12-28)"; "Sau này" ghi đã có truyenhh.com; thêm một dòng nhật ký 2026-12-28.
- `docs/thiet-ke-he-thong.md`: thêm dòng cho `truyenhh-com.ts` và `html.ts`, sửa dòng `http.ts` và `index.ts`.
- Spec: phần Kiểm thử ghi theo luật bỏ nguồn thiếu địa chỉ gốc.

- [ ] **Step 7: Kiểm toàn bộ**

Run: `N2A_OUT_DIR=dist npm run check`, sau đó `xvfb-run -a npm run test:e2e:app` và `xvfb-run -a npm run test:e2e:flows`
Expected: tất cả thoát với mã 0.

- [ ] **Step 8: Commit** `feat(discover): thêm nguồn truyenhh.com`
