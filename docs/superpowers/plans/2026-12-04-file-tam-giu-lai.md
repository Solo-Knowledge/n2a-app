# Giữ file tạm để render lại và dọn theo hạn: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Giữ giọng (cache chunk) của chương sau khi render, dọn theo hạn (mặc định 48 giờ, tính từ lần cuối dùng đến) khi mở thư viện và khi hàng đợi xong, có nút dọn tất cả, và hiện trạng thái file tạm của từng chương.

**Architecture:** Cache chunk theo nội dung đã có ở `.work/<chapterId>/<hash>/`; chỉ cần ngừng xoá nó sau `publish()`. Một migration thêm `settings.work_keep_hours` và các cột ảnh chụp `chapters.work_*`. `Library` thêm `noteWorkStart`/`noteAudioReady`, `sweepWork` và viết lại `cacheInfo`/`cleanCache` quanh một hàm dọn một chương theo kiểu kiểm tra lại rồi đổi tên vào `.work/.trash/` rồi xoá. `chapterStatus` thêm `audio`/`audioExpiresAt`. Controller gọi sweep khi mở thư viện và khi worker thoát mà không còn job; app và CLI chỉ là lớp mỏng.

**Tech Stack:** TypeScript, Node 24 (`node:sqlite`), Electron 45, React, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-file-tam-giu-lai-design.md`

## Global Constraints

- Văn bản hiển thị (lỗi, UI, CLI, docs) bằng tiếng Việt; không emoji trong `*.tsx` (`style-guard.test.ts`).
- Không thêm dependency. Lớp thấp (`core/pipeline.ts`) không import `core/library`; `main` và `cli` không chứa quy tắc nghiệp vụ.
- Migration mới chỉ thêm vào cuối mảng `MIGRATIONS` trong `src/core/library/store.ts`; không sửa mục cũ.
- `work_keep_hours`: số nguyên 0–720, mặc định **48**; `0` = không giữ (xoá `.work/<id>` ngay sau render như hiện nay). Ngoài khoảng: `InputError`.
- Hạn tính từ **lần cuối dùng đến**: `work_used_at` (cùng đơn vị `lib.now()`, tức ms) đặt lúc chương bắt đầu render và lúc render xong.
- Được dọn một `.work/<id>` khi chương không nằm trong job `cho`/`dang-chay`/`tam-dung` (`cacheInUse`), kiểm tra lại ngay trước khi dọn; dọn theo hạn thêm điều kiện `now - used > keepHours × 3 600 000`. Mốc thiếu (`work_used_at` NULL) dùng giờ sửa thư mục; thư mục không có chương thì dọn ngay nếu không hoạt động.
- Cách dọn một chương: đổi tên `.work/<id>` thành `.work/.trash/<id>-<ts>`, rồi xoá; đổi tên thất bại do khoá file thì **bỏ qua** (`skipped`); xoá dở ghi vào `pending_deletes`. Tên bắt đầu bằng dấu chấm trong `.work` không bao giờ được coi là chương.
- Nút "Dọn tất cả" không chặn và không dừng hàng đợi; chương đang hoạt động được giữ lại và đếm vào `active`.
- Lỗi của mọi lần sweep chỉ là cảnh báo; không bao giờ chặn việc mở thư viện hay kết thúc hàng đợi.
- Kiểm tra toàn bộ: `N2A_OUT_DIR=$(mktemp -d) npm run check`.

## Review Focus

1. Thư mục `.work` có mục lạ: file thường, tên không phải số, `.trash` còn sót. Sweep không được lỗi và không được coi chúng là chương (Task 3).
2. Hai tiến trình dọn cùng lúc (app và `n2a cache clean`): bên đến sau gặp thư mục đã mất thì coi là đã dọn, không báo lỗi, không đếm hai lần (Task 3).
3. Đồng hồ máy lùi (`work_used_at` ở tương lai): chương không bị coi là hết hạn, `audioExpiresAt` vẫn là số hợp lệ (Task 3, 4).
4. Chương bị huỷ hoặc tạm dừng giữa chừng: cache một phần sống qua sweep cho đến hạn, hiện `mot-phan`, và chạy tiếp thì dùng lại chunk đã có (Task 2, 4).
5. Đặt số giờ giữ về 0 khi đã có cache cũ: lần sweep kế tiếp dọn hết cache không hoạt động, và render mới xong thì không giữ (Task 2, 3).

---

### Task 1: Migration và cài đặt số giờ giữ

**Files:**
- Modify: `src/core/library/store.ts` (thêm một mục cuối `MIGRATIONS`)
- Modify: `src/core/library/library.ts` (`getDefaults`, `setSettings`)
- Modify: `src/main/api.ts` (thêm `setWorkKeepHours`), `src/cli/library-cli.ts` (`settings set`, `defaults show`)
- Test: `src/core/library/library.test.ts`, `src/cli/library-cli.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `settings.work_keep_hours INTEGER NOT NULL DEFAULT 48`; `chapters.work_text_hash TEXT`, `work_provider TEXT`, `work_voice TEXT`, `work_rate REAL`, `work_complete INTEGER NOT NULL DEFAULT 0`, `work_used_at INTEGER`. `Library.getDefaults()` thêm `workKeepHours: number`. `Library.setSettings(p: { autoJob?: boolean; workKeepHours?: number })` trả `getDefaults()`. API `setWorkKeepHours(hours: unknown)`.

