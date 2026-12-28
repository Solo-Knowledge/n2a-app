### Task 3: Dải thông báo và Cài đặt

**Files:**
- Create: `src/renderer/src/UpdateBanner.tsx`, `scripts/e2e/flows/update.mjs`
- Modify: `src/renderer/src/App.tsx`, `SettingsScreen.tsx`, `view.ts`, `styles.css`, `scripts/e2e/flows/run-all.mjs`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `UpdateStatus` (Task 1), các lệnh `api.*` (Task 2), `leave` từ `ui.tsx`.
- Produces: `useUpdate(): UpdateStatus | undefined`, `UpdateBanner()`; trong `view.ts`: `updateBanner(s: UpdateStatus): { text: string; actions: UpdateAction[] } | null` với `type UpdateAction = "notes" | "dismiss" | "download" | "page" | "cancel" | "install" | "retry"`, và `updateNote(s: UpdateStatus): string`.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`:

```ts
const st = (state: UpdateState): UpdateStatus => ({ current: "0.1.0", state });
const v = "0.2.0";
test("updateBanner", () => {
  const a = { kind: "available", version: v, canInstall: true, dismissed: false } as const;
  expect(updateBanner(st(a))).toEqual({ text: "Có bản mới 0.2.0 (đang dùng 0.1.0)", actions: ["notes", "dismiss", "download"] });
  expect(updateBanner(st({ ...a, canInstall: false }))?.actions).toEqual(["dismiss", "page"]);
  expect(updateBanner(st({ ...a, dismissed: true }))).toBeNull();
  expect(updateBanner(st({ kind: "downloading", version: v, percent: 45 }))).toEqual({ text: "Đang tải bản 0.2.0… 45%", actions: ["cancel"] });
  expect(updateBanner(st({ kind: "ready", version: v }))).toEqual({ text: "Đã tải xong bản 0.2.0", actions: ["install"] });
  expect(updateBanner(st({ kind: "installing", version: v }))).toEqual({ text: "Đang cài bản 0.2.0, n2a sẽ tự mở lại…", actions: [] });
  expect(updateBanner(st({ kind: "failed", version: v, message: "Hỏng", dismissed: false }))).toEqual({ text: "Hỏng", actions: ["dismiss", "retry"] });
  expect(updateBanner(st({ kind: "failed", version: null, message: "Hỏng", dismissed: false }))).toBeNull();
  for (const kind of ["unsupported", "idle", "checking", "latest"] as const) expect(updateBanner(st({ kind }))).toBeNull();
});
test("updateNote", () => {
  expect(updateNote(st({ kind: "latest" }))).toBe("Bạn đang dùng bản mới nhất.");
  expect(updateNote(st({ kind: "checking" }))).toBe("Đang kiểm tra…");
  expect(updateNote(st({ kind: "unsupported" }))).toBe("Chỉ bản đóng gói trên Windows mới kiểm tra được cập nhật.");
  expect(updateNote(st({ kind: "failed", version: null, message: "Hỏng", dismissed: false }))).toBe("Hỏng");
  expect(updateNote(st({ kind: "available", version: v, canInstall: true, dismissed: true }))).toBe("Có bản mới 0.2.0 (đang dùng 0.1.0)");
  expect(updateNote(st({ kind: "idle" }))).toBe("");
});
test("update events never reload a screen", () => {
  expect(liveDelay({ type: "update" })).toBeNull();
});
```

- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3: Viết các hàm trong `view.ts`** → PASS.
- [ ] **Step 4: Viết `UpdateBanner`.** Khung `role="status"`, class `update-banner`. Nhãn nút: "Xem thay đổi" và "Mở trang tải" (`openUpdatePage`), "Để sau", "Cập nhật", "Huỷ", "Khởi động lại để cập nhật", "Thử lại" (`downloadUpdate`). Nút `install` gọi `leave(() => api.installUpdate())`. Khi trạng thái chuyển sang `ready` lúc dải đang hiển thị: nếu trang không có `[role="dialog"]` thì gọi `installUpdate` một lần, có thì đợi bấm nút. Lỗi lệnh hiện bằng `notify`. Đặt dải trong `App.tsx` ở đầu `.content` và phía trên `<Setup>`; ở `.content` dải dính trên cùng khi cuộn.
- [ ] **Step 5: Thêm vào thẻ "Hỗ trợ"** của Cài đặt một `Row` tên `Phiên bản <current>`, note là `updateNote`, nút "Kiểm tra cập nhật" (tắt khi `unsupported`, `checking`, `downloading`, `ready`, `installing`). Trạng thái `available` đã "Để sau" thì kiểm tra tay làm dải hiện lại.
- [ ] **Step 6: Viết `update.mjs`** và thêm `"update"` vào `run-all.mjs`. Bản dev là `unsupported`, nên flow bọc handler `n2a:invoke` từ `app.evaluate` để ghi lại các lệnh `*Update*`, và gửi sự kiện `{ type: "update", status }` bằng `webContents.send`. Kiểm:
  - `available` → thấy "Có bản mới 0.2.0 (đang dùng 0.1.0)"; bấm "Cập nhật" → có lệnh `downloadUpdate`.
  - `ready` khi không mở gì → `installUpdate` được gọi đúng một lần.
  - Mở chương, sửa chữ, gửi `downloading` rồi `ready` → sau 1 giây không có `installUpdate`, chữ còn nguyên; bấm "Khởi động lại để cập nhật" → hiện câu hỏi bỏ thay đổi, chọn ở lại thì vẫn không có `installUpdate`.
  - Cài đặt: có "Phiên bản" và nút "Kiểm tra cập nhật" bị tắt.
- [ ] **Step 7:** `npm run check && xvfb-run -a npm run test:e2e:flows` → PASS. Chụp ảnh dải ở cửa sổ 960×600 và xem: chữ không tràn, không che nội dung.
- [ ] **Step 8: Commit** `feat(update): dải báo bản mới và nút kiểm tra trong Cài đặt`

---

