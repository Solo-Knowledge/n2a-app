### Task 4: Nút nghe thử và sửa lỗi nhỏ của hộp "Tạo video"

**Files:**
- Modify: `src/renderer/src/VideoDialog.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/kit.tsx` (`MenuButton`), `scripts/e2e/flows/video.mjs`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `api.previewMix`, `api.cancelAi`, `useSamplePlayer` (`sample.ts`).
- Produces:
  - `assetHint(chosen: number[], assets: { id: number; state: string }[]): string | null` trong `view.ts`;
  - `MenuButton` nhận thêm prop `disabled?: boolean`.

- [ ] **Step 1: Viết test hỏng** cho `assetHint` trong `view.test.ts`:
  ```ts
  const a = [{ id: 1, state: "san-sang" }, { id: 2, state: "dang-xu-ly" }, { id: 3, state: "loi" }];
  expect(assetHint([1], a)).toBeNull();
  expect(assetHint([1, 2], a)).toBe("Đang chờ tài nguyên chuẩn hoá xong.");
  expect(assetHint([2, 3], a)).toBe("Có tài nguyên bị lỗi. Bỏ nó khỏi danh sách hoặc thử lại trong tab Tài nguyên.");
  expect(assetHint([2, 9], a)).toBe("Có tài nguyên đã bị xoá khỏi kho. Bỏ nó khỏi danh sách.");
  ```
  Thứ tự ưu tiên: đã xoá, rồi lỗi, rồi đang chờ.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: FAIL. Cài đặt `assetHint`, chạy lại. Mong đợi: PASS.
- [ ] **Step 3: Nút nghe thử** trong `VideoDialog.tsx`, bên trái hàng nút cuối, trước "Huỷ":
  - Chữ: "Nghe thử 30 giây"; đang phát thì "Dừng". Icon như `ProviderDialog`: `Play`, `LoaderCircle` quay khi đang tạo, `Square` khi đang phát.
  - Bật khi: khoảng hợp lệ, `preview` khớp khoảng đang nhập, `preview.ready.length > 0`, có `mix`, và `allReady`. Không cần video nguồn, không bị chặn bởi `needAudio`.
  - Mỗi lần mở hộp dùng một `requestId` cố định (`crypto.randomUUID()` trong `useRef`), nên bấm lại sẽ huỷ bản trước ở main. Thêm biến đếm lượt như `listen` của `ProviderDialog` để bỏ kết quả và lỗi của lượt cũ.
  - Khi `mix`, khoảng chương hoặc `slug` đổi, và khi hộp đóng: tăng biến đếm, `player.stop()`, `api.cancelAi(requestId)`. Như vậy tiếng đang nghe luôn khớp với thanh trượt.
  - `title` của nút: "Nghe 30 giây đầu của chương đầu tiên trong khoảng, với âm lượng đang chọn".
- [ ] **Step 4: Sửa ba lỗi để lại từ PR #21:**
  - "Tạo audio N chương" bấm đôi tạo hai job: thêm state `makingAudio`, khoá nút từ lúc bấm tới khi lệnh trả về **và** `preview` được nạp lại.
  - Chọn từ "Từ kho" trước khi `mix` tải xong bị mất: `MenuButton` nhận `disabled={!mix}`.
  - Gợi ý sai khi tài nguyên bị xoá: thay dòng "Đang chờ tài nguyên chuẩn hoá xong." bằng `assetHint(chosen, assets)`, chỉ tính khi `assets` đã tải.
- [ ] **Step 5: E2e** trong `video.mjs`, sau khi chọn video và nền, trước khi bấm tạo:
  - bấm "Nghe thử 30 giây", chờ nút "Dừng" hiện (tối đa 15 giây), `ok(true, "nghe thử phát được")`;
  - đổi thanh "Giọng đọc" (`focus` rồi phím `ArrowRight`), chờ nút trở lại "Nghe thử 30 giây", `ok(true, "đổi âm lượng thì dừng nghe thử")`;
  - kiểm không có thông báo lỗi nào hiện, và không còn `preview-*` trong `.work`.
- [ ] **Step 6: Chạy** `npm run check`, rồi `xvfb-run -a npm run test:e2e:flows`. Mong đợi: tất cả xanh.
- [ ] **Step 7: Commit** `feat(app): nghe thử 30 giây và sửa lỗi nhỏ ở hộp Tạo video`.

---

