# Popup sửa truyện: preview ảnh và nhớ ô nền Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Popup "Sửa/Thêm truyện" hiện preview thumbnail và nền video (kể cả ảnh vừa chọn, trước khi Lưu), và ô "Dùng thumbnail làm nền video" mở lại đúng trạng thái đã lưu mà không làm chương bị lệch oan.

**Architecture:** Hai lệnh đọc ảnh mới ở `main/api.ts` trả data URL (CSP renderer chỉ cho ảnh `data:`); hai hàm thuần ở `renderer/src/view.ts` quyết định ảnh nào hiện và khi nào gửi `backgroundFromThumbnail`; `StoryDialog.tsx` nối chúng lại. Không đổi `core/library`, DB hay CLI.

**Tech Stack:** TypeScript, vitest, Electron (main + renderer React). Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-04-sua-truyen-preview-va-nen-design.md`. Lỗi 3 (cỡ chữ, sidebar) **ngoài** kế hoạch này.

## Global Constraints

- Renderer CSP giữ nguyên: `img-src 'self' data:` (ảnh chỉ qua data URL). Không URL ngoài, không emoji trong `*.tsx`, chữ giao diện tiếng Việt (`style-guard.test.ts`).
- Định dạng ảnh được đọc: `.png`, `.jpg`, `.jpeg`, `.gif` (bảng `MIME` đang có ở `src/main/api.ts`). Đuôi khác → `InputError("Ảnh phải là JPG, PNG hoặc GIF.")`.
- Hai lệnh mới là lệnh **chỉ đọc**: thêm vào `READS` ở `src/main/controller.ts` (không phát sự kiện "changed").
- Không business rule trong `main` hay renderer ngoài việc chọn ảnh hiện và quyết định gửi gì; quy tắc nền đi theo thumbnail vẫn ở `core/library/library.ts` (không sửa).
- Mỗi task kết thúc bằng `npx vitest run <file>` xanh rồi commit; cuối cùng `npm run check` (typecheck, test, build, smoke).
- Test nằm cạnh mã nguồn (`*.test.ts`); test của `main` đi qua `Controller.invoke` như `controller.test.ts`.

## Review Focus

1. Mở popup sửa truyện **không đổi gì** rồi Lưu: không gửi `backgroundFromThumbnail`, `previewStory` không báo chương lệch vì nền (Task 2, 3).
2. Truyện đã theo thumbnail, người dùng đổi thumbnail rồi Lưu: gửi `backgroundFromThumbnail: true` và preview nền là thumbnail mới (Task 2, 3).
3. File thumbnail hoặc nền của truyện đã bị xoá khỏi đĩa: lệnh trả `null`, popup vẫn mở, không báo lỗi (Task 1).
4. Chọn rồi chọn lại ảnh liên tiếp (hoặc đóng popup giữa chừng): ảnh đến muộn của lần chọn cũ không ghi đè preview mới (Task 3).
5. Kéo thả file không phải ảnh (ví dụ `.txt`) vào ô ảnh: không có preview, không văng lỗi chặn form (Task 1, 3).

## File Structure

| File | Trách nhiệm |
|---|---|
| `src/main/api.ts` | helper `dataUrlOf(file)` dùng chung; lệnh mới `storyBackground(slug)`, `imageData(path)` |
| `src/main/controller.ts` | thêm 2 tên lệnh vào `READS` |
| `src/main/controller.test.ts` | test hai lệnh mới |
| `src/renderer/src/view.ts` | `backgroundPreview`, `bgFromThumbSend` (thuần) |
| `src/renderer/src/view.test.ts` | test hai hàm trên |
| `src/renderer/src/StoryDialog.tsx` | `StoryForEdit.backgroundFromThumbnail`, nạp ảnh, vẽ preview, gửi đúng |
| `src/renderer/src/styles.css` | chỉ nếu cần chỉnh bố cục preview (tái dùng `.thumb.cover-preview`) |

---

### Task 1: Hai lệnh đọc ảnh ở main

**Files:**
- Modify: `src/main/api.ts` (quanh dòng 35 `MIME`, 177-186 `thumbnail`, 242 `generateCovers`)
- Modify: `src/main/controller.ts:237` (`READS`)
- Test: `src/main/controller.test.ts`

**Interfaces:**
- Produces (gọi từ renderer qua `api.*`):
  - `storyBackground(slug: unknown): Promise<string | null>` — data URL của ảnh nền đang lưu (`info.background`), `null` nếu file thiếu.
  - `imageData(path: unknown): Promise<string>` — data URL của file ảnh ở `path`; `InputError` nếu đuôi không hỗ trợ hoặc không đọc được.

- [ ] **Step 1: Viết test (thất bại)** trong `controller.test.ts`, theo kiểu các test có `call(...)`:
  - `storyBackground returns the saved background as a data URL, null when the file is gone`: `chooseLibrary`, `addStory({ name: "Kiếm Lai" })` (không thumbnail; app tự tạo ảnh có tên truyện), rồi `expect((await call("storyBackground", "kiem-lai")).startsWith("data:image/png;base64,")).toBe(true)`. Xoá file nền (đường dẫn lấy từ `call("story", "kiem-lai")`: `join(<thư mục truyện>, story.background)`; thư mục truyện lấy bằng `openLibrary(join(dir,"lib")).storyDir("kiem-lai")` hoặc cách tương đương trong file test) rồi `expect(await call("storyBackground", "kiem-lai")).toBeNull()`.
  - `imageData reads a picked image and refuses other files`: ghi `solidPng(16, 9)` ra `join(dir, "a.png")` → `imageData` trả chuỗi bắt đầu `data:image/png;base64,`; ghi `join(dir,"a.txt")` → ném lỗi chứa `JPG, PNG hoặc GIF`; đường dẫn `.png` không tồn tại → ném lỗi.
  - Cả hai: sau khi gọi, không có sự kiện `changed` (`events.filter((e) => e.type === "changed")` rỗng).

- [ ] **Step 2: Chạy để thấy thất bại:** `npx vitest run src/main/controller.test.ts -t "storyBackground|imageData"` → FAIL (lệnh chưa có).

- [ ] **Step 3: Cài đặt** ở `src/main/api.ts`: thêm `const dataUrlOf = async (file: string) => \`data:${MIME[extname(file).toLowerCase()] ?? "image/png"};base64,${(await readFile(file)).toString("base64")}\`` rồi thay hai chỗ đang tự ghép chuỗi này (`thumbnail`, `generateCovers`) bằng nó (DRY, hành vi giữ nguyên). `storyBackground` giống `thumbnail` nhưng đọc `info.background`, `null` khi `readFile` lỗi. `imageData`: `str(path, "Ảnh")`, kiểm đuôi bằng `MIME`, đọc file; lỗi đọc → `InputError("Không đọc được ảnh.")`. Thêm `"storyBackground", "imageData"` vào `READS` ở `controller.ts`.

