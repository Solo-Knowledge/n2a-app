# Đợt 3: nhất quán cache, CI, bổ sung test: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nhãn "Có âm thanh" phản ánh đúng việc render lại có gọi provider hay không, cache được dọn đúng chỗ đúng lúc, CI chạy lại trên `main` và có bộ cài, và mọi đột biến/vùng thiếu test trong review được một test bắt.

**Architecture:** Một cột băm mới `chapters.work_cache_key` (từ `maxChunkChars`, `cacheTag`, `CHUNKER_VERSION`) vào ảnh chụp cache; `audioOf` so khoá đó với provider hiệu lực. Sweep chạy nền có `AbortSignal` ở app và chạy cuối `n2a run` ở CLI. Logic thuần của dialog chuyển sang `view.ts`. e2e mới là các kịch bản riêng chạy chung một harness. Phần workflow là việc làm tay, bot chỉ thêm test canh.

**Tech Stack:** TypeScript (Node 24), vitest, `node:sqlite`, Electron + Playwright (`playwright-core`), esbuild (đã có), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-dot3-cache-ci-test-design.md` (đọc mục 3 "Kết quả xác minh" và 11 "Tự quyết" trước). Nguồn review: `docs/reviews/2026-12-04-review-tong-hop.md`. Đọc `AGENTS.md` trước khi làm.

## Global Constraints

- Mọi chữ hiển thị cho người dùng (CLI, UI, README, docs) bằng tiếng Việt; không emoji trong `*.tsx` (`style-guard.test.ts`).
- Không thêm dependency. `core` không import `electron`, `cli`, `main`, `renderer`; `core/library` không bị `core/providers`, `core/ai` import (`src/boundaries/repo.test.ts`).
- Migration: mỗi phần tử của `MIGRATIONS` (`src/core/library/store.ts`) nâng đúng một version, **không sửa phần tử cũ**.
- Chỉ đụng `.work/`, không bao giờ `out/`, `stories/`, `library.db` khi dọn.
- Không đổi hợp đồng `--json` (`docs/cli-json.md`); không đổi tên file/thư mục cache trên đĩa.
- Không sửa `.github/workflows/*` (bot không có quyền): chỉ chuẩn bị nội dung ở task G2 cho người làm tay.
- Xác nhận cuối mỗi task: `npm run typecheck` và test của task; cuối đợt: `N2A_OUT_DIR=$(mktemp -d) npm run check`.
- Commit nhỏ theo task, kết thúc thông điệp bằng dòng `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Tránh xung đột với Đợt 1 (setupFiles hermetic, job `e2e-app`, sửa `app.mjs`, `pending_deletes`): hợp nhất Đợt 1 trước, rebase rồi mới làm H5, H9; các test mới luôn truyền `env` tường minh, không dựa vào hermetic.

## Review Focus

1. Chương đã render bằng bản n2a cũ (cột `work_cache_key` NULL) phải **giữ nguyên nhãn** sau khi nâng cấp, không mất hàng loạt (F2, F3).
2. Provider không dựng được (đã xoá, thiếu key) khi liệt kê chương: nhãn không đổi, không ném lỗi (F3).
3. Đóng hoặc đổi thư viện trong lúc sweep nền chạy: không ném, không chạy trên DB đã đóng (F8).
4. `chooseLibrary` từ thư viện A sang B khi B có job chờ: worker phải mở trên đường dẫn B, không bao giờ A (F9).
5. Xoá thư mục hash cũ chỉ sau publish thành công; không đụng chương đang trong job; publish lỗi không để `video.mp4` khi giờ giữ = 0 (F5, F6).

---

## Cấu trúc file

| File | Việc |
|---|---|
| `src/core/text/chunker.ts` | thêm `CHUNKER_VERSION` |
| `src/core/pipeline.ts` | thêm `cacheIdentity`, `ConvertResult.workDir` |
| `src/core/library/store.ts` | migration `work_cache_key` |
| `src/core/library/library.ts` | `noteWorkStart`, `audioOf`, `chapterStatus` (Map khoá), `removeWorkEntry`, `sweepWork({signal})`, `pruneStaleHashDirs`, `fsOps.mkdir` |
| `src/core/library/worker.ts` | truyền khoá, dọn hash cũ, dọn sau lỗi publish |
| `src/core/providers/index.ts` | stand-in giữ `cacheTag/maxChunkChars` |
| `src/cli/library-cli.ts` | sweep sau `n2a run` |
| `src/main/controller.ts` | sweep nền, `state` sớm |
| `src/renderer/src/{view.ts,api.ts,SettingsScreen.tsx,StoryDialog.tsx}` | logic thuần, tuỳ chọn `useLive` |
| `src/main/api.ts` | trần ảnh (H8) |
| `vitest.global-setup.ts`, `vitest.config.ts` | thư mục tạm riêng (H5) |
| `src/boundaries/workflows.test.ts` | test canh CI (G1) |
| `scripts/e2e/lib/harness.mjs`, `scripts/e2e/flows/*.mjs` | e2e mới (H9) |
| `src/core/library/multiprocess.test.ts`, `multiprocess-child.ts` | hai tiến trình (H10) |

Thứ tự: F1 → F2 → F3 → F4 → F5 → F6 → F7 → F8 → F9 → F10; H1–H8 độc lập (làm bất kỳ lúc nào, trừ H7 trước F10); H9 sau Đợt 1; G1 **sau** khi người làm xong G2.

---

# Nhóm F: nhất quán cache

### Task F1: `CHUNKER_VERSION` và `cacheIdentity` (FT-04, IE-01)

**Files:**
- Modify: `src/core/text/chunker.ts` (thêm hằng số trên `chunkParagraphs`, dòng ~71), `src/core/pipeline.ts` (thêm hàm gần `sha16`, dòng 94)
- Test: `src/core/text/chunker.test.ts` (hoặc file test chunker hiện có), `src/core/pipeline.test.ts`

**Interfaces:**
- Produces: `export const CHUNKER_VERSION: number` (= 1); `export function cacheIdentity(p: { maxChunkChars: number; cacheTag?: string }): string` (16 hex, ổn định).

- [ ] **Step 1: Viết test (đỏ)**
  - `pipeline.test.ts`: `cacheIdentity` đổi khi đổi `maxChunkChars`; đổi khi đổi `cacheTag`; `cacheTag` `undefined` và `""` cho cùng kết quả; hai lần gọi cùng đầu vào bằng nhau; khớp regex `/^[0-9a-f]{16}$/`.
  - Test chunker "vân tay": chạy `chunkParagraphs(splitParagraphs(SAMPLE), 80)` trên một văn bản mẫu nhiều đoạn có dấu, băm `JSON.stringify(chunks.map(c => [c.text, c.speak, c.pauseAfterMs]))` bằng sha256, so với hằng `EXPECTED`. Thông báo lỗi: `"chunkParagraphs đổi đầu ra: hãy tăng CHUNKER_VERSION rồi cập nhật EXPECTED"`. Lần đầu chạy in giá trị thật để điền `EXPECTED`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/pipeline.test.ts src/core/text` → FAIL (thiếu export).
- [ ] **Step 3: Cài `CHUNKER_VERSION = 1` (kèm comment quy ước tăng khi đầu ra chunker đổi) và `cacheIdentity`** = `sha16(JSON.stringify({ m, t: cacheTag ?? "", c: CHUNKER_VERSION }))`. Không đụng khoá chunk ở `pipeline.ts:155`.
- [ ] **Step 4: Chạy lại** → PASS; `npx vitest run src/core/text/golden.test.ts` vẫn PASS.
- [ ] **Step 5: Commit** `feat(cache): CHUNKER_VERSION và cacheIdentity`.

**Xong khi:** test mới xanh, golden xanh.

### Task F2: migration `work_cache_key` và ghi snapshot (FT-04)

**Files:**
- Modify: `src/core/library/store.ts` (thêm phần tử cuối `MIGRATIONS`, sau dòng 145), `src/core/library/library.ts:1083-1096` (`noteWorkStart`), `src/core/library/worker.ts:254`, `src/core/library/test-helpers.ts:65` (`dropWorkColumns` thêm `"work_cache_key"`)
- Test: `src/core/library/open.test.ts` (test migration ở dòng ~183), `src/core/library/jobs.test.ts` (describe có `mkWork`, `clocked`, `story`)

**Interfaces:**
- Consumes: `cacheIdentity` (F1).
- Produces: cột `chapters.work_cache_key TEXT NULL`; `noteWorkStart(chapterId, snap: { textHash; provider; voice; rate; cacheKey: string })`.

- [ ] **Step 1: Test migration (đỏ).** Trong `open.test.ts` thêm test kiểu "opening a library from the previous schema…" nhưng `user_version = SCHEMA_VERSION - 1` với cột `work_cache_key` bị bỏ: sau mở, `PRAGMA table_info(chapters)` có `work_cache_key`, dữ liệu truyện giữ nguyên, `user_version = SCHEMA_VERSION`.
- [ ] **Step 2: Test `noteWorkStart` (đỏ)**, trong `jobs.test.ts`, bốn ca với một chương có `work_complete = 1`, bốn trường cũ khớp và có file audio trong `.work/<id>/<hash>/` (dùng `mkWork`):
  1. `work_cache_key` NULL + `cacheKey: "k1"` → `work_complete` vẫn 1, khoá ghi `"k1"` (dữ liệu cũ không bị hạ).
  2. khoá `"k1"` + `"k1"` → vẫn 1.
  3. khoá `"k1"` + `"k2"` → `work_complete` về 0, khoá ghi `"k2"`.
  4. khoá khác nhưng bốn trường cũ cũng khác → 0 (hành vi cũ).
- [ ] **Step 3: Chạy** → FAIL.
- [ ] **Step 4: Cài.** Migration: `ALTER TABLE chapters ADD COLUMN work_cache_key TEXT;` (comment: NULL = dữ liệu cũ, chưa biết). `noteWorkStart`: điều kiện `same` thêm `&& (old.work_cache_key === null || old.work_cache_key === snap.cacheKey)`; `UPDATE` ghi `work_cache_key`; `SELECT` đọc thêm cột đó. Worker: `lib.noteWorkStart(chapterId, { textHash, ...eff, cacheKey: cacheIdentity(provider) })` (biến `provider` đã dựng ở dòng 249).
- [ ] **Step 5: Chạy** `npx vitest run src/core/library` → PASS (kể cả các test `dropWorkColumns` cũ).
- [ ] **Step 6: Commit** `feat(cache): ghi work_cache_key vào ảnh chụp cache`.

**Xong khi:** migration và 4 ca xanh; thư viện cũ mở được; `npm run typecheck` sạch.

### Task F3: `audioOf` so khoá (FT-04, IE-01)

**Files:**
- Modify: `src/core/library/library.ts:170-210` (`chapterStatus`, `audioOf`) và các vòng gọi ở dòng ~566, ~987, ~1315
- Test: `src/core/library/jobs.test.ts` (hoặc `library.test.ts`, nơi đã có `run(...)` + trạng thái `audio`)

**Interfaces:**
- Consumes: `cacheIdentity` (F1), `work_cache_key` (F2).
- Produces: `chapterStatus(ch, story, defaults, active?, keys?: Map<string, string | null>)`. `keys` memo **theo một lần liệt kê**: `provider id → khoá hiện tại | null`. Mặc định `new Map()`.

- [ ] **Step 1: Viết test (đỏ).** Dựng thư viện với `voiceProvider: () => current` (biến `current` đổi được, một `FakeProvider` có `Object.assign(p, { cacheTag })` như `pipeline.test.ts`). Render một chương (`run(lib, current)`), rồi đọc `audio` của chương qua API liệt kê hiện có (`storyView`/`showStory`):
  - cùng provider → `"san-sang"`.
  - `current` đổi `maxChunkChars` 1000 → 200 → `"can-tao"`.
  - đổi `cacheTag` → `"can-tao"`.
  - đặt tay `work_cache_key = NULL` + đổi cấu hình → vẫn `"san-sang"` (dữ liệu cũ).
  - `voiceProvider` ném `UnknownProviderError` → vẫn `"san-sang"`, không ném.
  - `getProvider` được gọi **một lần** cho nhiều chương cùng provider trong một lần liệt kê (đếm lời gọi `voiceProvider` với 3 chương).
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài.** Trong `audioOf`, sau khi bốn trường cũ khớp: nếu `ch.work_cache_key !== null`, lấy `cur = keys.get(eff.provider)` (nếu chưa có: `try { cacheIdentity(provider) } catch { null }` với provider từ `this.opts.voiceProvider ?? getProvider`, lưu vào `keys`); `cur !== null && cur !== ch.work_cache_key` → `none`. Các vòng lặp truyền chung một `Map`.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library src/main` → PASS.
- [ ] **Step 5: Đột biến tay.** Đổi `!==` thành `===` ở so khoá: test phải FAIL; hoàn lại.
- [ ] **Step 6: Commit** `fix(cache): nhãn âm thanh tính cả maxChunkChars, cacheTag, phiên bản chunker`.

**Xong khi:** 6 ca xanh, đột biến bị bắt.

### Task F4: stand-in `fake` giữ `cacheTag/maxChunkChars` (quan sát được ở test/e2e)

**Files:**
- Modify: `src/core/providers/index.ts:40-50` (`ttsFromConfig`)
- Test: `src/core/providers/registry.test.ts` (hoặc test của `ttsFromConfig` hiện có)

- [ ] **Step 1: Test (đỏ).** `ttsFromConfig(cfg, { N2A_PROVIDER: "fake" })` có `cacheTag === customCacheTag(cfg)` và `maxChunkChars === cfg.maxChunkChars`; `name` vẫn là `"fake"`.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài**: object trả về thêm `maxChunkChars: real.maxChunkChars, cacheTag: real.cacheTag`.
- [ ] **Step 4: Chạy toàn bộ** `npx vitest run`. Nếu một test cũ phụ thuộc `maxChunkChars` của fake (1000), sửa test cho đúng giá trị cấu hình, không sửa code.
- [ ] **Step 5: Commit** `fix(providers): stand-in fake giữ cacheTag và maxChunkChars của provider thật`.

### Task F5: dọn thư mục hash cũ sau publish (FT-05)

**Files:**
- Modify: `src/core/pipeline.ts` (`ConvertResult` dòng 40-48 và `return` dòng ~267), `src/core/library/library.ts` (hàm mới), `src/core/library/worker.ts` (sau `publish` ok, dòng ~291-293 hoặc cuối `publish` ở khối `workKeepHours`, dòng ~371)
- Test: `src/core/pipeline.test.ts`, `src/core/library/jobs.test.ts`

**Interfaces:**
- Produces: `ConvertResult.workDir: string` (đường dẫn tuyệt đối thư mục hash); `Library.pruneStaleHashDirs(chapterId: number, keepDir: string): Promise<number>` trả số thư mục đã xoá.

- [ ] **Step 1: Test (đỏ).**
  - `pipeline.test.ts`: `result.workDir` bằng `<workRoot>/<16 hex>` và tồn tại khi `keepWork: true`.
  - `jobs.test.ts`: render chương; sửa văn bản chương bằng đúng cách test hiện có sửa chương (tìm `action: "updated"` trong `library.test.ts`); render lại; `readdir(.work/<id>)` chỉ còn **một** thư mục hash (cộng `video.*` nếu còn). Ca an toàn: thư mục tên không phải 16 hex (ví dụ `keep-me`) và file lẻ không bị xoá; chương đang trong job chưa xong thì `pruneStaleHashDirs` vẫn chỉ xoá theo tên hash (gọi trực tiếp, kiểm); `rm` lỗi (hook `fsOps.rm`) không ném.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài.** `convert` trả `workDir: work`. `pruneStaleHashDirs`: `readdir(workDir(chapterId), { withFileTypes })`, chỉ thư mục khớp `^[0-9a-f]{16}$` và khác `basename(keepDir)`, xoá bằng `this.doRm(...).catch(() => {})`. Worker gọi nó **sau khi `publish` trả `"ok"`** và `workKeepHours > 0` (trong nhánh `else` của khối `=== 0` hiện có).
- [ ] **Step 4: Chạy** `npx vitest run src/core src/main` → PASS.
- [ ] **Step 5: Commit** `fix(cache): xoá thư mục hash cũ sau khi render thành công`.

**Xong khi:** sửa văn bản 2 lần + render lại để lại đúng 1 thư mục hash.

### Task F6: publish lỗi để lại `video.mp4` (FT-06)

**Files:**
- Modify: `src/core/library/worker.ts:294-313` (nhánh `catch`, phần `failed`)
- Test: `src/core/library/jobs.test.ts`

- [ ] **Step 1: Test (đỏ).** Làm publish ném: sau khi tạo truyện, xoá `<slug>/out` và thay bằng **file thường** cùng tên (`mkdir(out, { recursive })` trong `publish` sẽ ném). Chạy `run(lib)`:
  - `summary.failed === 1`, job item `loi`.
  - `.work/<id>/video.mp4` và `video.srt` **không còn**.
  - với `workKeepHours = 48`: thư mục hash (chunk) còn.
  - với `workKeepHours = 0`: cả `.work/<id>` không còn, `work_complete = 0`, `work_used_at` NULL.
  - ca ngắt (`signal` abort giữa chừng) **không** xoá gì (chương chạy lại từ cache).
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài.** Trong nhánh `message`/`failed` (không phải `why !== null`): `rm` `video.mp4`, `video.srt` trong `work` (`force: true`); nếu `lib.getDefaults().workKeepHours === 0` thì `rm(work, { recursive: true, force: true })` và `UPDATE chapters SET work_complete = 0, work_used_at = NULL`. Mọi `rm` nuốt lỗi.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library` → PASS.
- [ ] **Step 5: Commit** `fix(cache): chương lỗi publish không để video tạm`.

### Task F7: CLI tự dọn quá hạn sau `n2a run` (FT-01)

**Files:**
- Modify: `src/cli/library-cli.ts` (`runCommand`, sau `runQueue`, khối `try` dòng ~437-448)
- Test: `src/cli/library-cli.test.ts`

- [ ] **Step 1: Test (đỏ).** Thư viện + 2 chương (helper `chapter(n)`). `call(["run","--json"])`. Lùi `work_used_at` của chương 1 đi 3 ngày bằng `openDb(join(lib,"library.db"), false).run("UPDATE chapters SET work_used_at = work_used_at - 3*86400000 WHERE id = 1")`. Thêm chương 3 và chạy `call(["run"])` (không `--json`):
  - `.work/1` không còn; `.work/2` còn (chưa hết hạn).
  - `err` chứa `"Đã dọn cache quá hạn của 1 chương"`; mã thoát 0.
  - ca `--json`: cùng thiết lập nhưng `err` **không** chứa dòng đó và `out` không có sự kiện mới.
  - ca bị ngắt (`signal` đã abort): không sweep.
  - ca sweep ném (`vi.spyOn(Library.prototype, "sweepWork").mockRejectedValue`): mã thoát vẫn 0, `err` có cảnh báo "Không dọn được cache quá hạn".
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài.** Sau `runQueue` nếu `!s.interrupted && lib.queueInfo().pendingJobs === 0`: `try { r = await lib.sweepWork() } catch (e) { io.err(cảnh báo) }`; `r.removed > 0 && !json` → một dòng stderr, dùng cùng cách làm tròn MB như `cache clean` (`library-cli.ts:298`).
- [ ] **Step 4: Chạy** `npx vitest run src/cli` → PASS.
- [ ] **Step 5: Commit** `feat(cli): n2a run tự dọn cache quá hạn khi hàng chờ trống`.
- [ ] **Step 6:** Cập nhật `docs/cli-json.md` **không cần** (không đổi); thêm một câu vào `README.md` dòng 82 ("`n2a run` tự dọn cache quá hạn khi xong") ở task G3.

### Task F8: sweep nền, huỷ được (FT-02)

**Files:**
- Modify: `src/core/library/library.ts` (`removeWorkEntries` ~1207, `sweepWork` 1222), `src/main/controller.ts` (`tryOpen` 113-133, `chooseLibrary` 135-158, `sweepSafely` 171, `shutdown`)
- Test: `src/core/library/jobs.test.ts`, `src/main/controller.test.ts` (cạnh các test sweep ở dòng ~740-830)

**Interfaces:**
- Produces: `Library.sweepWork(o?: { signal?: AbortSignal })`; `Controller.sweeping: { lib; ctl: AbortController; done: Promise<void> } | null` (private); `Controller.stopSweep(): Promise<void>`.

- [ ] **Step 1: Test lõi (đỏ).** `jobs.test.ts`: 3 cache quá hạn; `sweepWork({ signal })` với signal đã abort → `removed: 0`, 3 thư mục còn; abort sau thư mục đầu (hook `fsOps.rm`) → `removed < 3`, không ném.
- [ ] **Step 2: Test controller (đỏ).**
  - `tryOpen` trả về (state `ready`) **khi `sweepWork` còn treo**: `spyOn(Library.prototype, "sweepWork")` trả Promise điều khiển được; `await ctl.tryOpen(path)` không bị chặn; sau đó giải phóng, cache quá hạn bị xoá và phát `changed`.
  - `ctl.shutdown()` trong lúc sweep treo: signal truyền cho `sweepWork` đã `aborted`, `library.close()` chỉ chạy sau khi sweep kết thúc (ghi thứ tự bằng mảng sự kiện), không có `unhandledRejection` (mẫu ở test "closing the library before the worker exits", dòng ~810).
  - `chooseLibrary` sang thư viện khác khi sweep cũ treo: sweep cũ bị abort.
  - các test sweep hiện có ("choosing a library sweeps it too", dòng 755) đổi sang `await vi.waitFor(...)`.
- [ ] **Step 3: Chạy** → FAIL.
- [ ] **Step 4: Cài.** `removeWorkEntries(mode, signal?)` kiểm `signal?.aborted` đầu mỗi vòng lặp. Controller: `scheduleSweep(lib)` tạo `AbortController`, đặt `this.sweeping`, chạy `sweepSafely(lib, signal)` sau `setImmediate`, bỏ `await sweepSafely` ở `tryOpen`/`chooseLibrary`; `stopSweep()` abort + `await done`, gọi trước mọi `library.close()` (`tryOpen`, `chooseLibrary`, `shutdown`). Nhánh "hàng chờ xong" (`startWorker`, dòng ~189) dùng cùng `scheduleSweep`.
- [ ] **Step 5: Chạy** `npx vitest run src/main src/core/library` → PASS.
- [ ] **Step 6: Commit** `perf(app): sweep file tạm chạy nền, không chặn cửa sổ`.
- [ ] **Step 7: Đo lại** (tuỳ chọn, nên làm): thư viện giả 300 chương × 40 file; ghi thời gian từ `app.whenReady` đến `createWindow` trước/sau vào mô tả PR. Câu hỏi mở #9 của spec.

**Xong khi:** test treo/huỷ xanh; `main/index.ts` không cần sửa (không còn `await` sweep trong `start()`).

### Task F9: trạng thái trong lúc đổi thư viện (FT-07)

**Files:**
- Modify: `src/main/controller.ts:135-158` (`chooseLibrary`)
- Test: `src/main/controller.test.ts` (cạnh `launches`, dòng 20/40)

- [ ] **Step 1: Test tái hiện (đỏ).** Hai thư viện A, B; B có một job chờ, hàng chờ không tạm dừng. Mở A (`ready`). Ghi lại **đường dẫn** mỗi lần `launchWorker` được gọi (mở rộng deps mock ở dòng ~40 thành `launchedPaths: string[]`). `spyOn(Library.prototype, "retryPending")` treo lần gọi đầu của B bằng Promise điều khiển. `const p = ctl.chooseLibrary(B)`; trong lúc treo `await ctl.tick()`; giải phóng, `await p`. Khẳng định `launchedPaths` rỗng hoặc chỉ chứa B (không bao giờ A).
- [ ] **Step 2: Chạy** → FAIL (worker mở trên A). Nếu **không** đỏ, dừng lại, ghi vào mô tả PR rằng FT-07 không tái hiện được, bỏ Step 3 và giữ test như test chặn hồi quy.
- [ ] **Step 3: Cài.** Trong `chooseLibrary`, đặt `this.state = { kind: "ready", path: root }` ngay cùng lúc `this.library = library` (trước `retryPending`); bỏ gán trùng ở cuối.
- [ ] **Step 4: Chạy** `npx vitest run src/main` → PASS.
- [ ] **Step 5: Commit** `fix(app): đặt state cùng lúc đổi thư viện`.

### Task F10: `cacheInfo` không tải lại theo tiến độ (FT-03)

**Files:**
- Modify: `src/renderer/src/view.ts` (thêm `liveDelay`), `src/renderer/src/api.ts:31-62` (`useLive` thêm tham số), `src/renderer/src/SettingsScreen.tsx:16`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Produces: `liveDelay(e: { type: string }, o?: { queue?: boolean }): number | null`; `useLive(load, deps, o?: { queue?: boolean })`.

- [ ] **Step 1: Test (đỏ).** `liveDelay({type:"queue"})` = 500; `liveDelay({type:"queue"},{queue:false})` = `null`; `liveDelay({type:"changed"},{queue:false})` = 100; `{type:"state"}` = 100.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3: Cài.** `useLive` gọi `liveDelay(e, o)` thay biểu thức ở dòng 54; `null` thì bỏ qua sự kiện. `SettingsScreen.tsx:16` truyền `{ queue: false }` cho `cacheInfo` (các `useLive` khác của màn đó giữ mặc định).
- [ ] **Step 4: Chạy** test + `npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `perf(app): Cài đặt không quét cache theo từng sự kiện tiến độ`.

---

# Nhóm G: CI

### Task G1: test canh workflow (CB-06, CB-07) — làm SAU G2

**Files:**
- Create: `src/boundaries/workflows.test.ts`

- [ ] **Step 1: Viết test**, đọc văn bản YAML bằng `readFileSync` + regex (không dependency), mỗi `test` một ý:
  - `ci.yml`: có `push:` với `branches: [main]`; có `permissions:` ở đầu dòng (cấp workflow); mọi `jobs.<tên>:` có `timeout-minutes:` (đếm số `timeout-minutes` ≥ số job).
  - `installer.yml` tồn tại **hoặc** `README.md` chứa cụm `"chưa bật"` cạnh chữ `Installer` (phương án dự phòng, câu hỏi mở #5).
  - `claude-code.yml`: chứa `author_association` ở điều kiện `if` của `claude-exec`.
- [ ] **Step 2: Chạy** `npx vitest run src/boundaries/workflows.test.ts` → **FAIL cho tới khi người làm tay xong G2** (đó là mục đích). Không commit file này trước khi G2 xong, để CI không đỏ.
- [ ] **Step 3: Sau khi G2 được merge**, chạy lại → PASS; commit `test(ci): canh trigger, permissions, timeout và installer.yml`.

### Task G2: phần LÀM TAY (bot không sửa được workflow)

**Người có quyền** làm các mục dưới, mỗi mục một commit. Đây là nội dung đã chuẩn bị sẵn.

- [ ] **A. `.github/workflows/ci.yml` (CB-06, E2E-03)**
  - `on:` thêm trước `pull_request`:
    ```yaml
    push:
      branches: [main]
      paths-ignore: ["docs/**", "**/*.md", ".gitignore", ".gitattributes", ".github/workflows/claude-code.yml", ".github/workflows/network.yml"]
    ```
  - Dưới `concurrency:` thêm `permissions:\n  contents: read`.
  - Job `check`: thêm `timeout-minutes: 30`.
  - Sau Đợt 1, job `e2e-app` thêm bước chạy e2e mới (sau bước `test:e2e:app`): `- run: xvfb-run -a npm run test:e2e:flows`, và `timeout-minutes: 20`.
  - Hai bước "Build Windows package"/"Upload" đã đúng điều kiện `push` + `main`; không sửa.
- [ ] **B. `.github/workflows/installer.yml` (CB-06)**: chép nguyên khối YAML trong `docs/ci-installer.md`, thêm `permissions:\n  contents: read` ở cấp workflow và `timeout-minutes: 45` ở job `installer`. Merge xong thêm job vào check bắt buộc (roadmap 5.8).
  - Nếu chưa muốn bật: bỏ B, ở task G3 dùng phương án dự phòng.
- [ ] **C. `.github/workflows/claude-code.yml` (CB-07, repo private → mức thấp)**
  - `if` của `claude-exec`: thêm điều kiện
    ```
    ((github.event_name == 'issue_comment' && contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.comment.author_association)) ||
     (github.event_name == 'issues' && contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.issue.author_association)))
    ```
    kết hợp bằng `&&` với điều kiện `@claude` đang có.
  - `claude-exec`: thêm `timeout-minutes: 60`.
  - Ghim plugin: xem tài liệu `anthropics/claude-code-action` về `plugin_marketplaces` có nhận ref/commit không (Context7 không dùng được lúc viết plan, **chưa kiểm**). Nếu có, ghim SHA đã duyệt của `obra/superpowers`; nếu không, ghi vào `docs/ci-installer.md` rằng plugin chưa ghim và rủi ro chấp nhận vì repo private.
  - Ghi chú: nếu repo chuyển public, nâng CB-07 lên mức Cao (PAT ghi + OAuth + plugin chưa ghim trong cùng job) và bắt buộc làm hết ba mục trên.
- [ ] **D.** Sau khi merge A-C, báo để chạy G1 Step 3.

### Task G3: tài liệu khớp thực tế (bot làm được)

**Files:**
- Modify: `README.md` (dòng 11 và 82), `AGENTS.md` (đoạn "Kept voice", dòng 28; đoạn CI dòng 32/34), `docs/ci-installer.md`

- [ ] **Step 1: `README.md:82`**: thêm "`n2a run` tự dọn cache quá hạn khi hàng chờ trống".
- [ ] **Step 2: `AGENTS.md`**: trong đoạn "Kept voice" thêm: ảnh chụp có `work_cache_key` (`cacheIdentity` = `maxChunkChars` + `cacheTag` + `CHUNKER_VERSION`, tăng `CHUNKER_VERSION` khi đầu ra chunker đổi, test vân tay nhắc); `NULL` = dữ liệu cũ không bị hạ nhãn; `sweepWork` chạy nền ở app, cuối `n2a run` ở CLI; thư mục hash cũ bị xoá sau publish thành công; chương lỗi publish dọn `video.*` (và cả thư mục khi giờ giữ = 0).
- [ ] **Step 3: `README.md:11`**: nếu B (installer.yml) **chưa** được làm, đổi thành "Bộ cài: workflow `Installer` chưa bật; xem `docs/ci-installer.md`". Nếu đã làm, giữ nguyên.
- [ ] **Step 4: `docs/ci-installer.md`**: thêm `permissions`/`timeout-minutes` vào YAML mẫu cho khớp mục G2-B; thêm mục "Bảo mật `claude-code.yml`" tóm tắt G2-C.
- [ ] **Step 5: Chạy** `npx vitest run src/boundaries` → PASS (không đổi hành vi). Commit `docs: cache key, sweep CLI, trạng thái CI`.

---

# Nhóm H: bổ sung test

### Task H1: biên hạn đúng bằng 48 giờ (TU-03)

**Files:** Test: `src/core/library/jobs.test.ts` (describe cạnh dòng ~173)

- [ ] **Step 1: Viết test.** Dùng `clocked()` và `mkWork`; đặt `work_used_at` bằng `t - 48 * H` (đúng hạn) → `sweepWork().removed === 0` và thư mục còn; đặt `t - 48 * H - 1` → `removed === 1`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/jobs.test.ts -t "keep hours boundary"` → PASS.
- [ ] **Step 3: Đột biến.** Đổi `>` thành `>=` ở `library.ts:1183`: test FAIL; hoàn lại.
- [ ] **Step 4: Commit** `test(cache): biên đúng hạn giữ`.

