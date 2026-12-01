# Bỏ trình phát, thêm nút mở thư mục video — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gỡ toàn bộ trình phát trong app (3b) và thêm nút "Mở thư mục video" ở màn hình truyện.

**Architecture:** Làm từ trong ra ngoài. Core trước (bỏ code trình phát, migration xoá bảng, thêm hàm trả về thư mục `out/`), rồi main (bỏ giao thức media, flush, mục khay, thêm lệnh `openStoryFolder` qua một phụ thuộc được tiêm vào), cuối cùng là renderer, e2e và tài liệu. Main không chứa quy tắc nghiệp vụ, `controller`/`api` không import Electron.

**Tech Stack:** TypeScript, Electron 45, React, `node:sqlite`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-bo-trinh-phat-design.md`

## Global Constraints

- Chữ người dùng thấy (UI, thông báo lỗi, tài liệu) bằng tiếng Việt.
- Chỉ thêm bước vào cuối `MIGRATIONS`, không sửa bước cũ.
- `core` không import `electron` hay các thư mục khác. `src/boundaries/repo.test.ts` phải đạt.
- Không đổi cách tạo `.mp4`/`.srt`, cũng không đổi cấu trúc `out/`.
- Kiểm tra cuối: `N2A_OUT_DIR=<tmpdir> npm run check` xanh.

## Review Focus

1. Thư viện cũ đã có bảng `listen_positions` và có dữ liệu: mở bằng bản mới thì bảng bị xoá, các bảng khác giữ nguyên, không lỗi (Task 1, test migration).
2. Truyện chưa có video nào nên `out/` chưa tồn tại: bấm nút vẫn mở được, vì thư mục được tạo trước (Task 1, Task 2).
3. Slug không tồn tại, ví dụ truyện vừa bị CLI xoá: trả lỗi `NotFound` tiếng Việt, không tạo thư mục rác (Task 1).
4. Hệ điều hành không mở được thư mục (`shell.openPath` trả chuỗi lỗi): người dùng thấy thông báo "Không mở được thư mục: …" (Task 2).
5. Xoá chương sau khi bỏ trình phát: `deleteChapter` vẫn đúng mà không còn đụng tới `listen_positions` (Task 1, các test xoá chương hiện có vẫn đạt).

---

### Task 1: Core — bỏ trình phát, xoá bảng, thêm `ensureOutDir`

**Files:**
- Delete: `src/core/library/player.ts`, `src/core/library/player.test.ts`, `src/core/library/listen.test.ts`, `src/core/subtitles/vtt.ts`
- Modify: `src/core/library/library.ts` (import `./player`; phần dời chỗ nghe trong `deleteChapter`; toàn bộ mục `// ---- player (spec 3b) ----`: `playItems`, `playInfo`, `mediaPath`, `adjacentChapter`, `savePosition`, `resumeFor`)
- Modify: `src/core/library/store.ts` (thêm bước migration)
- Modify: `src/core/subtitles/subtitles.test.ts` (bỏ test `srtToVtt` và import)
- Modify: export của `src/core/library/index.ts` nếu có export các thứ vừa xoá
- Test: `src/core/library/open.test.ts` (migration), `src/core/library/library.test.ts` (`ensureOutDir`)

**Interfaces:**
- Produces: `Library.ensureOutDir(slug: string): Promise<string>`. Trả đường dẫn tuyệt đối `<root>/<slug>/out`, tạo thư mục nếu chưa có (`mkdir` recursive). Slug không tồn tại thì ném `NotFound` (dùng `storyRow(slug)` trước khi tạo thư mục).

- [ ] **Step 1: Viết test thất bại**

```ts
test("migration mới xoá bảng listen_positions", () => {
  // mở thư viện mới → bảng không tồn tại
  expect(lib.db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='listen_positions'")).toBeUndefined();
});
test("ensureOutDir tạo và trả về thư mục out của truyện", async () => {
  // thêm truyện "Truyện A" (slug truyen-a), chưa có chương
  const p = await lib.ensureOutDir("truyen-a");
  expect(p).toBe(join(root, "truyen-a", "out"));
  expect(existsSync(p)).toBe(true);
  expect(await lib.ensureOutDir("truyen-a")).toBe(p); // gọi lần hai không lỗi
});
test("ensureOutDir với truyện không tồn tại ném NotFound và không tạo thư mục", async () => {
  await expect(lib.ensureOutDir("khong-co")).rejects.toBeInstanceOf(NotFound);
  expect(existsSync(join(root, "khong-co"))).toBe(false);
});
```

Test migration cho thư viện cũ: tạo DB bằng `openDb` ở phiên bản `SCHEMA_VERSION - 1` theo cách `open.test.ts` đang dựng DB (đặt `PRAGMA user_version`), chèn một dòng `listen_positions`, mở lại và kiểm tra bảng đã mất, `stories` vẫn còn dòng của nó. Nếu không dựng lại được schema cũ một cách gọn gàng thì chỉ giữ test thứ nhất.

- [ ] **Step 2: Chạy để thấy test thất bại**