- [ ] **Step 1: Write the failing tests**

Trong `library.test.ts`:
- `"a new library keeps temp files for 48 hours"`: `c.lib.getDefaults().workKeepHours` bằng `48`.
- `"setSettings validates and saves workKeepHours"`: `setSettings({ workKeepHours: 0 }).workKeepHours === 0`; `720` được; `-1`, `721`, `1.5` ném `InputError`; `autoJob` không đổi.
- `"opening a library from the previous schema adds the work columns"`: dùng cách các test migration hiện có (`openDb`/`SCHEMA_VERSION`) để tạo DB ở phiên bản trước rồi mở bằng `openLibrary`; kỳ vọng `workKeepHours === 48` và dữ liệu cũ còn.

Trong `library-cli.test.ts`: `settings set --keep-hours 12` in `giữ file tạm: 12 giờ`; `settings set` không có tuỳ chọn nào ném `UsageError`; `--keep-hours abc` là lỗi dùng.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/core/library/library.test.ts src/cli/library-cli.test.ts`
Expected: FAIL (`workKeepHours` undefined, tuỳ chọn không biết).

- [ ] **Step 3: Implement**

Thêm migration `ALTER TABLE` cho các cột ở mục Interfaces (kèm comment trỏ tới spec). `getDefaults()` thêm `workKeepHours: s.work_keep_hours`. `setSettings` kiểm tra số nguyên 0–720 bằng `InputError("Số giờ giữ file tạm phải là số nguyên từ 0 đến 720.")`. CLI `settings set`: tuỳ chọn `--auto-job on|off` và `--keep-hours <số>`, cần ít nhất một; `format` in cả hai dòng đã có và `giữ file tạm: N giờ`; `defaults show` thêm dòng `giữ file tạm: N giờ`. `api.ts`: `setWorkKeepHours: (h: unknown) => lib().setSettings({ workKeepHours: typeof h === "number" ? h : NaN })`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/core/library src/cli src/main && npm run typecheck`
Expected: PASS. Các test `toEqual` trên `getDefaults()` đang có thì cập nhật thêm `workKeepHours: 48`.

- [ ] **Step 5: Commit**

```bash
git add src/core/library src/cli src/main
git commit -m "feat: cài đặt số giờ giữ file tạm và cột ảnh chụp cache"
```

---

### Task 2: Giữ cache sau khi render và ghi nhận ảnh chụp

**Files:**
- Modify: `src/core/pipeline.ts` (`ConvertOptions.onAudioReady`)
- Modify: `src/core/library/library.ts` (`noteWorkStart`, `noteAudioReady`)
- Modify: `src/core/library/worker.ts` (gọi chúng, `keepWork: true`, `publish`)
- Test: `src/core/pipeline.test.ts`, `src/core/library/library.test.ts`, `src/core/library/jobs.test.ts`