### Task H2: kiểm tra lại "chương đang hoạt động" ngay trước rename (TU-06)

**Files:**
- Modify: `src/core/library/library.ts` (`LibraryOptions.fsOps` dòng 44 thêm `mkdir?`; hàm `doMkdir` cạnh `doRename` dòng 122; `removeWorkEntry` 1167-1205)
- Test: `src/core/library/jobs.test.ts` (cạnh test "a job added after the check but before the rename…", dòng ~199)

**Interfaces:** `fsOps.mkdir?: (path: string) => Promise<void>` (mặc định `mkdir(path, { recursive: true })`).

- [ ] **Step 1: Test (đỏ).** `clocked({ mkdir: async (p) => { hook?.(); await mkdir(p, { recursive: true }); } })`; cache quá hạn cho chương 1; `hook` tạo job cho chương đó (như test hiện có). `sweepWork()` → `removed: 0`, thư mục chương **còn nguyên**, và `existsSync(.work/.trash)` không chứa mục nào của chương. Thêm ca chế độ `all` (`cleanCache()` → `active: 1`).
- [ ] **Step 2: Chạy** → FAIL (hiện kiểm tra lại nằm trước `mkdir`, nên rename vẫn xảy ra).
- [ ] **Step 3: Cài.** Dùng `this.doMkdir` cho `.trash`; **dời** kiểm tra lại `cacheInUse` (dòng 1188) xuống ngay sau `mkdir`, trước `doRename`; comment nói rõ "ngay trước rename". Test cũ (hook trong `rename`) giữ nguyên: cửa sổ còn lại đó được chấp nhận và có tài liệu.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library` → PASS.
- [ ] **Step 5: Đột biến.** Xoá lần kiểm tra mới: Step 1 FAIL; hoàn lại.
- [ ] **Step 6: Commit** `fix(cache): kiểm tra lại chương đang hoạt động ngay trước rename`.

### Task H3: `env` của CLI tới text/image provider, và `UnknownProviderError` (TU-02, TU-05)

**Files:**
- Test: `src/cli/library-cli.test.ts`; Create: `src/core/ai/unknown-provider.test.ts`

- [ ] **Step 1: TU-02 (CLI).** Trong `library-cli.test.ts` thêm hai test dùng `vi.stubEnv("N2A_PROVIDER", "")` và `vi.stubEnv("N2A_CONFIG_DIR", <thư mục rỗng trong dir>)` (để mutant rơi về `process.env` chắc chắn lỗi, dù máy dev có provider thật). Gọi `call(["story","summarize",slug,"--json"], { env: { N2A_PROVIDER: "fake", N2A_CONFIG_DIR: join(dir,"cfg") } })` và `["story","cover",slug,"--count","1","--out",<dir>,"--json"]` với truyện có một chương: mã thoát 0 và kết quả có nội dung (mô tả không rỗng / một file ảnh).
- [ ] **Step 2: Chạy** → PASS. **Đột biến**: sửa `library-cli.ts:358` thành `getTextProvider()` và `:359` thành `getImageProvider()` lần lượt; test tương ứng FAIL (mã 2 `AiNotConfigured`); hoàn lại.
- [ ] **Step 3: TU-05.** `unknown-provider.test.ts`: `vi.mock("../providers/index", async (orig) => ({ ...(await orig<typeof import("../providers/index")>()), getTextGenerator: () => { throw new UnknownProviderError("gone") }, getImageGenerator: () => { throw new UnknownProviderError("gone") } }))`. (Kiểm tra đường import thật của `core/ai/index.ts` và dùng đúng đường đó.) Dựng `config.json` tạm có đúng một provider `text` và một `image` (`N2A_CONFIG_DIR` qua `env`), để `pickAiProvider` trả id. Khẳng định `getTextProvider(env)` và `getImageProvider(env)` ném `AiNotConfigured` (không phải `UnknownProviderError`) với thông điệp `TEXT_NOT_CONFIGURED`/ảnh tương ứng.
- [ ] **Step 4: Đột biến**: bỏ khối `if (e instanceof UnknownProviderError)` ở `core/ai/index.ts:41`: test FAIL; hoàn lại.
- [ ] **Step 5: Commit** `test(ai): env của CLI tới provider AI; Unknown thành AiNotConfigured`.

### Task H4: đầu ra văn bản của `n2a run` (TU-04)

**Files:** Test: `src/cli/library-cli.test.ts`

- [ ] **Step 1: Test** bốn ca (không `--json`), thư viện có chương: 
  - thành công: `code 0`, `out` bằng `"Đã làm 1 chương, 0 lỗi.\n"`, `err` chứa `"Job #1: 1 chương"`, `"Chương #1:"`, `"Xong:"`.
  - có chương lỗi (provider `PermanentProviderError`, mẫu ở dòng ~225): `code 1`, `err` chứa `"Lỗi chương #1:"`, `out` `"Đã làm 0 chương, 1 lỗi.\n"`.
  - hàng chờ đang tạm dừng (`call(["queue","pause"])` rồi `run`): `code 0`, `out` khớp `/Hàng chờ đang tạm dừng \(.+\)\. Chạy "n2a queue resume"\./`.
  - bị ngắt (`AbortController` đã abort truyền qua `signal`): `code 130`, `err` chứa `'Đã dừng. Chạy lại "n2a run" để tiếp tục từ đoạn đã xong.'`.
- [ ] **Step 2: Chạy** → PASS (đây là test khoá hành vi đang có). **Đột biến**: đổi chữ "lỗi" thành "loi" ở `library-cli.ts` (thông điệp kết quả): ca đầu FAIL; hoàn lại.
- [ ] **Step 3: Commit** `test(cli): khoá đầu ra văn bản của n2a run`.

### Task H5: dọn thư mục tạm của test (TU-07) — sau Đợt 1

**Files:** Create: `vitest.global-setup.ts`; Modify: `vitest.config.ts` (thêm `globalSetup: ["./vitest.global-setup.ts"]`, **không đụng** `setupFiles` của Đợt 1)

- [ ] **Step 1: Đo trước**: `find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'n2a-*' | wc -l`, chạy `npx vitest run`, đo lại; ghi số mới sinh (kỳ vọng ~78).
- [ ] **Step 2: Cài** `export default function setup(): () => void`: `mkdtempSync(join(tmpdir(), "n2a-vitest-"))`, lưu giá trị cũ của `TMPDIR`, `TEMP`, `TMP`, gán cả ba về thư mục đó; hàm trả về (teardown) khôi phục và `rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })` bọc `try/catch` (lỗi xoá không làm đỏ lượt chạy).
- [ ] **Step 3: Kiểm**: chạy lại `npx vitest run`; số `n2a-*` dưới thư mục tạm **gốc** không tăng; trong lúc chạy, `os.tmpdir()` trong một test trỏ vào `n2a-vitest-*` (thêm một test nhỏ `src/boundaries/tmpdir.test.ts` khẳng định `tmpdir()` chứa `n2a-vitest-`). Nếu worker không thừa kế env, chuyển sang đặt trong `setupFiles` riêng `vitest.tmp-setup.ts`.
- [ ] **Step 4: Commit** `test: mỗi lượt vitest dùng thư mục tạm riêng và xoá khi xong`.

### Task H6: `cleanCache` và cờ nền trong controller (E2E-04)

**Files:** Test: `src/main/controller.test.ts` (cạnh dòng ~832-839; dùng helper `libraryWithCaches`, `call`)

- [ ] **Step 1: Test `cleanCache`.** `libraryWithCaches()` có một cache của chương trong job chưa xong và một không: `await call("cleanCache")` trả `removed: 1`, `active: 1`; thư mục không dùng mất, thư mục trong job còn; `out/*.mp4` còn nguyên; `cacheInfo` sau đó `removable: 0`.
- [ ] **Step 2: Test cờ nền.** Tạo truyện bằng `addStory({ name, background: <png> })` (cờ `bg_from_thumbnail = 0`); `await call("setStory", slug, { backgroundFromThumbnail: true })`; đọc `lib.db.get("SELECT bg_from_thumbnail FROM stories WHERE slug = ?")` bằng 1. Ca `backgroundFromThumbnail: false`/vắng: không đổi cờ (khoá hành vi `=== true`, `api.ts:241`).
- [ ] **Step 3: Chạy** → PASS. **Đột biến 1**: đổi `cleanCache: () => lib().cleanCache()` (`api.ts:532`) thành hàm trả `{removed:0,...}`: Step 1 FAIL. **Đột biến 2**: bỏ dòng `backgroundFromThumbnail` (`api.ts:241`): Step 2 FAIL. Hoàn lại cả hai.
- [ ] **Step 4: Commit** `test(main): cleanCache và backgroundFromThumbnail qua api`.

### Task H7: tách logic thuần của dialog sang `view.ts` (5.3.3)

**Files:**
- Modify: `src/renderer/src/view.ts` (cạnh `backgroundPreview`, dòng 238-250), `src/renderer/src/StoryDialog.tsx` (dòng ~212 `bgShown`, ~236-247 `submit`)
- Test: `src/renderer/src/view.test.ts`

**Interfaces (Produces):**
- `backgroundShown(o: { story: boolean; bg: string | undefined; thumb: string | undefined; bgFromThumb: boolean; pickedBg: string | null; thumbShown: string | null; savedBg: string | null }): string | null`, đúng ngữ nghĩa dòng hiện tại: `follows = bgFromThumb || (!story && !bg)`; `bg` chọn rồi → `pickedBg`; `follows && thumb && !thumbShown` → `null`; còn lại `backgroundPreview({ picked: pickedBg, fromThumb: follows, thumb: thumbShown, saved: savedBg })`.
- `storyPatch(f: { name; url; desc; thumb; bg; bgFromThumb: boolean; savedBgFromThumb: boolean; pair: { provider: string; voice: string } | null; rate: number | null }): { name; sourceUrl; description; thumbnail; background; backgroundFromThumbnail: true | undefined; provider: string | null; voice: string | null; rate: number | null }`.
- `previewArgs(patch, saved: { provider: string | null; voice: string | null; rate: number | null }, bg: string | undefined): { provider?; voice?; rate?; background: boolean }`: bộ ba chỉ có khi khác bản lưu; `background = !!bg || patch.backgroundFromThumbnail === true`.

- [ ] **Step 1: Test (đỏ)** trong `view.test.ts`:
  - bảng 2 (story mới/sửa) × 2 (có/không `bg`) × 2 (`bgFromThumb`) × 3 (không `thumb`; `thumb` đang tải = `thumbShown null`; `thumb` sẵn sàng) chạy qua `backgroundShown` và so với **bảng literal** cho các hàng chính (mới + không chọn gì + thumb sẵn sàng → ảnh thumb; sửa + đã tick + thumb đang tải → `null`; `bg` đã chọn → `pickedBg` bất kể ô tick; sửa + không tick + không chọn gì → `savedBg`), cộng một kiểm tra tính chất: không bao giờ trả `savedBg` khi `bg` đã chọn.
  - `storyPatch`: giữ `backgroundFromThumbnail` đúng bảng `bgFromThumbSend` (mở rồi lưu không đổi → `undefined`; đổi thumb khi đang tick → `true`); cặp giọng `null` → `provider/voice` `null`.
  - `previewArgs`: giọng không đổi → chỉ có `background`; giọng đổi → có đủ ba trường; `bg` chọn → `background: true`.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài** ba hàm; `StoryDialog.tsx` gọi lại chúng (giữ nguyên hành vi, không đổi UI). 
- [ ] **Step 4: Chạy** `npx vitest run src/renderer` và `npm run typecheck` → PASS; `npm run build:app` thành công.
- [ ] **Step 5: Commit** `refactor(ui): tách logic preview và patch của dialog sửa truyện sang view.ts`.

### Task H8: `dataUrlOf` (E2E-05) và trần kích thước

**Files:** Modify: `src/main/api.ts:39-40,207-215`; Test: `src/main/controller.test.ts` (cạnh dòng 171)

- [ ] **Step 1: Test MIME + khứ hồi (xanh ngay):** `imageData` của `.jpg` → tiền tố `data:image/jpeg;base64,`; `.gif` → `data:image/gif;base64,`; giải base64 ra đúng byte gốc.
- [ ] **Step 2: Test trần (đỏ).** **Chỉ làm khi chủ dự án chốt quyết định #4 (xem spec, câu hỏi mở #1); nếu chưa, bỏ Step 2-3.** Tệp 26 MB tạo bằng `truncate` (thưa, không tốn đĩa) → `imageData` ném `InputError` chứa `"quá lớn"`; tệp đúng 25 MB qua được.
- [ ] **Step 3: Cài.** `const MAX_IMAGE_BYTES = 25 * 1024 * 1024`; `dataUrlOf` `stat` trước, vượt trần ném `InputError("Ảnh quá lớn (tối đa 25 MB).")`; `imageData` để `InputError` đi qua thay vì đổi thành "Không đọc được ảnh". `storyBackground` vẫn trả `null` khi lỗi.
- [ ] **Step 4: Chạy** `npx vitest run src/main` → PASS. **Commit** `test(main): dataUrlOf và trần kích thước ảnh`.

### Task H9: e2e cho ba tính năng Dec-4 (nháp d1, d2, d3; E2E-06) — sau Đợt 1

Nháp gốc ở `/tmp/claude-1000/s/287720529732/scratchpad/e2e-drafts/` (có thể đã mất); thiết kế dưới đây đủ để dựng lại.

**Files:**
- Create: `scripts/e2e/lib/harness.mjs`, `scripts/e2e/flows/cache.mjs`, `scripts/e2e/flows/import-export.mjs`, `scripts/e2e/flows/story-dialog.mjs`, `scripts/e2e/flows/run-all.mjs`
- Modify: `package.json` (thêm `"test:e2e:flows": "node scripts/e2e/flows/run-all.mjs"`), `scripts/e2e/app.mjs:234` (E2E-06)

**Interfaces:** `start(opts?: { withChapter?: boolean }): Promise<H>` với `H = { dir, cfg, lib, cli(...args), app, page, db(fn), stubOpen(paths|null), stubSave(path|null), chap(n), close() }`; `run(name, body)`; `nav(page, tên)`; `ok(cond, msg)`.

- [ ] **Step 1: Harness** (`scripts/e2e/lib/harness.mjs`). Dựng theo nháp: `mkdtempSync(n2a-d-)`; `env = { ...process.env, N2A_CONFIG_DIR: cfg, N2A_PROVIDER: "fake" }`, xoá `N2A_LIBRARY`; `cli()` chạy `process.execPath [cliFile, ...a, "--json"]` (import `outRoot`, `cliFile` từ `../../paths.mjs`); `library init`, `story add --name "Truyện thử"` (slug `truyen-thu`), thêm chương 1 nếu `withChapter`; `electron.launch({ args: [...(linux ? ["--no-sandbox"] : []), "--user-data-dir=<dir>/ud", resolve(outRoot,"app/main/index.js")], env })`; `db(fn)` mở `DatabaseSync` với `PRAGMA busy_timeout = 5000` rồi đóng; `stubOpen`/`stubSave` ghi đè `dialog.showOpenDialog/showSaveDialog` bằng `app.evaluate(({ dialog }, p) => {...}, arg)` (null = huỷ); `close()` đóng app và `rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })`; `run` in `"<tên> OK (<ms> ms)"` hoặc `FAIL` và đặt `process.exitCode = 1`.
- [ ] **Step 2: `flows/cache.mjs` (từ d1).** Vào Thư viện → mở truyện; chờ đủ 1 chương `.state.co-video`; chờ chữ `/Có âm thanh · còn ~48 giờ/`; khẳng định `.work/<id>` tồn tại. Cài đặt: ô "Giữ file tạm (giờ)" nhận `abc`, rỗng, `999`, `-1`, `1.5` đều ra toast lỗi (chờ toast biến mất giữa các lần), `24` → "Đã lưu thời gian giữ file tạm." và DB `work_keep_hours = 24`. Thời gian trôi: `UPDATE chapters SET work_used_at = work_used_at - 3*86400000`, rồi "Đổi thư viện" (stubOpen về chính thư viện) → "Đã đổi thư viện." → vòng chờ ≤5 s cho đến khi `.work/<id>` biến mất (sweep nền, F8). Thêm chương 2, chờ 2 video, "Dọn cache" → hộp "Xác nhận" có `(1 chương)` → "Đã dọn 1 chương"; `.work/<id+1>` mất; nút "Dọn cache" bị tắt; DB vẫn 2 chương có `video_file` (không đụng `out/`). **Thêm ca mới cho F:** sửa `config.json` đổi `maxChunkChars` của một provider custom đang dùng cho truyện rồi tải lại chương → badge không còn "Có âm thanh" (chỉ khi dựng được provider custom trong harness; nếu quá nặng, bỏ ca này, đã có unit F3).
- [ ] **Step 3: `flows/import-export.mjs` (từ d2).** `config.json` có provider `c-bbbbbb` kèm `apiKey: "SECRET-KEY-123"`. Xuất: huỷ hộp thoại → không toast; lưu → "Đã xuất 1 provider ra … không kèm key", file không chứa `SECRET-KEY-123`, có `hadKey: true`. Nhập: file không phải JSON → toast lỗi, không hộp, `config.json` y nguyên; file hợp lệ (đổi `baseUrl` của Hai, thêm Ba) → hộp "Nhập cài đặt" có `Key sẽ bị xóa vì địa chỉ đổi`; Esc đóng và không ghi gì; mở lại, bỏ tick Ba, bấm "Nhập" **hai lần liên tiếp** → hộp "Đã nhập cài đặt" xuất hiện, Ba không vào, Hai có `baseUrl` mới và `apiKey === ""`, báo "Cần nhập key: Hai", khoá `library` còn, không toast lỗi.
- [ ] **Step 4: `flows/story-dialog.mjs` (từ d3).** Mở "Sửa truyện": thấy `img[alt="Thumbnail"]` và `img[alt="Nền video"]`; ô "Dùng thumbnail làm nền video" đúng trạng thái DB `bg_from_thumbnail`; "Lưu" không đổi gì → hộp đóng, không chương nào lệch `nen` (đọc qua `cli("status","truyen-thu")`). `.txt` qua hộp thoại bị chặn "Chỉ nhận ảnh JPG, PNG hoặc GIF."; file văn bản đổi đuôi `.png` → tên hiện, preview Thumbnail trống (không rơi về ảnh đã lưu); kéo thả: tạo `<input type=file id=__f>` trong trang, `setInputFiles`, rồi `dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }))` lên `.field` có nhãn "Nền video": `.txt` bị chặn, `.png` thật (PNG 1x1 base64 trong script) hiện tên và preview; **và không thêm file làm chương mới** (số chương DB không đổi, SD-01, nếu Đợt khác chưa sửa SD-01 thì ghi chú ca này sẽ đỏ và để dưới cờ `N2A_E2E_KNOWN=SD01`). Tick ô nền rồi Lưu → (hộp xác nhận nếu hiện thì xác nhận) → DB `bg_from_thumbnail = 1` → mở lại vẫn tick.
- [ ] **Step 5: `flows/run-all.mjs`**: `spawnSync(process.execPath, [file])` lần lượt ba file (kế thừa `stdio`), dừng ở mã khác 0 đầu tiên nhưng vẫn chạy hết rồi trả mã tổng.
- [ ] **Step 6: E2E-06** trong `app.mjs`: thay `waitForTimeout(1500)` bằng tín hiệu dương: trước khi bấm "Nghe thử", `page.evaluate` bọc `AudioBufferSourceNode.prototype.start` để đặt `window.__sampleStarted = true`; sau khi bấm `await page.waitForFunction(() => window.__sampleStarted === true, null, { timeout: 10_000 })`, rồi mới kiểm toast lỗi. Nếu `sample.ts` không dùng `AudioBufferSourceNode`, bọc đúng API nó dùng (đọc `src/renderer/src/sample.ts`).
- [ ] **Step 7: Chạy** (cần `npm run build:cli && npm run build:app`): `xvfb-run -a npm run test:e2e:flows` → ba dòng `OK`. Chạy hai lần liên tiếp đều xanh. Ghi thời gian vào mô tả PR.
- [ ] **Step 8: Commit** `test(e2e): kịch bản cache, xuất/nhập cài đặt, popup sửa truyện`. Việc nối vào CI là G2-A (làm tay).

### Task H10: test hai tiến trình (5.3.4)

**Files:** Create: `src/core/library/multiprocess.test.ts`, `src/core/library/multiprocess-child.ts`

**Interfaces:** child nhận `argv: [mode, libraryPath]`, mode ∈ `"sweep" | "open"`; in một dòng JSON ra stdout (`{ removed, freedBytes }` hoặc `{ ok: true }`), mã thoát 0; lỗi in `{ error: message }` mã 1.

- [ ] **Step 1: Cơ chế chạy child.** Native Node không resolve được import không đuôi của `src/`, nên `beforeAll` dùng `esbuild.build({ entryPoints: [child], bundle: true, platform: "node", format: "esm", packages: "external", outfile: <tmp>/child.mjs })` rồi `execFile(process.execPath, [outfile, mode, lib])`. (Thay cho ý "node strip-types/tsx" trong spec 8.6.)
- [ ] **Step 2: Test sweep.** Thư viện với 6 cache quá hạn (ghi `work_used_at` cũ); chạy **hai** child `sweep` đồng thời (`Promise.all`); khẳng định tổng `removed === 6`, tổng `freedBytes` đúng, không child nào lỗi, `.work` không còn thư mục chương.
- [ ] **Step 3: Test migrate đồng thời.** Tạo thư viện ở `user_version = SCHEMA_VERSION - 1` (`dropWorkColumns` + `PRAGMA user_version`); chạy **hai** child `open` đồng thời, lặp 12 lần (thư viện mới mỗi lần). Hiện CB-04 làm lỗi ~7/12: viết khẳng định đúng (cả hai thành công mọi vòng) và đánh dấu `test.fails("hai tiến trình migrate cùng lúc (CB-04)", ...)`. Khi CB-04 được sửa, vitest báo test đỏ vì "không còn fail": đổi thành `test(...)`.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library/multiprocess.test.ts` → PASS (sweep xanh, migrate `fails` được ghi nhận). Đặt `testTimeout` 60 s cho file này.
- [ ] **Step 5: Commit** `test(library): hai tiến trình sweep và migrate`.

---

## Kiểm cuối đợt

- [ ] `N2A_OUT_DIR=$(mktemp -d) npm run check` xanh.
- [ ] `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows` xanh (Đợt 1 đã sửa `app.mjs`).
- [ ] `git status` không có file lạ ngoài danh sách "Cấu trúc file"; không còn `n2a-*` mới trong thư mục tạm.
- [ ] G2 đã được người làm tay và G1 xanh; nếu chưa, ghi rõ "G1/G2 chờ người" trong mô tả PR.

## Self-review (đã chạy)

- **Phủ spec:** F1-F10 ↔ FT-01..07, IE-01 (mục 6); G1-G3 ↔ CB-06/07 (mục 7); H1-H10 ↔ TU-02..07, E2E-04/05/06, nháp e2e, 5.3.3, 5.3.4 (mục 8). Tương thích dữ liệu (mục 9): F2 (Step 1-2), F3 (ca NULL), F5. Không có yêu cầu mồ côi.
- **Nhất quán tên:** `cacheIdentity`, `CHUNKER_VERSION`, `work_cache_key`, `pruneStaleHashDirs`, `ConvertResult.workDir`, `sweepWork({signal})`, `liveDelay`, `backgroundShown/storyPatch/previewArgs` dùng thống nhất.
- **Chỗ cần người quyết trước khi làm:** H8 Step 2-3 (trần ảnh), G2-B (có thêm `installer.yml` không), H10 Step 3 (`test.fails` cho CB-04); xem spec mục 12.
