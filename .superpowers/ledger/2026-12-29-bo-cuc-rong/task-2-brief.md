### Task 2: Khung app, menu và chiều rộng trang

**Files:**
- Create: `src/renderer/src/menu.tsx`, `scripts/e2e/flows/layout.mjs`
- Modify: `src/renderer/src/view.ts`, `view.test.ts`, `App.tsx`, `Sidebar.tsx`, `kit.tsx`, `LibraryScreen.tsx`, `StoryScreen.tsx`, `styles.css`, `scripts/e2e/lib/harness.mjs`, `scripts/e2e/app.mjs`, `scripts/e2e/flows/run-all.mjs`

**Interfaces — Produces:**

```ts
// view.ts
export type MenuMode = "docked" | "hidden" | "over";
export function menuMode(p: { narrow: boolean; userHidden: boolean; popped: boolean }): MenuMode;
// menu.tsx
export function MenuProvider({ children }: { children: ReactNode }): ReactNode;   // renders .app and sets its mode class
export function useMenu(): { mode: MenuMode; toggle(): void; close(): void };
export function useNarrowLimit(px: number): void;  // while mounted; default limit is 1000
export function MenuToggle(): ReactNode;           // the "Hiện menu" button; null while docked
```

`.app` có class `menu-hidden` hoặc `menu-over` khi không `docked`. Biến CSS trên `.app`: `--menu` = `max(200px, 15vw)` khi `docked`, ngược lại `0px`.

- [ ] **Step 1: Test hỏng cho `menuMode`**: `narrow: false` → `userHidden ? "hidden" : "docked"`, bất kể `popped`; `narrow: true` → `popped ? "over" : "hidden"`, bất kể `userHidden`. Đủ 8 tổ hợp.
- [ ] **Step 2: Làm `menuMode`**, `npx vitest run src/renderer/src/view.test.ts` PASS.
- [ ] **Step 3: Viết `flows/layout.mjs`** và thêm `"layout"` vào `run-all.mjs`. Đổi cỡ bằng `page.setViewportSize({ width, height: 900 })` để không phụ thuộc màn hình ảo, và kiểm `innerWidth` đúng trước khi đo; nếu Electron không nhận thì dùng CDP `Emulation.setDeviceMetricsOverride`. Kiểm:
  - Bề rộng menu (sai số 1px): 2560 → 384, 1920 → 288, 1366 → 205, 1100 → 200; 960 → menu không hiện.
  - Ở mỗi cỡ, trên Thư viện, Discover, Job, Tài nguyên, Cài đặt và trang truyện: `main` rộng bằng `innerWidth` trừ menu, không cuộn ngang.
  - 960: nút "Hiện menu" có ở cả sáu màn hình. Bấm thì menu phủ lên, `main` không đổi bề rộng. Esc, bấm lớp mờ, và chọn một mục đều đóng menu; Esc trả tiêu điểm về nút.
  - 1366: "Ẩn menu" → `main` rộng 1366. Về 960 rồi lại 1366 → vẫn ẩn. "Hiện menu", về 960 rồi 1366 → vẫn hiện.
  - Ẩn menu, `h.relaunch()`, đặt 1366 → vẫn ẩn.
  - Không có `pageerror`.
- [ ] **Step 4: Chạy, thấy hỏng** ở bề rộng menu 2560.
- [ ] **Step 5: Làm `menu.tsx`, `Sidebar` và CSS.**
  - `narrow` lấy từ `matchMedia("(max-width: <limit - 1>px)")`. Hết `narrow` thì `popped` về `false`.
  - Lưu lựa chọn vào `localStorage["n2a.menu-hidden"]` (`"1"`/`"0"`), bọc `try/catch`. Chỉ `toggle` khi không `narrow` mới ghi.
  - `Sidebar` thêm nút "Ẩn menu" (`ChevronsLeft`) cạnh logo. Khi `over`: `position: fixed`, rộng `max(200px, 15vw)`, có lớp mờ `.menu-shade`, đăng ký `useLayer`, chuyển tiêu điểm vào menu. Khi `hidden`: không nằm trong thứ tự Tab.
  - `MenuToggle` (`Menu` của lucide, tên "Hiện menu") đặt trước `h1` trong `PageHead` (`kit.tsx`), `LibraryScreen`, đầu truyện và cả trạng thái lỗi hoặc đang tải của `StoryScreen`. Có chấm khi `queueView(...).tone` là `run` hoặc `warn`; khi đó tên nút là "Hiện menu, hàng chờ đang chạy" hoặc "Hiện menu, hàng chờ bị dừng".
  - Màn hình `Setup` không dùng `MenuProvider`.
- [ ] **Step 6: Bỏ `max-width: 1100px` và `margin: 0 auto` của `main`.** Đoạn chữ giải thích và ô nhập một dòng tối đa 720px. `main.setup` giữ nguyên hình dáng hiện nay.
- [ ] **Step 7: Sửa helper `nav`** trong `harness.mjs` và chỗ dùng tương đương trong `app.mjs`: menu không hiện thì bấm "Hiện menu" trước.
- [ ] **Step 8: Kiểm** `npm run typecheck && npm test`, build, rồi `layout`, `paging`, `discover` và `xvfb-run -a npm run test:e2e:app`: đều OK.
- [ ] **Step 9: Commit** `feat(ui): menu rộng 15% ẩn được, trang trải hết chiều ngang`

---

