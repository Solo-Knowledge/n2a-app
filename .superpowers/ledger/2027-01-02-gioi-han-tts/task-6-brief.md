### Task 6: Giao diện, e2e và tài liệu

**Files:**
- Create: `src/renderer/src/TtsLimitRow.tsx`, `scripts/e2e/flows/tts-limit.mjs`
- Modify: `src/renderer/src/view.ts` (`queueView`, hàm mới), `SettingsScreen.tsx` (hàng provider `kind === "tts"`), `Sidebar.tsx`, `styles.css` nếu cần, `scripts/e2e/flows/run-all.mjs`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `AGENTS.md`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `api.ttsLimits`, `api.setTtsLimit`, `api.resetTtsLimit`, `queueStatus().limitWait` (Task 5); `limitInput` có sẵn.
- Produces, trong `view.ts`: `parallelInput(text: string, max: number): { value: number } | { error: string }`; `QueueView` thêm `wait?: string`, chỉ có khi đang chờ.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`.

```ts
test("parallelInput: a whole number in range, never empty", () => {
  expect(parallelInput(" 4 ", 8)).toEqual({ value: 4 });
  for (const bad of ["", "0", "9", "1,5", "abc"]) expect(parallelInput(bad, 8)).toEqual({ error: "Từ 1 đến 8" });
  expect(parallelInput("32", 32)).toEqual({ value: 32 });
});

// base, names, clock, cur: như các test queueView có sẵn
test("queueView: the wait for a provider's limit", () => {
  const q = { ...base, current: cur, limitWait: { provider: "edge", until: 1 } } as any;
  expect(queueView(q, names, () => "14:03", { edge: "Edge" }).wait).toBe("Đã đạt giới hạn của Edge, tiếp tục lúc 14:03.");
  expect(queueView({ ...q, paused: true, pauseReason: "tay" }, names, () => "14:03").wait).toBeUndefined();
  expect("wait" in queueView({ ...q, limitWait: null }, names, () => "14:03")).toBe(false);
});
```

- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: hai test mới FAIL.
- [ ] **Step 3: Cài đặt giao diện.**
  - `TtsLimitRow({ view, name }: { view: TtsLimitView; name: string })`: theo `SourceLimitRow`, cùng class `limit-boxes`, `limit-box`, `set-number`; gốc là `<div className="source-limit" data-tts-limit={view.provider}>`. Gõ dở không bị mất khi màn hình tải lại.
  - Bốn ô theo thứ tự: `đoạn cùng lúc`, `lượt/giây`, `lượt/phút`, `lượt/giờ`; `aria-label` là `<name> <nhãn ô>`. Ba ô sau có placeholder "Không giới hạn".
  - Nút **Lưu** và **Về mặc định**. Thông báo: `Đã lưu giới hạn của <name>.` và `Đã đưa <name> về giới hạn mặc định.`
  - Hàng nằm dưới từng provider TTS. Một dòng chú thích cho cả nhóm TTS: "Tăng "đoạn cùng lúc" để đọc nhanh hơn, nhưng dễ bị dịch vụ chặn hơn. Ba ô còn lại dùng để hãm lại."
  - `Sidebar.tsx`: hiện `v.wait` ngay dưới `v.progress`, class `muted queue-progress`.
- [ ] **Step 4:** Chạy song song `npx vitest run src/renderer` và `npm run typecheck`. Mong đợi: PASS, gồm `style-guard.test.ts`.
- [ ] **Step 5: E2e `tts-limit.mjs`**, thêm `"tts-limit"` vào `run-all.mjs`. `flow.opts = { withChapter: false }`; provider giả đóng vai Edge.
  1. Cài đặt: ô `Edge đoạn cùng lúc` là `2`; gõ `9` thì báo "Từ 1 đến 8" và nút Lưu tắt.
  2. Đặt `4` và `lượt/phút` = `1`, Lưu; `config.json` có `ttsLimits.edge` = `{ parallel: 4, perMinute: 1 }`.
  3. `relaunch`: hai ô vẫn là `4` và `1`.
  4. Thêm một chương khoảng 4.000 ký tự; thanh bên hiện "Đã đạt giới hạn của Edge, tiếp tục lúc …".
  5. Bấm **Về mặc định**; chương thành `co-audio` trong 20 giây (không đợi hết phút), dòng chờ biến mất, `config.json` không còn `ttsLimits`.
  6. Không có lỗi console.
- [ ] **Step 6: Tài liệu.** `nghiep-vu.md`: thêm BR-23 đúng mục "Quy tắc" của spec, sửa Bước 7. `thiet-ke-he-thong.md`: các file mới, `concurrency`/`beforeCall`, `ttsLimits`, `tts-history.json`, sự kiện `limit-wait`. `AGENTS.md`: một gạch đầu dòng trỏ tới spec.
- [ ] **Step 7: Kiểm tra cuối.** `npm run check`, rồi `node scripts/e2e/flows/tts-limit.mjs` và `node scripts/e2e/flows/source-limit.mjs` chạy song song. Mong đợi: tất cả PASS, hai flow in `OK`.
- [ ] **Step 8:** Commit `feat(ui): chỉnh tốc độ từng provider TTS trong Cài đặt`.