**Interfaces:**
- Consumes: cột và `getDefaults().workKeepHours` từ Task 1.
- Produces: `ConvertOptions.onAudioReady?: () => void`, gọi đúng một lần khi mọi chunk đã có audio và không còn chunk lỗi, trước `decodeToPcm`. `Library.noteWorkStart(chapterId: number, snap: { textHash: string; provider: string; voice: string; rate: number }): void`: ghi `work_text_hash/provider/voice/rate`, đặt `work_complete = 0` nếu ảnh chụp cũ khác ảnh chụp mới (giống thì giữ nguyên), và `work_used_at = this.now()`. `Library.noteAudioReady(chapterId: number): void`: `work_complete = 1`.

- [ ] **Step 1: Write the failing tests**

`pipeline.test.ts`: `"onAudioReady fires once after all chunks, not when a chunk fails"` (provider giả có lỗi cố định ở một chunk thì callback không được gọi; không lỗi thì gọi đúng 1 lần, trước khi `convert` trả về).

`library.test.ts` (dùng `run()` và `addChapters`/`addStory` của file):
- `"a finished chapter keeps its work dir and the next render reuses the chunks"`: sau `run`, `existsSync(workDir(id))` là `true`, `work_complete = 1`, `work_used_at` là số. Đổi nền truyện (`setStory` với thumbnail mới như các test lệch nền hiện có), `createJob`, `run` lần hai với cùng `FakeProvider`: `provider.calls.length` không tăng.
- `"with keep hours 0 the work dir is removed after publish"`: `setSettings({ workKeepHours: 0 })` rồi `run` thì `existsSync(workDir(id))` là `false`.
- `"render again moves work_used_at forward"`: đồng hồ giả `now` (option `LibraryOptions.now`), render lần hai ở thời điểm sau thì `work_used_at` bằng thời điểm đó.
- `noteWorkStart`: ảnh chụp giống thì giữ `work_complete = 1`; đổi `voice` thì về `0`.
- Sửa assertion cũ ở `library.test.ts:69` (`workDir(r1.id)` giờ `true` với mặc định 48).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/core/pipeline.test.ts src/core/library/library.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Pipeline: thêm `onAudioReady` vào `ConvertOptions` và gọi nó sau khối `failures.size > 0` (sau khi chắc chắn không lỗi), trước khi dựng `segments`. Worker: truyền `keepWork: true` cho `convert`; gọi `lib.noteWorkStart(chapterId, { textHash: ch.text_hash, ...eff })` ngay trước `convert` (sau `mkdir(work)`); `onAudioReady: () => lib.noteAudioReady(chapterId)` (đặt trước `...o.convert` để test vẫn ghi đè được); trong `publish`, cùng transaction cập nhật video, đặt `work_used_at = lib.now()`; chỉ `rm(lib.workDir(chapterId))` khi `lib.getDefaults().workKeepHours === 0`, còn lại bỏ `rm` đó. `noteWorkStart` đọc ảnh chụp cũ trong một `tx`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/core && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core
git commit -m "feat: giữ cache giọng sau khi render và ghi ảnh chụp"
```

---

### Task 3: Dọn theo hạn và dọn tất cả (chống xung đột)

**Files:**
- Modify: `src/core/library/library.ts` (`cacheInfo`, `cleanCache`, `sweepWork`, hàm dọn một chương)
- Test: `src/core/library/jobs.test.ts`, `src/core/library/library.test.ts`

**Interfaces:**
- Consumes: `cacheInUse()` có sẵn, `work_used_at`, `getDefaults().workKeepHours`, `doRename`/`doRm`, bảng `pending_deletes`.
- Produces:
  - `cacheInfo(): Promise<{ removable: number; freedBytes: number; active: number }>`
  - `cleanCache(): Promise<{ removed: number; freedBytes: number; skipped: number; active: number }>`
  - `sweepWork(): Promise<{ removed: number; freedBytes: number; skipped: number }>` (chỉ dọn mục quá hạn).
  - Hàm riêng `removeWorkEntry(name: string, mode: "all" | "expired"): Promise<"removed" | "skipped" | "active" | "kept" | "gone">` làm đúng 4 bước của mục 5.5 trong spec. Cả `cleanCache` và `sweepWork` dùng nó; `skipped` chỉ đếm khi đổi tên thất bại.

- [ ] **Step 1: Write the failing tests** (`jobs.test.ts`, giữ lại hai test cache hiện có và thêm)

- `"sweep removes only chapters whose last use is older than the keep hours"`: hai chương có `.work/<id>` (tạo bằng `mkdir`) và `work_used_at` cũ 49 giờ / mới 47 giờ so với đồng hồ giả; `sweepWork()` dọn đúng chương cũ (`removed: 1`).
- `"sweep never touches a chapter in an unfinished job"` (job `cho`, `dang-chay`, `tam-dung`), cả với `work_used_at` quá hạn; còn `cleanCache` cũng giữ và trả `active: 1`.
- `"a job added after the check but before the rename only costs a re-synthesis"`: bọc `doRename` để gọi `createJob` cho chương đó rồi mới chạy rename thật; sau đó `run()` thành công (`summary.failed === 0`), không lỗi `ENOENT`.
- `"a rename that fails is skipped and counted"`: `doRename` ném lỗi cho một thư mục thì `skipped: 1`, thư mục còn, chương khác vẫn được dọn.
- `"a half-done delete is finished by retryPending"`: `doRm` lỗi thì dòng vào `pending_deletes`; sau khi `doRm` hoạt động lại, `retryPending()` xoá thư mục `.trash`.
- `"entries that are not chapters are ignored"`: `.work/.trash`, `.work/abc`, một file thường: không lỗi; `abc` (không số, không chương) được xử lý như thư mục không có chương, file thường bị bỏ qua.
- `"an orphan dir and a dir with no work_used_at"`: thư mục không có chương bị dọn (nếu không hoạt động); chương có thư mục nhưng `work_used_at` NULL dùng giờ sửa thư mục (đặt bằng `utimes`).
- `"two concurrent sweeps do not double count or fail"`: chạy hai `sweepWork()` song song; tổng `removed` bằng số thư mục, không có lỗi ném ra.
- `"clock going backwards"`: `work_used_at` ở tương lai thì không bị dọn.
- `"keep hours 0 clears expired caches at the next sweep"`: đặt `workKeepHours` 0 sau khi đã có cache thì `sweepWork()` dọn hết cache không hoạt động.
- Sau khi dọn: `work_complete = 0` và `work_used_at` NULL của chương đó.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/core/library/jobs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Viết `removeWorkEntry` theo spec 5.4–5.5, kiểm tra điều kiện lại bằng một lần đọc `cacheInUse()` mới ngay trước khi đổi tên; `ENOENT` khi đổi tên nghĩa là `"gone"` (không đếm). `.trash` nằm ở `join(root, ".work", ".trash")`, tạo khi cần; ghi `pending_deletes` với đường dẫn tương đối `.work/.trash/<tên>`. `cacheInfo` đếm `removable` (không hoạt động, tên không bắt đầu bằng `.`) và `active`. Thư mục `.trash` cũ còn sót được dọn ở đầu `sweepWork` và `cleanCache`. Cập nhật `docs`: không ở task này.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/core && npm run typecheck`
Expected: PASS (hai test cache cũ vẫn qua).

