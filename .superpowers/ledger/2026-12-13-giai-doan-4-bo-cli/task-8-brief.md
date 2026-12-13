### Task 8: README, AGENTS, thiết kế, nghiệp vụ, ROADMAP

**Files:**
- Rewrite: `README.md` (người dùng app; điều kiện 8 của 3c)
- Modify: `AGENTS.md`, `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `docs/ROADMAP.md`

- [ ] **Step 1: README.** Mục: giới thiệu một đoạn (app đọc truyện thành audio/video bằng Edge hoặc gateway tương thích OpenAI); Trạng thái (link ROADMAP); Cài đặt (Windows, từ artifact `n2a-installer`, câu "workflow `Installer` chưa bật…" giữ nguyên cho tới 3c' — `workflows.test.ts` đọc câu này); Dùng hằng ngày (chọn thư viện, thêm truyện/chương `.txt`, hàng chờ, mở thư mục video, giữ cache giọng 48 giờ chỉnh trong Cài đặt); Khay hệ thống; Windows Defender/SmartScreen; Gỡ cài đặt; Phát triển (`npm ci`, `npm run check`, `npm run test:network`, `npm run build:app && npx electron .`, e2e app/flows/packaged với `build:e2e-tools`, `npm run package:installer` cần Windows). Không còn: lệnh `n2a`, WSL/crawler, zip, mã thoát, `npm link`.
- [ ] **Step 2: AGENTS.md.** Bỏ: dòng mở đầu nói CLI/`n2a convert`/`n2a run`, ghi chú SEA/top-level await, `bin`/`npm link`, "Run the CLI…", launcher/`runAsNode`, `build:cli`, `sweepWork` "at the end of `n2a run`", "the CLI prints them on stderr", "CLI is phase 2" (xuất/nhập), `tests that call…` giữ. Thêm: `build:e2e-tools` và `scripts/e2e/lib/lib-tools.ts` (module test, không phải CLI, không có hợp đồng); `font.ts`/`version.ts` ở `src/main`; luật boundaries còn lại. Dòng "New direction" đổi "phase 4 removes…" thành "phase 4 removed…".
- [ ] **Step 3: thiet-ke-he-thong.md.** Bỏ mục 3.1 CLI và phần CLI của mục 8 (dòng `cli/library-cli.ts`, `cli/font.ts`, mũi tên `cli/library-cli.ts ─▶`); thêm `main/font.ts`, `main/version.ts`; bỏ ghi chú [2026-12-13] về CLI ở đầu file (giữ phần về giai đoạn 5).
- [ ] **Step 4: nghiep-vu.md.** Mục 5 đổi tên "Quy trình chuyển một chương thành audio" và bỏ cú pháp lệnh, mã thoát CLI; giữ mọi quy tắc; ghi chú đầu file bỏ phần CLI.
- [ ] **Step 5: ROADMAP.md.** Đánh `[x]` các mục giai đoạn 4 kèm ngày; dòng "Spec / plan" gắn link spec và plan này; bảng "Đang ở đâu": giai đoạn đang làm → 3c'/5; bảng giai đoạn: 4 ✅.
- [ ] **Step 6:** Run `rg -n "n2a (convert|voices|run|status|library|story|chapter|job|cache|settings)|npm link|build:cli|cli-json|launcher" README.md AGENTS.md docs --glob '!docs/superpowers/specs/**'` → không kết quả (trừ mục D lịch sử trong `ci-workflow-changes.md`, nếu có).
- [ ] **Step 7:** Run `npx vitest run src/boundaries` → PASS.
- [ ] **Step 8:** Commit `docs: README cho người dùng app, AGENTS/thiết kế/nghiệp vụ bỏ CLI; ROADMAP đánh dấu giai đoạn 4`.

