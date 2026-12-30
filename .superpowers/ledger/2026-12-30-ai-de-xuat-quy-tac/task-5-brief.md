### Task 5: Tab "AI đề xuất"

**Files:**
- Create: `src/renderer/src/ProposalsTab.tsx`
- Modify: `src/renderer/src/CleanDialog.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: Task 4; `useCloseGuard`, `useUi`, `useLive` (`keep: true`), `FilterTabs`.
- Produces trong `view.ts` (thuần, có test):

```ts
export function sendQuestion(p: { phrases: number; calls: number; provider: string }): string;
// 'Gửi 214 cụm kèm câu trích tới Gateway chat trong 4 lượt gọi?'
export function proposalPlaces(p: { count: number; chapters: number }): string; // '214 chỗ, 87 chương'
export type ProposalDraft = { value: string; on: boolean };
/** Drafts after a reload: what the user changed stays, new items get their default, gone items leave. */
export function mergeDrafts(old: Record<string, ProposalDraft>, pending: Proposal[]): Record<string, ProposalDraft>;
```

Hành vi:

- Bố cục theo hình trong spec. Nhãn tab "AI đề xuất" kèm số mục chờ duyệt. Tên ý: "Cách đọc", "Sửa chữ", "Cắt". Mục không chắc ghi "AI không chắc". Ô chữ có `aria-label` gồm cụm từ; "Cắt" không có ô.
- "Tìm đề xuất": đang quét ("Đang quét các chương…") → hỏi `sendQuestion` → "Đang hỏi AI, lượt 2/4…" và danh sách dài thêm sau mỗi lượt. Nút "Huỷ" ở mọi bước. Lượt lỗi thì dừng, báo lỗi, giữ kết quả đã có. Không có cụm: "Không tìm thấy cụm nào cần xét." Xong mà còn dư: "Còn N cụm chưa xét, bấm Tìm đề xuất để xét tiếp."
- Trạng thái chạy nằm ở `CleanDialog`, nên đổi tab không huỷ; đóng hộp thoại thì huỷ bằng `cancelAi`, câu trả lời đến muộn không báo lỗi lên màn hình.
- Bấm đúp không gửi hai lần, không hỏi hai lần (dùng ref như `applying` trong `CleanDialog.tsx`).
- "Thêm N quy tắc" tắt khi N = 0 hoặc có mục đã chọn mà ô chữ trống. `failed` khác null: báo lỗi và đánh dấu mục đó. Thêm xong mục rời danh sách, phần "chương có audio cũ" hiện có tự cập nhật.
- Sửa ô chữ của mục chưa chọn thì mục đó được chọn. Đóng khi có chữ đã sửa mà chưa thêm: hỏi qua `useCloseGuard` chung với tab "Cần xem".
- Dòng nhắc cố định: "Phụ đề .srt cũng ghi theo chữ đã thay."
- `provider` null: thay nút bằng "Chưa có provider văn bản." và nút "Mở Cài đặt" (mục Provider, `set-providers`). `openTextSettings` nhận thêm mục cần mở; sửa `App.tsx`/`StoryScreen.tsx` gọn nhất có thể.
- "Xét lại từ đầu" chỉ hiện khi có mục `giữ nguyên` hoặc `đã bỏ qua`, có hỏi xác nhận.
- Danh sách 300 mục cuộn mượt ở cỡ cửa sổ nhỏ nhất, không tràn ngang.

- [ ] **Step 1: Test `view.ts` (fail):** ba hàm trên; `mergeDrafts` giữ chữ đã sửa và lựa chọn đã bỏ qua lần tải lại, bỏ mục đã mất, mục mới lấy `preselect`.
- [ ] **Step 2: Viết hàm, PASS; viết tab và nối vào `CleanDialog`**
- [ ] **Step 3: `npm run typecheck && npx vitest run src/renderer && npm run build:app`, PASS; commit** `feat(ui): tab AI đề xuất trong hộp Làm sạch`