- [ ] **Step 5: Commit**

```bash
git add src/core
git commit -m "feat: dọn cache theo hạn và dọn tất cả, đổi tên rồi mới xoá"
```

---

### Task 4: Trạng thái file tạm của chương

**Files:**
- Modify: `src/core/library/library.ts` (`ChapterStatus`, `chapterStatus`, các nơi gọi)
- Modify: `src/core/library/index.ts` (export `AudioState`)
- Test: `src/core/library/library.test.ts`

**Interfaces:**
- Consumes: cột `work_*`, `cacheInUse()`, `effective()`.
- Produces: `export type AudioState = "dang-xu-ly" | "san-sang" | "mot-phan" | "can-tao"`; `ChapterStatus` thêm `audio: AudioState` và `audioExpiresAt: number | null`; `chapterStatus(ch: Row, story: Row, defaults: Row, active?: Set<string>)`: nếu không truyền `active` thì tự lấy `cacheInUse()`. `storyInfo` và `getStatus` tính `cacheInUse()` một lần cho cả danh sách rồi truyền xuống.

- [ ] **Step 1: Write the failing tests**

- `"audio is san-sang after a render, with the expiry"`: sau `run`, `audio === "san-sang"` và `audioExpiresAt === work_used_at + 48 × 3 600 000`.
- `"audio is can-tao when the text, the voice or the speed changed"` (ba trường hợp: `updateChapter`/đổi nội dung, `setStory({ voice })`, `setDefaults({ rate })`).
- `"audio is can-tao when the work dir was deleted by hand"` (xoá thư mục bằng `rm` mà DB còn ghi).
- `"audio is mot-phan after a cancelled run and san-sang after it resumes"` (cách cancel như test cache cũ trong `jobs.test.ts`).
- `"audio is dang-xu-ly while the chapter is in an unfinished job"`.
- `"audio is can-tao for a chapter that never rendered"` với `audioExpiresAt === null`.
- `"a work_used_at in the future still gives a finite audioExpiresAt"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/core/library/library.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Thứ tự quyết định: `active.has(String(ch.id))` thì `dang-xu-ly`; không có `.work/<id>` (`existsSync`) thì `can-tao`; ảnh chụp lệch (`work_text_hash` so `text_hash`, và `work_provider/voice/rate` so `effective(story, defaults)`) hoặc `work_text_hash` NULL thì `can-tao`; `work_complete` thì `san-sang`, ngược lại `mot-phan`. `audioExpiresAt` = `work_used_at + work_keep_hours × 3 600 000` cho `san-sang`/`mot-phan` (khi có `work_used_at`), còn lại `null`. Cập nhật các nơi gọi `chapterStatus` để tránh truy vấn lặp.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/core && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core
git commit -m "feat: trạng thái file tạm (audio) của từng chương"
```

