### Task 3: Logic thuần `source-sync.ts`

**Files:**
- Create: `src/core/library/source-sync.ts`
- Test: `src/core/library/source-sync.test.ts`

**Interfaces:**
- Produces:

```ts
export type KnownChapter = { id: number; position: number; sourceUrl: string | null; title: string; sourceTitle: string | null; gone: boolean };
export type TocApplyPlan = {
  add: { url: string; title: string; afterId: number | null }[]; // afterId chỉ để tính thứ tự; chương mới là chương neo
  retitle: { id: number; title: string | null; sourceTitle: string }[]; // title null = giữ tiêu đề người dùng
  gone: number[];   // id gắn gone_at
  back: number[];   // id bỏ gone_at
  order: (number | { url: string })[]; // thứ tự cuối cùng của mọi chương: id cũ hoặc url của chương mới
  reordered: boolean;
};
export function tocTrustProblem(entries: TocEntry[], known: KnownChapter[]): string | null;
export function planTocApply(known: KnownChapter[], entries: TocEntry[], removed: Set<string>): TocApplyPlan;
export type SyncDecision = "same" | "kept-edit" | "update" | "conflict";
export function syncDecision(h: string, textHash: string, sourceHash: string | null): SyncDecision;
export const CHECK_INTERVAL_MS: number; export const DUE_SCAN_MS: number; export const AUTO_AUDIO_CAP: number; export const TRUST_MIN_RATIO: number;
```

- `tocTrustProblem`: trả `null` nếu tin được, ngược lại trả câu lý do. Mục lục không tin được khi một điều sau đúng:
  - mục lục rỗng;
  - có `url` trùng;
  - `matched < TRUST_MIN_RATIO × known_live`, trong đó `known_live` = số chương có `sourceUrl` và không `gone`, còn `matched` = số `url` của mục lục khớp với chương đó. Chỉ xét khi `known_live > 0`.

  Câu lý do: `Mục lục trả về ít chương bất thường (${matched}/${known_live}), n2a không áp dụng thay đổi. Có thể trang đã đổi giao diện.` Bên gọi thêm tên nguồn vào đầu câu.
- `planTocApply`, thuật toán thứ tự (spec 4.3 bước 3):

```
neo   = chương có sourceUrl ∈ mục lục và url ∉ removed   (gồm cả chương đang gone mà nay có lại → back)
mới   = mục có url ∉ known và ∉ removed
trôi  = chương còn lại (sourceUrl null, hoặc không có trong mục lục → gone nếu chưa gone)
Duyệt known theo position: gán mỗi chương trôi vào "nhóm" của chương neo gần nhất phía trước (hoặc nhóm đầu nếu chưa có neo).
order = nhóm đầu, rồi với mỗi mục lục theo thứ tự nguồn: chương neo/mới của mục đó, tiếp theo là nhóm trôi của nó (nếu là neo).
reordered = order (chỉ phần id cũ) khác thứ tự hiện tại, hoặc có chương mới không nằm ở cuối.
```

- `retitle`:
  - mục có `title ≠ sourceTitle` → `{ id, sourceTitle: mới, title: chương.title === chương.sourceTitle ? mới : null }`;
  - `sourceTitle` null (chương 6a trước migration không có) thì coi như bằng `title`.
  - Tiêu đề mục lục được NFC + trim. Rỗng thì bỏ qua mục đó cho phần tiêu đề.
- `syncDecision`: theo đúng bảng spec 4.5, xét theo thứ tự `h === textHash` → `same`; `h === sourceHash` → `kept-edit`; `textHash === sourceHash` → `update`; còn lại → `conflict`.

- [ ] **Step 1: Viết test hỏng** (dùng `known` dựng bằng tay, `entries` như `TocEntry`):
  - `tocTrustProblem`:
    - rỗng → có lý do;
    - url trùng → có lý do;
    - 4/10 khớp → có lý do chứa `"(4/10)"`;
    - 5/10 → `null`;
    - truyện chưa có chương từ nguồn → `null`.
  - `planTocApply`:
    - `"new entries at the end are added in source order"`;
    - `"an entry inserted in the middle lands in source order"`: `order` đặt nó giữa; `reordered = true`;
    - `"a tombstoned url is not added"`;
    - `"a missing chapter becomes gone and keeps its place after its anchor"`;
    - `"a gone chapter that reappears is back"`;
    - `"reversed source order: anchors follow the source, a hand-added chapter follows the anchor before it"`;
    - `"a hand-added chapter before every anchor stays first"`;
    - `"retitle: user title untouched gives the new title; user-renamed keeps theirs (title null)"`;
    - `"unchanged toc gives an empty plan with reordered false"`.
  - `syncDecision`: bốn dòng của bảng, cộng `sourceHash = null` với văn bản khác → `conflict`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/source-sync.test.ts`. Mong đợi: FAIL (module chưa có).

- [ ] **Step 3: Viết `source-sync.ts`** với các chữ ký ở trên. Chỉ import kiểu `TocEntry`.

- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): quy tắc thuần cho kiểm tra và đồng bộ với nguồn`.

---

