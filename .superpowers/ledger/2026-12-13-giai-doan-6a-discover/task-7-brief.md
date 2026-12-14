### Task 7: Renderer: tab Discover và mục "Nguồn truyện"

**Files:**
- Create: `src/renderer/src/DiscoverScreen.tsx`, `src/renderer/src/StoryDetail.tsx`
- Modify: `src/renderer/src/Sidebar.tsx` (`Tab` thêm `"discover"`, mục "Discover" giữa "Thư viện" và "Hàng chờ"), `src/renderer/src/App.tsx` (`Screen` thêm `{ name: "discover" }`; lưu xong thì chuyển `{ name: "story", slug }`), `src/renderer/src/SettingsScreen.tsx` (mục "Nguồn truyện"), `src/renderer/src/api.ts`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: lệnh IPC của Task 6.
- Produces (`view.ts`):
  - `discoverQuery(input: string): string | null`: `trim`, rỗng thì `null` (quay lại đề xuất).
  - `storyDetailLine(info: StoryInfo): string`: "Tác giả · Thể loại · 3.635 chương", thêm "khoảng " khi `chaptersApprox`.
  - `searchState(results: Record<string, { status: "loading" | "ok" | "error"; items?: StoryCard[]; error?: string }>)`: gom kết quả theo nguồn để hiển thị.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`:
  - `discoverQuery trims and empty means suggestions`.
  - `storyDetailLine shows khoảng for an approximate count and formats 3635 as 3.635`.
  - `searchState keeps a failed source apart from the others`.
- [ ] **Step 2:** Chạy `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3:** Cài đặt màn Discover theo spec 4.8: các hàng đề xuất có nút làm mới; Enter để tìm, mỗi nguồn gọi riêng; bìa qua `discoverCover`, có khung giữ chỗ khi chưa về; chi tiết truyện theo mock và câu ở Global Constraints. Mục "Nguồn truyện" trong Cài đặt có công tắc từng nguồn. Giữ phong cách A (dùng thành phần của `ui.tsx`).
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run && npm run build:app` → PASS.
- [ ] **Step 5:** Commit `feat(ui): tab Discover, chi tiết truyện, lưu vào thư viện; bật/tắt nguồn trong Cài đặt`.

