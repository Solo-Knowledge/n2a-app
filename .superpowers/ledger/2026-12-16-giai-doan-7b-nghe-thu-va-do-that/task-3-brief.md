### Task 3: Lệnh IPC `previewMix`

**Files:**
- Modify: `src/main/api.ts`, `src/main/controller.ts` (`READS`)
- Test: `src/main/controller.test.ts` (trong `describe("video")`)

**Interfaces:**
- Consumes: `previewMix` (Task 2), `withAbort`, `cancelAi`, `videoMix`.
- Produces: `previewMix(requestId: string, slug: string, o: { from: number; to: number; mix: VideoMix }): Promise<{ dataUrl: string; position: number; title: string }>`, với `dataUrl` là `data:audio/mpeg;base64,…`. Huỷ bằng `cancelAi(requestId)` có sẵn.

- [ ] **Step 1: Mở rộng test** `createVideoJob through the API …`, ngay sau bước `videoPreview` và trước khi tạo job:
  ```ts
  const heard = await call("previewMix", "r1", "truyen-a", { from: 1, to: 2, mix });
  expect(heard).toMatchObject({ position: 1 });
  expect(heard.dataUrl.startsWith("data:audio/mpeg;base64,")).toBe(true);
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
  const first = ctl.invoke("previewMix", ["r2", "truyen-a", { from: 1, to: 2, mix }]);
  const second = ctl.invoke("previewMix", ["r2", "truyen-a", { from: 1, to: 2, mix }]);
  expect((await first).ok).toBe(false);
  expect((await second).ok).toBe(true);
  ```
  Chuyển dòng khai báo `mix` lên trước đoạn này.
- [ ] **Step 2: Chạy** `npx vitest run src/main/controller.test.ts -t video`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** trong `api.ts`, cạnh `videoPreview`: kiểm `o` là object như `createVideoJob`, bọc bằng `withAbort`, lấy ffmpeg từ `c.deps.libraryOptions().tools` (không có thì `ProcessingError("Chưa cấu hình ffmpeg.")`). Thêm `"previewMix"` vào `READS`: thiếu dòng này thì hộp "Tạo video" nạp lại sau mỗi lần nghe thử. Sửa comment của `aborts` và `cancelAi` cho biết chúng cũng dùng cho nghe thử.
- [ ] **Step 4: Chạy** lại lệnh ở Step 2 và `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(app): lệnh nghe thử bản trộn video`.

---

