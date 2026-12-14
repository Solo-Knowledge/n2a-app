### Task 3: Nguồn `webnovel-vn`, fixture, test mạng

**Files:**
- Create: `scripts/capture-fixtures-webnovel.mjs`, `src/core/sources/webnovel-vn.ts`, `src/core/sources/index.ts`, `src/core/sources/fixtures/webnovel-vn/{home,search,search-empty,story,toc-last,chapter-open,chapter-locked}.html`, `src/core/sources/fixtures/webnovel-vn/robots.txt`
- Test: `src/core/sources/webnovel-vn.test.ts`, `src/core/sources/webnovel-vn.network.test.ts`
- Modify: `AGENTS.md` (fixture không chứa văn bản thật; `npm run test:network` gồm test nguồn)

**Interfaces:**
- Consumes: `Source`, `SourceCtx`, `PoliteClient`, lỗi nguồn (Task 2).
- Produces:
  - `makeWebnovelVn(base?: string): Source` (mặc định `https://webnovel.vn/`; `id = "webnovel-vn"`, `name = "webnovel.vn"`).
  - `builtinSources(env?: Record<string, string | undefined>): Source[]`. Chỉ khi `env.N2A_E2E === "1"` thì đọc `env.N2A_SOURCE_BASE_WEBNOVEL_VN` làm `base` (e2e); bản người dùng không bao giờ đặt `N2A_E2E`.
  - `sourceById(id: string, env?): Source` (không có → `InputError`).

- [ ] **Step 1:** Viết `scripts/capture-fixtures-webnovel.mjs`:
  - Tải `/`, `/tim-kiem/?tukhoa=huyền giám`, `/tim-kiem/?tukhoa=zzqxw`, `/huyen-giam-tien-toc/`, `/huyen-giam-tien-toc/182/`, `/huyen-giam-tien-toc/chuong-1/`, `/huyen-giam-tien-toc/chuong-3000/`, `/robots.txt`. Dùng UA `n2a/<package version>` và nghỉ 2 s giữa các lượt.
  - Bỏ `<script>`/`<style>`.
  - Thay nội dung `#chapter-c` của chương mở bằng 12 đoạn "Đoạn giả số N. …" nối bằng `<br><br>`, và thay mọi mô tả truyện (khối mô tả, `meta description`, `og:description`) bằng "Mô tả giả.".
  - Chạy tay một lần, commit kết quả. Kiểm bằng mắt rằng không còn câu văn truyện thật: `grep -c "Lục Giang Tiên"` trên `chapter-open.html` phải là 0.
- [ ] **Step 2: Viết test hỏng** `webnovel-vn.test.ts` (một `PoliteClient` có `fetch` giả phát fixture theo đường dẫn):
  - `suggestions gives Bảng xếp hạng and Truyện mới ra mắt, not Sách hội viên`: hai hàng đúng tên, mỗi hàng ≥ 5 mục, mục đầu có `url` tuyệt đối, `name`, `cover`.
  - `search encodes the query and an empty query makes no request` (Review Focus 3): `search("  huyền giám & co  ")` gọi `/tim-kiem/?tukhoa=huy%E1%BB%81n%20gi%C3%A1m%20%26%20co` hoặc dạng `+` tương đương; `search("   ")` trả `[]` mà không gọi `fetch`.
  - `search with no hits returns [] (search-empty), a page without the result list throws SourceLayoutChanged`.
  - `story reads name, author, cover, description, genres and an approximate chapter count from data-max`: `chaptersApprox === true`, `chapters === 182 * 20`.
  - `toc walks every page in order`: fixture `story` cho trang 1, `toc-last` cho trang 182, các trang giữa trả lại `story`. `onPage` gọi 182 lần với `page` 1..182, `pages === 182`, mục cuối của trang 182 có `index === 3635`.
  - `an open chapter gives its paragraphs; a locked one gives locked`: văn bản có 12 đoạn ngăn bởi dòng trống, không còn thẻ, đã giải mã thực thể.
  - `a chapter page without #chapter-c throws SourceLayoutChanged`.
  - `owns accepts https://webnovel.vn/... only` (không nhận `http://`, `file://`, host khác; với `base` e2e thì nhận đúng base đó).
- [ ] **Step 3:** Chạy `npx vitest run src/core/sources/webnovel-vn.test.ts` → FAIL.
- [ ] **Step 4:** Cài đặt `webnovel-vn.ts` theo spec 4.3: bộ chọn bắt buộc (thiếu → `SourceLayoutChanged`), đọc văn bản chương từ `#chapter-c` (`<br>` → xuống dòng, gộp dòng trống), lọc rác thấy trong fixture.
- [ ] **Step 5:** Viết `webnovel-vn.network.test.ts` theo spec 4.3 (đề xuất có ≥ 1 hàng không rỗng; tìm "huyền giám" có kết quả; chương 1 `ok` ≥ 1.000 ký tự; chương 3000 `locked`). Chạy `npm run test:network -- webnovel` → PASS (cần mạng; ghi kết quả vào commit message).
- [ ] **Step 6:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 7:** Commit `feat(sources): nguồn webnovel-vn, fixture đã thay nội dung, test mạng`.

