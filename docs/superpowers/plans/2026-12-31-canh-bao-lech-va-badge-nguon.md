# Cảnh báo lệch theo truyện và badge theo nguồn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cảnh báo đổi tốc độ mặc định liệt kê từng truyện và khoảng chương bị lệch; câu "Chỉ tải chương miễn phí" chỉ hiện ở truyện của webnovel.vn.

**Architecture:** `core/library` tính các chương *mới* bị lệch theo từng truyện, hộp thoại xác nhận nhận thêm phần chi tiết. Ghi chú của nguồn là trường tuỳ chọn của `Source`, giao diện chỉ hiện khi có.

**Tech Stack:** TypeScript, React, vitest, playwright-core (e2e).

**Spec:** không có (người dùng chọn bỏ spec vì việc nhỏ); thiết kế đã thống nhất trong hội thoại, ghi ở Goal và Global Constraints.

## Global Constraints

- Nhánh `canh-bao-lech-va-badge-nguon`. Không thêm dependency, không đổi schema.
- "Mới bị lệch" = chương có audio, trước khi đổi chưa lệch, sau khi đổi thì lệch. Không lấy hiệu hai tổng: số chương hết lệch không được bù cho số chương mới lệch.
- Renderer không so sánh id nguồn; quy tắc nghiệp vụ nằm trong `core`.
- Không sửa hộp thoại "Sửa truyện" và "Nhập cài đặt".
- Chữ cho người dùng là tiếng Việt, comment trong code là tiếng Anh.

## Review Focus

1. Một chương thành lệch, một chương khác hết lệch cùng lúc: vẫn cảnh báo 1 chương (Task 1).
2. Truyện có tốc độ riêng: không nằm trong danh sách (Task 1).
3. Chương đã lệch vì nội dung: không báo là sẽ lệch lần nữa (Task 1).
4. Chương lệch không liền nhau: "3, 7–10", không gộp thành "3–10" (Task 1, `chapterRuns`).
5. Nhiều truyện hoặc tên dài: danh sách cuộn, nút Lưu vẫn thấy (Task 1, `.pick-list`).

---

### Task 1: Cảnh báo liệt kê truyện và khoảng chương

**Files:**
- Modify: `src/core/library/library.ts` (`setDefaults`, `inheritingOutdated`, `previewDefaults`)
- Modify: `src/renderer/src/ui.tsx` (`confirm`), `src/renderer/src/SettingsScreen.tsx` (`save`), `src/renderer/src/styles.css`
- Test: `src/core/library/library.test.ts`, `src/main/controller.test.ts`, `scripts/e2e/flows/range-job.mjs`

**Interfaces:**
- Produces: `previewDefaults(p): { affectedChapters: number; affectedStories: number; stories: { slug: string; name: string; positions: number[] }[] }`, truyện theo `sort_order, id`, chỉ truyện có chương bị ảnh hưởng, `positions` tăng dần. `setDefaults` giữ kiểu trả về, đếm theo cùng quy tắc.
- Produces: `confirm(text: string, okLabel?: string, details?: ReactNode): Promise<boolean>`.

- [ ] **Step 1: Viết test hỏng** trong `library.test.ts`:
  - `previewDefaults lists the stories and the chapters that newly go out of date`: truyện theo mặc định có 3 chương audio, chương 2 đã sửa nội dung; truyện khác có `rate` riêng. `previewDefaults({ rate: 1.5 })` bằng `{ affectedChapters: 2, affectedStories: 1, stories: [{ slug, name, positions: [1, 3] }] }`.
  - `chapters that become current again do not hide the ones that go out of date`: chương 1 render ở 1.0, chương 2 render ở 1.5, mặc định đang là 1.5. Đổi về 1: xem trước cho `positions: [2]`, và `setDefaults({ rate: 1 })` trả `affectedChapters: 1, affectedStories: 1`.
- [ ] **Step 2:** `npx vitest run src/core/library/library.test.ts`. Expected: hai test mới FAIL.
- [ ] **Step 3: Sửa core** theo Interfaces.
- [ ] **Step 4:** chạy lại lệnh ở Step 2 cùng `src/main/controller.test.ts src/core/library/settings-transfer.test.ts`. Expected: PASS.
- [ ] **Step 5: Giao diện.** Câu: `Đổi tốc độ mặc định từ ${d.rate} thành ${r}: ${n} chương ở ${m} truyện sẽ bị đánh dấu cũ (lệch). Tiếp tục?`. Dưới câu là `<ul className="pick-list">`, mỗi truyện một dòng: tên, "N chương", rồi "Chương " + `chapterRuns(positions)`. Danh sách nhận được focus bàn phím để cuộn.
- [ ] **Step 6: E2e** thêm vào flow có sẵn audio: đổi tốc độ, hộp thoại có tên truyện và khoảng chương; Huỷ thì tốc độ đã lưu không đổi.
- [ ] **Step 7: Commit** `fix(ui): cảnh báo đổi tốc độ mặc định liệt kê truyện và khoảng chương`.

### Task 2: Ghi chú riêng của nguồn

**Files:**
- Modify: `src/core/sources/types.ts`, `src/core/sources/webnovel-vn.ts`, `src/main/api.ts` (`discoverStory`), `src/renderer/src/StoryDetail.tsx`, `README.md`, `.claude/skills/them-nguon-truyen/SKILL.md` (nếu có liệt kê trường của `Source`)
- Test: `src/core/sources/index.test.ts`, `src/main/controller.test.ts`, `scripts/e2e/flows/discover-truyenhh.mjs`

**Interfaces:**
- Produces: `Source.notice?: string`; `discoverStory` trả thêm `notice: string | null`.

- [ ] **Step 1: Viết test hỏng:** `only webnovel.vn carries a notice` (`builtinSources({})` có `notice` lần lượt là `"Chỉ tải chương miễn phí (thường khoảng 20 chương đầu)."`, `undefined`, `undefined`); trong `controller.test.ts`, `discoverStory` của nguồn không khai báo trả `notice: null`, có khai báo thì trả đúng chữ.
- [ ] **Step 2:** `npx vitest run src/core/sources/index.test.ts src/main/controller.test.ts`. Expected: test mới FAIL.
- [ ] **Step 3: Cài đặt;** `StoryDetail` chỉ vẽ `.callout` khi `info.notice` có giá trị. README nói giới hạn 20 chương là của webnovel.vn.
- [ ] **Step 4:** chạy lại Step 2. Expected: PASS. Flow `discover-truyenhh` kiểm chi tiết truyện không có câu này; flow `discover` (webnovel) vẫn kiểm là có.
- [ ] **Step 5: Commit** `fix(discover): câu "Chỉ tải chương miễn phí" chỉ hiện ở webnovel.vn`.

### Task 3: Kiểm tra toàn bộ và PR

- [ ] `npm run check`, rồi `xvfb-run -a npm run test:e2e:flows`. Expected: không lỗi.
- [ ] Review cả nhánh bằng một reviewer mới, sửa lỗi quan trọng.
- [ ] Push, mở PR, chờ và đọc kết quả CI.
