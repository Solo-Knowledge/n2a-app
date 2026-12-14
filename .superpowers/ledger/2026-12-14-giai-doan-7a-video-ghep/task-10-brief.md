### Task 10: E2e và tài liệu

**Files:**
- Create: `scripts/e2e/flows/video.mjs`; thêm vào `scripts/e2e/flows/run-all.mjs`
- Modify: `scripts/e2e/lib/lib-tools.ts` (nếu cần tạo file media cho e2e, dùng lại `makeMedia`)
- Modify: `docs/ROADMAP.md` (bố cục `_assets/`; checklist giai đoạn 7 chia 7a/7b; dòng "Spec / plan"; nhật ký định hướng), `AGENTS.md` (một gạch đầu dòng "Video ghép (phase 7a)": schema 12, `_assets`, module, e2e), `docs/thiet-ke-he-thong.md` (bản đồ module)

- [ ] **Step 1: Viết flow** `video.mjs` theo spec 5 (e2e): truyện 3 chương được tạo audio bằng provider fake → tab "Tài nguyên" → thêm một video và một âm thanh (thay `dialog.showOpenDialog` bằng `app.evaluate` như `scripts/e2e/app.mjs:365`, trả về file do `makeMedia` tạo) → chờ "Sẵn sàng" → màn hình truyện → "Tạo video" → chờ job xong → thấy một dòng trong "Video đã tạo" và file `Chương 00001–00003.mp4` trên đĩa.
- [ ] **Step 2: Chạy** `npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:flows`. Mong đợi: mọi flow xanh, kể cả `video`.
- [ ] **Step 3: Cập nhật tài liệu** như danh sách Files.
- [ ] **Step 4: Kiểm toàn bộ** `N2A_OUT_DIR=$(mktemp -d -p .) npm run check`. Mong đợi: xanh.
- [ ] **Step 5: Commit** `test(e2e): flow tạo video; tài liệu 7a`.
