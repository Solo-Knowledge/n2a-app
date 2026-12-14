### Task 4: `Library.applyToc` — áp dụng mục lục trong một giao dịch

**Files:**
- Modify: `src/core/library/library.ts`
- Test: `src/core/library/sourced.test.ts`

**Interfaces:**
- Consumes: `tocTrustProblem`, `planTocApply` (Task 3).
- Produces:

```ts
export type TocApplyResult = { added: number; retitled: number; gone: number; back: number; reordered: boolean; skippedAudio: number; renameWarnings: string[] };
applyToc(storyId: number, entries: TocEntry[], sourceName: string): Promise<TocApplyResult | { untrusted: string }>;
```

- Trong **một** `db.tx`, đọc lại `known` và `removed` bên trong giao dịch:
  - chạy `tocTrustProblem`; không `null` thì trả `{ untrusted: "<sourceName>: " + lý do }` và không ghi gì;
  - chèn chương mới: `fetch_state = 'chua-tai'`, `text_hash = ''`, `source_title`, `is_new = 1`. `auto_audio = 1` cho tối đa `AUTO_AUDIO_CAP` chương mới đầu tiên khi `stories.auto_audio = 1`; phần còn lại đếm vào `skippedAudio`;
  - cập nhật `title`/`source_title`, `gone_at = now` / `NULL`;
  - ghi lại `position` theo `plan.order`;
  - `checked_at = now`, `check_error = NULL`, `check_wanted = 0`.
- Sau giao dịch: gọi `syncNames(storyId)` nếu có `retitle` với `title` khác null, hoặc `reordered`. Cảnh báo đi vào `renameWarnings`.

- [ ] **Step 1: Viết test hỏng:**
  - `"applyToc adds, retitles, marks gone and reorders in one go; out/ files are renamed"`:
    - truyện từ nguồn có 3 chương, chương 2 có audio giả (ghi file `.mp3`/`.srt` vào `out/` như các test có sẵn làm);
    - mục lục mới: đổi tiêu đề chương 2, bỏ chương 3, thêm chương 4;
    - kiểm: DB đúng; file audio chương 2 mang tên mới; `is_new = 1` ở chương 4; `checked_at` được ghi.
  - `"untrusted toc writes nothing"`: so toàn bộ `SELECT * FROM chapters` trước và sau.
  - `"a chapter deleted after the toc was read is not added back"`: xoá chương (có bia mộ) **rồi** gọi `applyToc` với mục lục còn chứa nó.
  - `"a title renamed by the user after the toc was read is kept"`.
  - `"auto_audio: only the first 50 new chapters are flagged, skippedAudio counts the rest"`: 60 mục mới, `stories.auto_audio = 1`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/sourced.test.ts`. Mong đợi: FAIL.

- [ ] **Step 3: Viết `applyToc`.**

- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): áp dụng mục lục nguồn trong một giao dịch`.

---

