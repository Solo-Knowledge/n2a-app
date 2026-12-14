### Task 2: Các chỗ ghi cột mới, nhãn chương và nhóm

**Files:**
- Modify: `src/core/library/library.ts`:
  - `storeFetchedText`, `appendTocEntries`, `deleteChapter`, `nextPendingChapter`, `downloadWork`;
  - `chapterStatus`, kiểu `ChapterStatus`;
  - `storyInfo`.
- Modify: `src/core/library/story-page.ts` (`GroupInput`, `chapterGroup`)
- Test: `src/core/library/sourced.test.ts`, `src/core/library/story-page.test.ts`

**Interfaces:**
- Produces:
  - `ChapterStatus` thêm `gone: boolean` (`gone_at !== null`), `conflict: boolean` (`conflict_hash !== null`), `isNew: boolean`.
  - `storyInfo` thêm:
    - `autoCheck: boolean`, `autoAudio: boolean`;
    - `checkedAt: number | null`, `checkError: string | null`, `checkWanted: boolean`;
    - `newChapters: number` (`COUNT(is_new)`);
    - `removedCount: number` (số dòng `source_removed` của truyện).
  - `GroupInput` thêm `gone?: boolean; conflict?: boolean` (tuỳ chọn, để code cũ gọi được).
  - `Library.storeFetchedText(chapterId, text)` ghi thêm `source_hash = sha256(text)`. Nếu `auto_audio = 1` thì gọi `addToAutoJob` và đặt `auto_audio = 0` trong cùng lệnh. Trả kiểu cũ (`boolean`).

- [ ] **Step 1: Viết test hỏng** trong `sourced.test.ts`:
  - `"storeFetchedText records source_hash"`: lưu văn bản, kiểm `source_hash = text_hash`.
  - `"updateChapter leaves source_hash, so the chapter counts as edited"`: kiểm `text_hash ≠ source_hash` sau khi sửa.
  - `"appendTocEntries records source_title"`.
  - `"deleting a sourced chapter writes a tombstone; deleting a hand-added one does not"`.
  - `"nextPendingChapter and downloadWork skip a chua-tai chapter with gone_at"`.
  - `"a chapter with auto_audio gets into the auto job when its text is stored, once"`: đặt `auto_audio = 1` bằng SQL, `storeFetchedText`; có đúng 1 `job_items` trong job `kind = 'auto'`, và cờ về 0. Kiểm cả khi `settings.auto_job = 0`.
  - `"chapterStatus exposes gone, conflict and isNew"`.

  Trong `story-page.test.ts`:
  - `"conflict goes to attn"`: `{ state: "co-audio", fetch: null, job: null, conflict: true }` → `"attn"`.
  - `"gone without text goes to attn, gone with text keeps its audio group"`:
    - `{ fetch: "bi-khoa", gone: true }` → `"attn"`;
    - `{ fetch: "chua-tai", gone: true }` → `"attn"`;
    - `{ state: "co-audio", fetch: null, gone: true }` → `"ok"`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/sourced.test.ts src/core/library/story-page.test.ts`. Mong đợi: FAIL.

- [ ] **Step 3: Sửa `chapterGroup`.** Thứ tự xét mới:
  1. `conflict` → `attn`;
  2. `gone && fetch !== null` → `attn`;
  3. rồi các luật cũ (`bi-khoa` → `locked`, …).

  Sửa các hàm của Library ở phần Interfaces. Trong `deleteChapter`, chèn bia mộ bằng `INSERT OR IGNORE INTO source_removed` trong giao dịch có sẵn, chỉ khi `ch.source_url !== null` và truyện có `source`.

- [ ] **Step 4: Chạy lại** hai file test và `npx vitest run src/core/library`. Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): source_hash, bia mộ, nhãn không còn ở nguồn và khác nguồn`.

---