---

### Task 5: Controller dọn khi mở thư viện và khi hàng đợi xong

**Files:**
- Modify: `src/main/controller.ts` (`tryOpen`, `chooseLibrary`, `startWorker`)
- Test: `src/main/controller.test.ts`

**Interfaces:**
- Consumes: `Library.sweepWork()`, `Library.queueInfo().pendingJobs`.
- Produces: `private sweepSafely(lib: Library): Promise<void>`: gọi `lib.sweepWork()`, bắt mọi lỗi, phát `{ type: "changed" }` khi `removed > 0`.

- [ ] **Step 1: Write the failing tests**

- `"opening a library sweeps expired work dirs before the worker starts"`: thư viện có một `.work/<id>` quá hạn và một job chờ; sau `tryOpen`, thư mục quá hạn đã mất, và chương trong job vẫn còn thư mục.
- `"a failing sweep does not stop the library from opening"`: ép `sweepWork` ném lỗi thì `state.kind === "ready"`.
- `"when the worker exits and no job is left, expired work dirs are swept"`, và `"not swept while jobs are still pending"` (hoặc chương trong job còn hoạt động không bị dọn). Dùng `launchWorker` giả của test hiện có để điều khiển `exited`.
- `"closing the library before the worker exits does not throw"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/main/controller.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Gọi `await this.sweepSafely(library)` trong `tryOpen` và `chooseLibrary` ngay sau `cleanCoverTmp()` và trước `tick()`. Trong `handle.exited.finally` của `startWorker`: nếu `this.library` còn là thư viện đang mở và `queueInfo().pendingJobs === 0` thì `void this.sweepSafely(lib)`, bọc `try/catch` vì thư viện có thể vừa đóng.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/main && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main
git commit -m "feat: dọn cache quá hạn khi mở thư viện và khi hàng đợi xong"
```

---

### Task 6: Giao diện, CLI và tài liệu

