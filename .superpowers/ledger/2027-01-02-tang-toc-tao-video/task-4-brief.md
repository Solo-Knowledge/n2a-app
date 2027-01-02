### Task 4: Đo thật và tài liệu

**Files:**
- Modify: `AGENTS.md` (mục Video ghép), `docs/ROADMAP.md` (7b), `docs/thiet-ke-he-thong.md:423`, spec giai đoạn 7 (chỗ tả "một lần ffmpeg")

- [ ] **Step 1:** `npm run check`. Mong đợi: xanh.
- [ ] **Step 2:** `npm run build:app`, rồi chạy flow video trong `scripts/e2e/flows/` theo cách `run-all.mjs` gọi. Mong đợi: xanh.
- [ ] **Step 3:** `N2A_PERF=1 npx vitest run src/core/media/render.test.ts -t perf`. Mong đợi: ≤ 300 s trên máy từ 8 luồng. Trên runner GitHub ít lõi thì chỉ ghi lại số đo và số luồng; vượt 300 s ở đó không phải lý do dừng, và không được nới ngưỡng của test. Mốc cũ: WSL 16 luồng 110,8 s, runner CI 2 lõi 732,0 s.
- [ ] **Step 4:** Cập nhật tài liệu: hai bước của `renderVideo`, lý do bỏ `fast`, lý do có `async=1`, công thức số tiến trình, số đo ở Step 3. Ghi rõ trong ROADMAP 7b rằng phần đo trên Windows thật và nghe thử vẫn chưa làm.
- [ ] **Step 5: Commit** `docs: ghi cách tạo video song song và số đo`

## Người dùng kiểm sau khi có PR (không phải việc của người thực hiện kế hoạch)

- Đo trên Windows thật khi không có job nào khác: video khoảng 20 chương, rồi video 497 chương. Mục tiêu: 4 giờ ≤ 5 phút, 39 giờ ≤ 20 phút.
- Nghe thử tại phút 10, 20, 30 (chỗ nối) và nhảy mốc chương trên VLC.

## Ngoài phạm vi

- Tạm dừng rồi chạy tiếp từ đoạn dở: các đoạn đã mã hoá cho phép làm việc này về sau, nhưng cần đổi cách `.work/video-<job>/` được dọn.
- Mã hoá bằng GPU: không giúp được, vì hình đã chép thẳng và card đồ hoạ không mã hoá AAC.