- [ ] **Step 4: Chạy để thấy đạt:** `npx vitest run src/main/controller.test.ts` → toàn file PASS (kể cả test cũ của `thumbnail` và ảnh bìa AI).

- [ ] **Step 5: Commit**

```bash
git add src/main/api.ts src/main/controller.ts src/main/controller.test.ts
git commit -m "feat: lệnh đọc ảnh nền và ảnh vừa chọn cho popup sửa truyện"
```

---

### Task 2: Logic thuần chọn ảnh hiện và quyết định gửi

**Files:**
- Modify: `src/renderer/src/view.ts`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Produces:
  - `backgroundPreview(o: { picked: string | null; fromThumb: boolean; thumb: string | null; saved: string | null }): string | null` — `picked ?? (fromThumb ? thumb : null) ?? saved`. Khi `fromThumb` mà `thumb` là `null` thì rơi về `saved`.
  - `bgFromThumbSend(o: { saved: boolean; checked: boolean; thumbChanged: boolean }): true | undefined` — `true` khi `checked && (!saved || thumbChanged)`, ngược lại `undefined`.

- [ ] **Step 1: Viết test (thất bại)** trong `view.test.ts` (nhớ thêm vào import đầu file):
  - `backgroundPreview`: file nền vừa chọn thắng tất cả (`picked: "P", fromThumb: true, thumb: "T", saved: "S"` → `"P"`); `fromThumb` và có thumb → `"T"`; không chọn gì, không `fromThumb` → `"S"`; `fromThumb` mà `thumb: null` → `"S"`; tất cả null → `null`.
  - `bgFromThumbSend`: `{saved:true, checked:true, thumbChanged:false}` → `undefined` (mở rồi Lưu không đổi gì); `{saved:false, checked:true, thumbChanged:false}` → `true`; `{saved:true, checked:true, thumbChanged:true}` → `true`; `{saved:true, checked:false, thumbChanged:true}` → `undefined`; `{saved:false, checked:false, thumbChanged:false}` → `undefined`.

- [ ] **Step 2: Chạy để thấy thất bại:** `npx vitest run src/renderer/src/view.test.ts` → FAIL (chưa export).

- [ ] **Step 3: Cài đặt** hai hàm với đúng chữ ký trên trong `view.ts`, kèm một dòng chú thích nói vì sao `thumbChanged` có mặt (nền chỉ tự theo thumbnail mới khi truyện chưa có video, nên gửi rõ để khớp preview).

- [ ] **Step 4: Chạy để thấy đạt:** `npx vitest run src/renderer/src/view.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/view.ts src/renderer/src/view.test.ts
git commit -m "feat: logic chọn ảnh preview nền và khi nào gửi backgroundFromThumbnail"
```

---

### Task 3: Nối vào StoryDialog

