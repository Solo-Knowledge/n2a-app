### Task 8: Giao diện

**Files:**
- Modify: `src/renderer/src/view.ts`, `StoryScreen.tsx`, `ChapterDrawer.tsx`, `LibraryScreen.tsx`, `StoryDetail.tsx`, `styles.css`; `JobsScreen.tsx` nếu nó hiện `DownloadStatus`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `storyInfo` (Task 3), các lệnh và `DownloadStatus` (Task 7).
- Produces, trong `view.ts`:

```ts
export type FetchLine = { tone: "run" | "wait" | "paused" | "error"; text: string; action: "pause" | "resume" };
/** null = nothing left to do: the line of the last check is shown instead. */
export function fetchLine(s: FetchLineStory, d: DownloadStatus | undefined, sourceName: string, clock: (ms: number) => string): FetchLine | null;
/** "Mục lục 3/12 trang · Nội dung 37/150 chương"; no toc part once it is done, no page count when unknown. */
export function fetchProgress(s: FetchLineStory): string;
export function stopText(stop: { kind: StopKind; message: string; retryAt: number | null }, sourceName: string, clock: (ms: number) => string): string;
```

  `FetchLineStory` là phần `storyInfo` cần dùng: `paused`, `tocDone`, `tocNext`, `tocPages`, `fetchError`, `fetchCounts`, `sourceStop`, `checkWanted`, `selectedPending`.

- [ ] **Step 1: Viết test hỏng** cho `view.ts`, câu chữ chính xác:

| Tình trạng | `text` | `tone` / `action` |
|---|---|---|
| Đang đọc mục lục | `Đang tải mục lục 3/12` | run / pause |
| Đang tải chương | `Đang tải chương 38/150` | run / pause |
| Kiểm, đồng bộ | câu của `sourceWorkText` hiện có, thêm `Đang ` | run / pause |
| Chờ sau 429 | `truyenhh.com giới hạn lượt tải · thử lại lần 1/2 lúc 10:41` | wait / pause |
| Chờ sau lỗi mạng | `Không kết nối được truyenhh.com · thử lại lần 2/2 lúc 10:41` | wait / pause |
| Còn việc, chưa tới lượt | `Đang chờ tới lượt` | wait / pause |
| Người dùng dừng, còn việc | `Đã dừng · ` + `fetchProgress` | paused / resume |
| Người dùng dừng, không còn việc | `Đã dừng · không tự kiểm và không tải chương mới` | paused / resume |
| Dừng `limited` | `truyenhh.com giới hạn lượt tải · nên thử lại sau 10:52` (không có giờ thì bỏ vế sau) | error / resume |
| Dừng `network` | `Mất kết nối tới truyenhh.com` | error / resume |
| Dừng `refused` | `truyenhh.com từ chối n2a` | error / resume |
| Dừng `layout`, hoặc `fetchError` | nguyên văn `message` / `fetchError` | error / resume |
| Người dùng không dừng và không còn việc, kể cả khi nguồn đang dừng | `null` | |

  Người dùng đã dừng thì câu "Đã dừng" thắng câu dừng nguồn. Truyện không còn việc thì không hiện dấu dừng của nguồn.
- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài `view.ts`**, chạy lại. Expected: PASS.
- [ ] **Step 4: Màn hình truyện.** Một khối trạng thái thay cho `tocLine`, `fetch-alert` và dòng Dừng của kiểm/đồng bộ: `text`, `fetchProgress` khi là lỗi, và một nút **Dừng** (`Square`) hoặc **Tiếp tục** (`Play`), `role="status"`, lỗi là `role="alert"`. "N chương lỗi · Thử lại" giữ nguyên. Nhãn `Tự kiểm` thành `Tự kiểm mỗi ngày`. Nút Kiểm tra chương mới không bị khoá khi truyện đang dừng.
- [ ] **Step 5: Chọn chương.** Nút **Tải nội dung** sau Tạo audio, chỉ với truyện có nguồn. Thông báo: `Đã đưa N chương vào hàng chờ tải.`, thêm ` Bỏ qua M chương đã có nội dung hoặc không lấy từ nguồn.` khi M > 0; N = 0 thì là cảnh báo. Bỏ chọn sau khi gửi. Khung chương `chua-tai` có nút chính **Tải chương này**; chương khoá giữ "Thử mở lại".
- [ ] **Step 6: Thư viện.** Thẻ truyện có nhãn `Đang dừng` khi `fetchLine` là paused hoặc error. Đầu trang, mỗi nguồn dừng mà `waitingChecks > 0` một dòng: `stopText` + ` · còn N truyện chưa kiểm` và nút **Tiếp tục kiểm tra** (`resumeSource`).
- [ ] **Step 7: Khung chi tiết Discover.** Lỗi khi lưu hiện tại chỗ (`role="alert"`) kèm nút **Thử lại**, thay cho thông báo nổi.
- [ ] **Step 8:** `npm run typecheck && npx vitest run src/renderer && npm run build:app`. Expected: PASS.
- [ ] **Step 9: Commit** `feat(ui): nút Dừng, Tiếp tục, Tải nội dung và câu báo rõ lý do`.