Run: `npx vitest run src/core/library`
Expected: FAIL (`ensureOutDir` chưa có, bảng còn tồn tại)

- [ ] **Step 3: Cài đặt**

Thêm vào cuối `MIGRATIONS` một bước kèm comment `// Bỏ trình phát (spec 2026-12-01): xoá vị trí nghe.`, nội dung `DROP TABLE IF EXISTS listen_positions;`. Cài `ensureOutDir`. Xoá các file và hàm trình phát đã liệt kê ở trên. `deleteChapter` không gọi `playItems` nữa.

- [ ] **Step 4: Chạy test và typecheck**

Run: `npx vitest run src/core && npx tsc --noEmit -p .`
Expected: PASS. Typecheck sẽ còn báo lỗi ở `src/main`/`src/renderer`; các lỗi đó Task 2 và 3 sửa, ở bước này chỉ cần `src/core` sạch lỗi.

- [ ] **Step 5: Commit**

`git commit -m "refactor(core): bỏ trình phát, xoá bảng listen_positions, thêm ensureOutDir"`

---

### Task 2: Main — bỏ media/flush/khay phát, thêm `openStoryFolder`

**Files:**
- Delete: `src/main/media.ts`, `src/main/media.test.ts`
- Modify: `src/main/controller.ts`: `Dialogs` thêm `openFolder`; bỏ `flushWaiters`, `positionSaved`, `flushPlayer`; trong `READS` bỏ `playInfo`, `adjacentChapter`, `resume`, `savePosition`, `playerIdle` và thêm `openStoryFolder`
- Modify: `src/main/api.ts`: bỏ mục `// ---- player (spec 3b) ----`, thêm `openStoryFolder`
- Modify: `src/main/index.ts`: bỏ `protocol.registerSchemesAsPrivileged` và `protocol.handle`, import media, `backgroundThrottling: false` cùng comment của nó, nhánh `toggle-play`, điều kiện `e.type !== "flush" && e.type !== "toggle-play"` (gọi `refreshTray()` cho mọi sự kiện), `flushPlayer()` trong `before-quit` (chỉ còn `controller.shutdown()`); sửa comment "the queue and the player keep running" và "save the listening spot"; cài `dialogs.openFolder` bằng `shell.openPath`
- Modify: `src/main/tray-model.ts` + `src/main/tray-model.test.ts`: bỏ `"toggle-play"` khỏi `TrayAction` và `trayMenu`
- Modify: `src/shared/ipc.ts`: bỏ `{ type: "toggle-play" }` và `{ type: "flush" }`
- Test: `src/main/controller.test.ts` (thay test "player calls…")

**Interfaces:**
- Consumes: `Library.ensureOutDir(slug)` (Task 1).
- Produces:
  - `Dialogs.openFolder(path: string): Promise<string>`: chuỗi rỗng nếu mở được, ngược lại là thông báo lỗi (đúng hợp đồng của `shell.openPath`).
  - Lệnh renderer `openStoryFolder(slug: string): Promise<string>`: trả về đường dẫn đã mở. Nếu `openFolder` trả chuỗi khác rỗng thì ném `ProcessingError("Không mở được thư mục: <lỗi>")`.

- [ ] **Step 1: Viết test thất bại**

Trong `beforeEach`, `dialogs` thêm `openFolder: async (p) => { opened.push(p); return openError; }`. `opened: string[]` và `openError` (mặc định `""`) được reset mỗi test.

```ts
test("openStoryFolder mở thư mục out của truyện, kể cả khi chưa có video", async () => {
  // mở thư viện, thêm "Truyện A" như các test khác trong file
  const p = await call("openStoryFolder", "truyen-a");
  expect(opened).toEqual([join(<thư mục thư viện của test>, "truyen-a", "out")]);
  expect(p).toBe(opened[0]);
  expect(existsSync(p)).toBe(true);
});
test("openStoryFolder báo lỗi khi hệ điều hành không mở được", async () => {
  openError = "No application";
  const r = await ctl.invoke("openStoryFolder", ["truyen-a"]);
  expect(r).toMatchObject({ ok: false, error: { message: "Không mở được thư mục: No application" } });
});
test("openStoryFolder với truyện không tồn tại trả lỗi", async () => {
  expect((await ctl.invoke("openStoryFolder", ["khong-co"])).ok).toBe(false);
  expect(opened).toEqual([]);
});
test("lệnh trình phát cũ không còn", async () => {
  expect((await ctl.invoke("playInfo", [1])).error?.message).toMatch(/Lệnh không hợp lệ/);
});
```

Xoá test `"player calls: info, next chapter, saved position per story, flush on exit"`. Trong `tray-model.test.ts`, giá trị mong đợi đổi thành `["open", "toggle-queue", "quit"]`.

- [ ] **Step 2: Chạy để thấy test thất bại**

Run: `npx vitest run src/main`
Expected: FAIL (`openStoryFolder` chưa có)

- [ ] **Step 3: Cài đặt** các thay đổi trong danh sách Files. Trong `index.ts`: `openFolder: (p) => shell.openPath(p)`, import `shell` và bỏ `protocol` khỏi import `electron`.

