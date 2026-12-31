### Task 6: Lưu truyện dùng thông tin vừa xem

**Files:**
- Modify: `src/core/library/downloads.ts` (`saveFromSource`), `src/main/api.ts` (`discoverStory`, `discoverSave`)
- Test: `src/core/library/downloads.test.ts` hoặc file đang test `saveFromSource`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `saveFromSource(lib, source, url, ctx, seen?: { info: StoryInfo; cover?: Uint8Array })`. Có `seen.info` thì không gọi `source.story`; có `seen.cover` thì không gọi `getBytes`.
- `api.ts` giữ tối đa 50 `StoryInfo` theo `${sourceId} ${url}`, cũ nhất bị bỏ; ảnh lấy từ `coverCache`.

- [ ] **Step 1: Viết test hỏng.**
  - `saving a story just viewed makes no request, cover included`.
  - `saving works while the source is stopped: the story waits with its toc not read and the stop stays`.
  - `without a viewed story it reads the page with background priority` (để có đủ 2 lần thử lại).
  - `the renderer cannot choose the name`: tham số thừa của `discoverSave` bị bỏ qua.
- [ ] **Step 2:** `npx vitest run src/core/library src/main/controller.test.ts -t "sav"`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4:** chạy lại lệnh ở Step 2 không có `-t`, và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(discover): lưu truyện không gọi lại trang vừa xem`.

