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