**Files:**
- Modify: `src/renderer/src/view.ts`, `src/renderer/src/view.test.ts` (`audioBadge`)
- Modify: `src/renderer/src/StoryScreen.tsx` (badge cạnh `videoBadge`)
- Modify: `src/renderer/src/SettingsScreen.tsx` (ô số giờ, thông báo dọn)
- Modify: `src/cli/library-cli.ts` (`cache clean`), `src/cli/library-cli.test.ts`
- Modify: `docs/cli-json.md`, `docs/thiet-ke-he-thong.md`, `AGENTS.md`, `README.md` nếu có nhắc cache
- Test: `src/renderer/src/view.test.ts`, `src/main/controller.test.ts`, `src/cli/library-cli.test.ts`

**Interfaces:**
- Consumes: `ChapterStatus.audio/audioExpiresAt`, `cleanCache()`/`cacheInfo()` mới, `api.setWorkKeepHours`, `api.settings()` có `workKeepHours`.
- Produces: `audioBadge(c: { audio: string; audioExpiresAt: number | null }, now: number): Badge` trong `view.ts`.

- [ ] **Step 1: Write the failing tests**

`view.test.ts` (với `now` cố định):
- `san-sang`, còn 31 giờ → `{ tone: "ok", text: "Có âm thanh · còn ~31 giờ" }` (làm tròn lên); còn dưới 1 giờ → `"Có âm thanh · sắp hết hạn"`.
- `mot-phan` → `{ tone: "warn", text: "Âm thanh chưa đủ" }`; `can-tao` → `{ tone: "none", text: "Cần tạo TTS mới" }`; `dang-xu-ly` → `{ tone: "run", text: "Đang xử lý" }`.

`library-cli.test.ts`: `cache clean` in `Đã xoá cache của N chương, giải phóng X MB. Giữ lại M chương đang xử lý.` khi `active > 0` (và thêm `Bỏ qua K chương không xoá được.` khi `skipped > 0`); `--json` có `removed`, `freedBytes`, `skipped`, `active`.

`controller.test.ts`: `call("setWorkKeepHours", 24)` lưu được (`call("settings")` có `workKeepHours: 24`), `call("setWorkKeepHours", 999)` lỗi; `cacheInfo` có `active`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/renderer src/cli src/main`
Expected: FAIL.

- [ ] **Step 3: Implement**

`audioBadge` trong `view.ts` theo bảng trên; `StoryScreen.tsx` thêm `<Pill badge={audioBadge(c, Date.now())} />` ngay cạnh badge video. `SettingsScreen.tsx` mục "Cache": ô số "Giữ file tạm (giờ)" (0 = không giữ, lưu bằng `api.setWorkKeepHours`, lỗi hiện qua `notify`), dòng dung lượng dọn được, và nút "Dọn cache" như cũ; xác nhận nêu rõ số chương đang xử lý được giữ lại khi `cache.active > 0`; kết quả `Đã dọn N chương, giải phóng X.` kèm `Giữ lại M chương đang xử lý.` nếu có. Thêm `setWorkKeepHours` vào Remote type nếu cần (`api.ts` dùng Proxy nên có thể tự đủ). Cập nhật `cache clean` trong CLI theo test. Tài liệu: `docs/cli-json.md` (`cache clean`: `{ removed, freedBytes, skipped, active }`; trạng thái chương thêm `audio`, `audioExpiresAt`; `settings set --keep-hours`); `docs/thiet-ke-he-thong.md` (mục cache và dòng nói `.work/<id>/` được xoá sau khi xong: nay giữ theo hạn); `AGENTS.md` thêm một gạch đầu dòng ngắn trỏ tới spec.

- [ ] **Step 4: Run the full check**

Run: `N2A_OUT_DIR=$(mktemp -d) npm run check`
Expected: typecheck, test, build:cli, build:app, smoke đều qua.

- [ ] **Step 5: Commit**

```bash
git add src docs AGENTS.md README.md
git commit -m "feat: hiển thị trạng thái file tạm, ô số giờ giữ và tài liệu"
```