- [ ] **Step 4: Chạy test và typecheck phần main**

Run: `npx vitest run src/main src/boundaries && npx tsc --noEmit -p .`
Expected: test PASS. Typecheck chỉ còn lỗi trong `src/renderer` (Task 3 sửa).

- [ ] **Step 5: Commit**

`git commit -m "refactor(main): bỏ giao thức media, flush và mục khay phát; thêm openStoryFolder"`

---

### Task 3: Renderer + e2e — bỏ Player, thêm nút "Mở thư mục video"

**Files:**
- Delete: `src/renderer/src/Player.tsx`
- Modify: `src/renderer/src/App.tsx` (bỏ `PlayerProvider` và import)
- Modify: `src/renderer/src/StoryScreen.tsx`: bỏ `usePlayer`, `useLive(() => api.resume…)`, nút "Nghe tiếp" (dòng 130), nút "▶ Nghe" trên chương (dòng 191); thêm nút
- Modify: `src/renderer/src/styles.css` (bỏ `.player*`, `.pl-*`)
- Modify: `src/renderer/index.html` (CSP thành `default-src 'self'; script-src 'self'; img-src 'self' data:`, bỏ `n2a-media:` và `media-src`)
- Modify: `scripts/e2e/app.mjs` (thay khối "Player: …")

**Interfaces:**
- Consumes: `api.openStoryFolder(slug)` (Task 2), lỗi hiện qua `notify` giống các nút khác trong `StoryScreen`.

- [ ] **Step 1: Thêm nút** trên `.toolbar`, đặt ngay sau `<span className="grow" />` (chỗ nút "Nghe tiếp" cũ): `<button onClick={…}>Mở thư mục video</button>`. Nút gọi `api.openStoryFolder(s.slug)`, bọc trong `guard(...)` (dòng 70) để lỗi hiện bằng `notify(errorText(e), "error")`.

- [ ] **Step 2: Sửa e2e:** thay khối "Player: …" bằng kiểm tra `await page.getByRole("button", { name: "Mở thư mục video" }).waitFor()` và kiểm tra trang không còn `video` (`document.querySelector("video") === null`). Không bấm nút, vì sẽ mở trình quản lý file trên máy chạy test.

- [ ] **Step 3: Chạy toàn bộ kiểm tra**

Run: `N2A_OUT_DIR=$(mktemp -d) npm run check`
Expected: typecheck, vitest, build CLI, build app và smoke đều xanh.

Run (nếu có Electron và màn hình): `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app`
Expected: `app e2e OK`. Nếu máy không chạy được thì ghi rõ là đã bỏ qua bước này.

- [ ] **Step 4: Kiểm tra không còn dấu vết**

Run: `grep -rnE "n2a-media|listen_positions|playInfo|savePosition|flushPlayer|toggle-play|srtToVtt|usePlayer" src scripts`
Expected: chỉ còn đúng một kết quả, là dòng `DROP TABLE IF EXISTS listen_positions` trong `store.ts`. Bước tạo bảng cũ có nhắc tên bảng nên cũng có thể hiện ra, coi như chấp nhận được.

- [ ] **Step 5: Commit**

`git commit -m "feat(app): bỏ trình phát, thêm nút Mở thư mục video"`

---

### Task 4: Tài liệu

**Files:**
- Modify: `AGENTS.md`: câu mở đầu bỏ phần "the app (3b) plays the videos (…)" và thay bằng một câu ngắn "3b's in-app player was removed (spec 2026-12-01); the story screen opens the story's `out/` folder instead"
- Modify: `docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md`: §5.7 thay gạch đầu dòng "Trình phát" bằng "Nút mở thư mục video của truyện; nghe bằng trình phát ngoài". Dòng 3b trong bảng §6 ghi "đã bỏ, xem [spec](2026-12-01-bo-trinh-phat-design.md)"
- Modify: `docs/superpowers/specs/2026-11-30-n2a-phase-3b-design.md`: thêm ghi chú ở đầu "> Đã bị thay thế bởi [2026-12-01-bo-trinh-phat-design.md](2026-12-01-bo-trinh-phat-design.md)."
- Modify: `docs/superpowers/specs/2026-11-30-n2a-phase-3c-design.md:83`: bỏ "Phát/Dừng" khỏi menu khay
- Modify: `docs/thiet-ke-he-thong.md:271` cùng các chỗ nhắc trình phát và `media.ts` (tìm bằng `grep -n "trình phát\|media.ts\|vị trí nghe" docs/thiet-ke-he-thong.md README.md`). Ghi thêm rằng một bước migration sau đã xoá bảng vị trí nghe.

- [ ] **Step 1: Sửa các file trên**
- [ ] **Step 2: Kiểm tra** `grep -rn "trình phát\|n2a-media\|listen_positions" AGENTS.md README.md docs/*.md`: không còn chỗ nào mô tả trình phát như tính năng đang có
- [ ] **Step 3: Commit** `git commit -m "docs: cập nhật tài liệu sau khi bỏ trình phát"`
