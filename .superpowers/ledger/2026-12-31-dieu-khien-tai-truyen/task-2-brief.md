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