**Files:**
- Modify: `src/renderer/src/StoryDialog.tsx` (type `StoryForEdit` dòng 21-32; state dòng 77; `submit` 170-198; JSX 205-235)
- Modify (nếu cần): `src/renderer/src/styles.css`

**Interfaces:**
- Consumes: `api.thumbnail(slug)` (có sẵn), `api.storyBackground(slug)`, `api.imageData(path)` (Task 1); `backgroundPreview`, `bgFromThumbSend` (Task 2).
- Produces: `StoryForEdit` có thêm `backgroundFromThumbnail: boolean` (`StoryScreen` truyền cả `storyView` nên không phải sửa nơi gọi; chạy `npm run typecheck` để chắc).

- [ ] **Step 1: Kiểu và trạng thái.** Thêm `backgroundFromThumbnail: boolean` vào `StoryForEdit`; khởi tạo `bgFromThumb` bằng `story?.backgroundFromThumbnail ?? false`.

- [ ] **Step 2: Nạp ảnh.**
  - Khi sửa (`story` có): một `useEffect` đọc `api.thumbnail(story.slug)` và `api.storyBackground(story.slug)` vào hai state `savedThumb`, `savedBg` (lỗi → `null`, không báo; bỏ kết quả nếu popup đã đóng).
  - Hook cục bộ `useImageData(path: string | undefined, ai: CoverImage | null): string | null`: nếu `ai && path === ai.path` trả `ai.dataUrl` (không gọi gì); ngược lại gọi `api.imageData(path)` mỗi khi `path` đổi, lỗi → `null`, và dùng cờ `live` để kết quả muộn của lần chọn cũ bị bỏ (Review Focus 4). Dùng hai lần: cho `thumb` và cho `bg`.

- [ ] **Step 3: Vẽ preview.** Dưới `ImagePick` Thumbnail: ảnh `pickedThumbUrl ?? savedThumb` nếu khác `null` (thay cho khối `aiThumb` hiện có, vẫn alt "Ảnh bìa đã chọn" cho trường hợp AI hoặc alt "Thumbnail" chung). Dưới `ImagePick` Nền video: ảnh `backgroundPreview({ picked: pickedBgUrl, fromThumb: bgFromThumb || (!story && !bg), thumb: <ảnh thumbnail đang hiển thị>, saved: savedBg })` nếu khác `null`. Dùng chung `<img className="thumb cover-preview" …>` (200px, 16:9); chỉ sửa CSS nếu hai ảnh xếp dọc làm popup quá dài.

- [ ] **Step 4: Gửi đúng.** Trong nhánh sửa của `submit`: `backgroundFromThumbnail: bgFromThumbSend({ saved: story.backgroundFromThumbnail, checked: bgFromThumb, thumbChanged: thumb !== undefined })` (đã là `true | undefined`); `previewStory(..., { background: !!bg || patch.backgroundFromThumbnail === true })` thay cho `!!bg || bgFromThumb`. Tên `thumbChanged` = đã chọn một thumbnail mới trong lần sửa này (`thumb` khác `undefined`, kể cả ảnh AI).

- [ ] **Step 5: Kiểm tra tự động.** `npm run typecheck` và `npx vitest run` (toàn bộ, gồm `style-guard.test.ts`) đều xanh.

- [ ] **Step 6: Kiểm tra bằng app thật.** `npm run build:cli && npm run build:app`, rồi mở app với `N2A_PROVIDER=fake`, `N2A_CONFIG_DIR` là thư mục tạm (cách dựng như `scripts/e2e/app.mjs`; Linux dùng `xvfb-run -a`). Chạy từng tình huống và chụp ảnh màn hình popup:
  1. Thêm truyện không thumbnail → không preview thumbnail, preview nền trống.
  2. Sửa truyện vừa tạo → thấy thumbnail và nền đang lưu.
  3. Chọn file PNG làm thumbnail rồi làm nền → preview đổi ngay; chọn file `.txt` → không preview, form vẫn dùng được.
  4. Sửa truyện: chọn "Dùng thumbnail làm nền video", Lưu, mở lại → ô vẫn được chọn, preview nền = thumbnail.
  5. Mở lại rồi Lưu ngay (không đổi gì) → không có hộp "chương bị đánh dấu cũ" vì nền.
  6. Truyện đã theo thumbnail, đổi thumbnail, Lưu → preview nền theo thumbnail mới trước khi Lưu.

- [ ] **Step 7: Chạy cả bộ kiểm tra:** `npm run check` → xanh.

- [ ] **Step 8: Commit**

```bash
git add src/renderer/src/StoryDialog.tsx src/renderer/src/styles.css
git commit -m "fix: popup sửa truyện hiện preview ảnh và nhớ ô dùng thumbnail làm nền"
```

(Nếu không đổi `styles.css`, bỏ nó khỏi `git add`.)
