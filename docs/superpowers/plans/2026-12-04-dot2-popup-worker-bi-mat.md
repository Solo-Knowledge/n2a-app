# Đợt 2: popup sửa truyện, độ bền worker, lộ bí mật - Kế hoạch triển khai

> **Cho agent thực thi:** BẮT BUỘC dùng superpowers:subagent-driven-development (khuyến nghị) hoặc superpowers:executing-plans để làm từng task. Các bước dùng checkbox (`- [ ]`).

**Mục tiêu:** Sửa các lỗi SD-01..09, UX-01/04/08/09, PA-04/05/07, IE-02/06 của review 2026-12-04 theo TDD.

**Kiến trúc:** Mọi luật mới nằm ở `core` (http, config, transfer, library) hoặc là hàm thuần trong `src/renderer/src/view.ts`; `Controller` (Electron-free) giữ bộ đếm lỗi worker; phần Electron (`main/index.ts`) và JSX chỉ nối dây, kiểm bằng bước tay/e2e.

**Công nghệ:** TypeScript, vitest (môi trường `node`, không jsdom), `node:sqlite`, Electron 45, React. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-04-dot2-popup-worker-bi-mat-design.md` (đọc trước; mục 2 là kết quả xác minh từng phát hiện).

## Ràng buộc chung

- Chuỗi hiển thị bằng tiếng Việt; không emoji trong `*.tsx`; không URL ngoài (`src/renderer/src/style-guard.test.ts`).
- `core` không import `electron`/`cli`/`main`; `core/providers` không import `core/library` (`src/boundaries/repo.test.ts`).
- Không đổi schema SQLite, không tăng `SCHEMA_VERSION`, không thêm dependency.
- Test đặt cạnh nguồn, `*.test.ts`. Test không được ghi vào config thật: luôn truyền `N2A_CONFIG_DIR` tạm hoặc `env` tường minh.
- Hằng số: `WORKER_FAIL_LIMIT = 3`, `MAX_PREVIEW_BYTES = 30 * 1024 * 1024`, hạn thoát `SHUTDOWN_TIMEOUT_MS = 10_000`, lý do tạm dừng `"loi-worker"`.
- Lệnh kiểm từng task: `npx vitest run <file>`; cuối mỗi nhóm: `npm run typecheck && npx vitest run`. Cuối đợt: `N2A_OUT_DIR=$(mktemp -d) npm run check`.
- Commit nhỏ sau mỗi task, thông điệp tiếng Việt kiểu repo (`fix: ...`).

## Rà soát trọng tâm

Các tình huống spec ngầm đòi nhưng dễ bị bỏ sót; mỗi dòng có test ở task ghi trong ngoặc.

1. Truyện có video, đã tick, đổi TÊN (thumbnail tự tạo vẽ lại): preview, xác nhận và kết quả phải cùng nói "lệch" (Task 3).
2. Thả `.txt` vào chỗ trống của popup (không phải ô ảnh): không thêm chương (Task 4, bước tay + e2e).
3. Worker lỗi 1 lần rồi chạy được: bộ đếm về 0, không tạm dừng nhầm (Task 8).
4. `baseUrl` cũ đã lưu có `user:pass@` vẫn dùng được và không còn lộ ra lỗi (Task 11, 12).
5. File xuất của provider có `extra: { nested: { api_key: "..." } }` và `baseUrl` có `?key=`: không còn bí mật, không làm đổi các khoá `extra` vô hại (Task 13).

## Cấu trúc file

| File | Việc |
|---|---|
| `src/core/library/library.ts` | `setStory` nhận `false`; `pauseQueue(reason)` |
| `src/core/providers/config.ts` | `maxChunkChars` hợp lệ, `assertPlainBaseUrl` |
| `src/core/text/chunker.ts` | chặn `maxChars` sai |
| `src/core/providers/http.ts` | `redactSecrets` và dùng trong `send` |
| `src/core/providers/transfer.ts` | `redactExport`, từ chối userinfo khi nhập |
| `src/core/library/settings-transfer.ts` | IE-02 |
| `src/main/api.ts` | `setStory` truyền `false`, `imageData` giới hạn, `exportSettings` trả `redacted` |
| `src/main/controller.ts`, `src/shared/ipc.ts` | lỗi worker, `changed` khi lỗi |
| `src/main/worker-process.ts`, `src/main/index.ts` | nối `onFail`, thoát mã 1, UX-08/09 |
| `src/main/timeout.ts` (mới) + `timeout.test.ts` | `withTimeout` |
| `src/renderer/src/view.ts` (+ `view.test.ts`) | `bgFromThumbSend`, `thumbWillChange`, `queueView`, `bgHint` |
| `src/renderer/src/StoryDialog.tsx`, `ui.tsx`, `StoryScreen.tsx`, `App.tsx`, `SettingsScreen.tsx` | nối UI |

---

## Nhóm C: popup sửa truyện

### Task 1: `setStory` hiểu `backgroundFromThumbnail: false` (SD-02)

**Files:**
- Modify: `src/core/library/library.ts:598` (kiểu tham số), `:653-668` (nhánh `follow`)
- Modify: `src/main/api.ts:241`
- Test: `src/core/library/library.test.ts` (thêm vào `describe("story, chapters, auto job, run")`, sau test dòng 123)
- Test: `src/main/controller.test.ts` (một test gần các test `setStory`)

**Interfaces:**
- Produces: `setStory(slug, { backgroundFromThumbnail?: boolean })`; `false` = đặt `bg_from_thumbnail = 0`, không đổi file nền, không tính lệch. Task 3 dựa vào nó.

- [ ] **Bước 1: Viết test đỏ** trong `library.test.ts`:
  - `test("backgroundFromThumbnail:false stops following: a new thumbnail leaves the background alone (no video)")`: tạo truyện (mặc định bám), ghi lại `readFile(background)`, `setStory(slug, { thumbnail: png, backgroundFromThumbnail: false })`; assert `readFile(background)` không đổi, `storyView(slug).backgroundFromThumbnail === false`.
  - `test("backgroundFromThumbnail:false on a story with video marks nothing out of date, and a later thumbnail no longer moves the background")`: thêm 1 chương, chạy `run`, `setStory(slug, { backgroundFromThumbnail: false })` -> `affectedChapters === 0`; sau đó `setStory(slug, { thumbnail: png })` -> `affectedChapters === 0`.
  - `test("backgroundFromThumbnail:false together with background is accepted; true together with background is refused")` (`rejects.toBeInstanceOf(InputError)` cho `true`).
- [ ] **Bước 2: Chạy** `npx vitest run src/core/library/library.test.ts -t backgroundFromThumbnail`. Mong đợi: FAIL (kiểu `false` bị coi như `undefined`, nền bị đè).
- [ ] **Bước 3: Sửa `setStory`** (`library.ts`): `const follow = p.backgroundFromThumbnail === true || (p.backgroundFromThumbnail === undefined && thumbChanged && s.bg_from_thumbnail && !hasVideo && p.background === undefined)`; thêm nhánh: `p.backgroundFromThumbnail === false && p.background === undefined` -> `set.bg_from_thumbnail = 0`. Dòng 608 đổi thành `p.background !== undefined && p.backgroundFromThumbnail === true`.
- [ ] **Bước 4: Sửa `api.ts:241`**: `backgroundFromThumbnail: typeof p?.backgroundFromThumbnail === "boolean" ? p.backgroundFromThumbnail : undefined`.
- [ ] **Bước 5: Test `controller.test.ts`**: `test("setStory passes backgroundFromThumbnail:false through")` gọi `call("setStory", slug, { backgroundFromThumbnail: false })` rồi `call("story", slug)` có `backgroundFromThumbnail: false`. Đây cũng diệt đột biến "bỏ `backgroundFromThumbnail` khỏi `api.setStory`" (E2E-04).
- [ ] **Bước 6: Chạy** `npx vitest run src/core/library/library.test.ts src/main/controller.test.ts`. Mong đợi: PASS toàn bộ.
- [ ] **Bước 7: Commit** `fix: setStory hiểu bỏ tick nền theo thumbnail (SD-02)`.

### Task 2: Hàm thuần của view: `bgFromThumbSend` 3 trạng thái, `thumbWillChange`, `bgHint`

**Files:**
- Modify: `src/renderer/src/view.ts:247` (và thêm hàm mới ngay sau)
- Test: `src/renderer/src/view.test.ts:217` (sửa test cũ) và test mới

**Interfaces:**
- Produces:
  - `bgFromThumbSend(o: { saved: boolean; checked: boolean; thumbChanged: boolean }): boolean | undefined`
  - `thumbWillChange(o: { picked: boolean; generated: boolean; oldName: string; newName: string }): boolean`
  - `bgHint(o: { checked: boolean; thumbChanged: boolean; videos: number }): string | null`

- [ ] **Bước 1: Test đỏ** (`view.test.ts`), giá trị chính xác:
  - `bgFromThumbSend({saved:true,checked:false,thumbChanged:false})` -> `false`; `{saved:true,checked:false,thumbChanged:true}` -> `false`; `{saved:false,checked:false,thumbChanged:true}` -> `undefined`; các ca cũ (`true/true/false` -> `undefined`, `true/true/true` -> `true`, `false/true/false` -> `true`) giữ nguyên.
  - `thumbWillChange({picked:false,generated:true,oldName:"Đấu Phá",newName:"  Đấu Phá  "})` -> `false`; đổi tên thật -> `true`; `generated:false` + đổi tên -> `false`; `picked:true` -> `true`; so sánh sau NFC (`"é"` vs `"é"` -> `false`).
  - `bgHint({checked:true,thumbChanged:true,videos:3})` chứa "3 chương"; `videos:0` -> `null`; `checked:false` -> `null`; `thumbChanged:false` -> `null`.
- [ ] **Bước 2: Chạy** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: FAIL.
- [ ] **Bước 3: Cài đặt** ba hàm đúng chữ ký trên. `bgHint` trả: `Nền đang theo thumbnail nên đổi thumbnail cũng đổi nền và đánh dấu ${videos} chương lệch. Bỏ tick để giữ nền hiện tại.`
- [ ] **Bước 4: Chạy lại**; mong đợi PASS. **Bước 5: Commit** `feat: hàm thuần cho ô nền theo thumbnail (SD-02/03/04)`.

### Task 3: Nối `StoryDialog` với ô nền, thumbnail đổi theo tên, gợi ý, xác nhận rõ (SD-03, SD-04)

**Files:**
- Modify: `src/renderer/src/StoryDialog.tsx:22-34` (kiểu `StoryForEdit`: thêm `videoCount: number`), `:232-239`, `:287-291`
- Modify: `src/renderer/src/StoryScreen.tsx:206` (truyền `videoCount: s.chapterList.filter((c) => c.videoFile).length`)

**Interfaces:**
- Consumes: Task 1 (`false`), Task 2 (ba hàm).

- [ ] **Bước 1:** Trong `submit`, tính `const thumbChanged = thumbWillChange({ picked: thumb !== undefined, generated: story.thumbnailGenerated, oldName: story.name, newName: name })` và truyền vào `bgFromThumbSend`. Gửi `backgroundFromThumbnail` (có thể `false`).
- [ ] **Bước 2:** `previewStory(... , background: !!bg || patch.backgroundFromThumbnail === true)` giữ như cũ (đã đúng với `false`).
- [ ] **Bước 3:** Thay câu xác nhận: `${affectedChapters} chương đã có video sẽ bị đánh dấu cũ (lệch)` + nguyên nhân nối vào: giọng/tốc độ đổi -> " vì đổi giọng hoặc tốc độ", nền -> " vì nền đổi". Hàm dựng câu là thuần: thêm `lagReasons(o: { voice: boolean; background: boolean }): string` vào `view.ts` với test (`{voice:true,background:true}` -> "vì đổi giọng hoặc tốc độ và đổi nền"; một trong hai; cả hai false -> "").
- [ ] **Bước 4:** Dưới ô tick hiện `bgHint({ checked: bgFromThumb, thumbChanged: <cùng giá trị>, videos: story.videoCount })` bằng `<p className="muted">`.
- [ ] **Bước 5: Kiểm tay** (`npm run build:app && N2A_PROVIDER=fake npx electron .`, thư viện thử có truyện có video): (a) bỏ tick, chọn thumbnail, Lưu: nền không đổi; (b) tick, chọn thumbnail: hiện gợi ý "N chương lệch" và hộp xác nhận nêu "vì đổi nền"; (c) tick, chỉ đổi tên truyện có thumbnail tự tạo: hiện gợi ý và nền đổi theo. Ghi kết quả vào mô tả commit.
- [ ] **Bước 6:** `npm run typecheck && npx vitest run src/renderer/src/view.test.ts`. **Bước 7: Commit** `fix: ô nền theo thumbnail đúng khi bỏ tick, đổi tên, kèm gợi ý (SD-02/03/04)`.

### Task 4: Kéo thả không nổi bọt lên StoryScreen (SD-01 / UX-03)

**Files:**
- Modify: `src/renderer/src/ui.tsx:112` (thẻ `.backdrop`)
- Modify: `src/renderer/src/StoryScreen.tsx:106-117` (hai handler)

- [ ] **Bước 1: Tái hiện trước khi sửa** (đây là test đỏ; renderer không có jsdom nên dùng e2e): thêm bước vào `scripts/e2e/app.mjs` sau bước mở popup sửa truyện: tạo `DragEvent("drop")` với `DataTransfer` chứa một `File` tên `x.txt` (đường dẫn thật, cơ chế đã được review xác nhận ở mục 5.2) gửi lên `.backdrop .modal`; assert số chương của truyện không đổi (`api.story(slug).chapterList.length`) và không có toast "Đã thêm". Chạy `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app`; mong đợi bước mới FAIL. Lưu ý: e2e đang đỏ ở hai bước khác (E2E-01, thuộc đợt 1); nếu đợt 1 chưa vào, chỉ xét kết quả của bước mới và ghi rõ.
- [ ] **Bước 2: Sửa** `ui.tsx`: trên `.backdrop` thêm `onDragEnter`, `onDragOver`, `onDrop` cùng một hàm `(e) => (e.preventDefault(), e.stopPropagation())`. Handler của `ImagePick` (con) vẫn chạy trước.
- [ ] **Bước 3: Sửa** `StoryScreen.tsx`: ở đầu `onDragOver` và `onDrop` thêm `if (editStory) return;`.
- [ ] **Bước 4: Chạy lại e2e** như bước 1: bước mới PASS; thêm assert thứ hai: thả ảnh `.png` vào ô ảnh không sinh toast "Chỉ thêm được file .txt.".
- [ ] **Bước 5: Commit** `fix: thả file vào popup sửa truyện không thêm chương (SD-01)`.

### Task 5: `imageData` giới hạn kích thước và kiểm chữ ký (SD-05, SD-08)

**Files:**
- Modify: `src/main/api.ts:39` (thêm `sniffImage`), `:207-216`
- Test: `src/main/controller.test.ts` (gần test `imageData` nếu có, nếu không thì cuối nhóm test story)

**Interfaces:**
- Produces: `export const MAX_PREVIEW_BYTES = 30 * 1024 * 1024`; `export function sniffImage(head: Uint8Array): "image/png" | "image/jpeg" | "image/gif" | null` (PNG `89 50 4E 47`, JPEG `FF D8 FF`, GIF `47 49 46 38`).

- [ ] **Bước 1: Test đỏ** (`controller.test.ts`): (a) `sniffImage` trả đúng cho 3 chữ ký và `null` cho `RIFF....WEBP` và cho chuỗi văn bản; (b) `call("imageData", path)` với WebP đổi tên `.jpg` -> `{ok:false}` thông báo chứa "không phải ảnh JPG, PNG hoặc GIF"; (c) file `.png` thật 1 KB -> `ok`; (d) file `.png` có kích thước lớn hơn `MAX_PREVIEW_BYTES` (tạo bằng `truncate`/`writeFile` sparse: `fh.truncate(MAX_PREVIEW_BYTES + 1)`) -> lỗi chứa "quá lớn" và KHÔNG đọc file (kiểm bằng thời gian < 500 ms hoặc spy `readFile`).
- [ ] **Bước 2: Chạy** `npx vitest run src/main/controller.test.ts -t imageData`; mong đợi FAIL.
- [ ] **Bước 3: Cài đặt:** trong `imageData`: `stat` -> `size > MAX_PREVIEW_BYTES` ném `InputError("Ảnh quá lớn (tối đa 30 MB).")`; mở file đọc 12 byte đầu, `sniffImage` null -> `InputError("File không phải ảnh JPG, PNG hoặc GIF.")`; rồi `dataUrlOf`. Lỗi `stat/open` vẫn thành "Không đọc được ảnh.".
- [ ] **Bước 4: Chạy lại**, PASS. **Bước 5: Commit** `fix: xem trước ảnh có trần 30 MB và kiểm chữ ký (SD-05, SD-08)`.

### Task 6: Lỗi nhỏ của form: khoá khi bận, key preview, bỏ ảnh (SD-06, SD-07, SD-09)

**Files:**
- Modify: `src/renderer/src/StoryDialog.tsx:43-75` (`ImagePick`), `:131-135` (`close`), `:282,285` (key), `:321`

- [ ] **Bước 1:** `close` thoát sớm `if (busy) return`; nút Huỷ `disabled={busy}`; `Modal onClose={() => close()}` giữ nguyên (đã đi qua `close`).
- [ ] **Bước 2:** Thay `key={`t:${thumbShown}`}` bằng `key={`t${thumbRev}`}` với `thumbRev` là `useRef` đếm tăng mỗi khi `thumb` hoặc `savedThumb` đổi; tương tự `b` cho nền. Mục đích: `<Preview>` đặt lại `bad` khi đổi ảnh mà không dùng data URL làm key.
- [ ] **Bước 3:** `ImagePick` nhận `onClear?: () => void`; khi `value` có, hiện `<button type="button" className="sm">Bỏ ảnh đã chọn</button>`. Thumbnail: `onClear={() => pickThumb(undefined)}` (đã gọi `dropAiThumb` khi path khác `aiThumb`); nền: `() => setBg(undefined)`.
- [ ] **Bước 4: Kiểm tay:** (a) bấm Lưu rồi Esc ngay: popup không đóng đến khi xong; (b) chọn ảnh A rồi ảnh B cùng cỡ: preview đổi, không nhấp nháy; chọn `.png` giả (văn bản) rồi ảnh thật: preview thật hiện lại; (c) chọn ảnh rồi "Bỏ ảnh đã chọn": preview trở về ảnh đã lưu và Lưu không gửi `thumbnail`.
- [ ] **Bước 5:** `npm run typecheck`, `npx vitest run src/renderer/src/style-guard.test.ts`. **Bước 6: Commit** `fix: form sửa truyện khoá khi đang lưu, key preview ổn định, có nút bỏ ảnh (SD-06/07/09)`.

---

## Nhóm D: độ bền worker

### Task 7: `maxChunkChars` sai không treo chunker (PA-07)

**Files:**
- Modify: `src/core/text/chunker.ts:71` (đầu `chunkParagraphs`)
- Modify: `src/core/providers/config.ts:70-73`
- Test: `src/core/text/chunker.test.ts`, `src/core/providers/config.test.ts` (cạnh test dòng 68)

**Interfaces:**
- Produces: `chunkParagraphs(p, maxChars)` ném `InputError` khi `!Number.isInteger(maxChars) || maxChars < 1`. `parseCustomEntry` trả `null` cho `maxChunkChars` không phải số nguyên trong `[1, MAX_CHUNK_CHARS]`.

- [ ] **Bước 1: Test đỏ.** `chunker.test.ts`: `test("a bad maxChars is refused, never loops")` cho `0`, `-5`, `1.5`, `NaN`, `Infinity` đều `expect(() => chunkParagraphs([...], v)).toThrow(InputError)`; đặt `{ timeout: 2000 }` để lỗi vô hạn hiện thành timeout chứ không treo. `config.test.ts`: `parseCustomEntry("c-aaaaaa", { kind:"tts", label:"a", baseUrl:"http://h", maxChunkChars: v })` là `null` cho `0, -1, 1.5, 10001`; giá trị `100` (nhỏ hơn `MIN_CHUNK_CHARS`, sửa tay cũ) và `4000` vẫn được; thiếu trường -> `4000`.
- [ ] **Bước 2: Chạy** `npx vitest run src/core/text/chunker.test.ts src/core/providers/config.test.ts`; mong đợi FAIL (treo/timeout ở ca `0`).
- [ ] **Bước 3: Cài đặt** hai kiểm tra trên (dùng `InputError` từ `./loader`; `MAX_CHUNK_CHARS` đã có trong `config.ts`).
- [ ] **Bước 4: Chạy lại**, PASS; chạy cả `npx vitest run src/core/text` để chắc golden không vỡ. **Bước 5: Commit** `fix: maxChunkChars không hợp lệ không còn treo chunker (PA-07)`.

### Task 8: Lỗi worker lên UI và tự tạm dừng (UX-01)

**Files:**
- Modify: `src/core/library/library.ts:1412` (`pauseQueue(reason = "tay")`)
- Modify: `src/shared/ipc.ts:7-10` (thêm biến thể `AppEvent`)
- Modify: `src/main/controller.ts:38-42,180-194,226-237`
- Modify: `src/main/worker-process.ts`, `src/main/index.ts:77-89`
- Modify: `src/renderer/src/view.ts:146` (+ `view.test.ts`), `src/renderer/src/App.tsx:25-31`
- Test: `src/main/controller.test.ts` (cạnh `manualWorker`, dòng 737), `src/core/library/jobs.test.ts` hoặc `library.test.ts` (một test `pauseQueue`)

**Interfaces:**
- Produces:
  - `AppEvent` thêm `| { type: "worker-error"; message: string; failures: number; paused: boolean }`
  - `ControllerDeps.launchWorker: (libraryPath: string, onEvent: (e: QueueEvent) => void, onFail: (message: string) => void) => WorkerHandle`
  - `export const WORKER_FAIL_LIMIT = 3` trong `controller.ts`
  - `Library.pauseQueue(reason?: string): { paused: true; reason: string }`

- [ ] **Bước 1: Test đỏ** (`controller.test.ts`). Dùng một `failingWorker(message)`: `launchWorker = (_p, _e, onFail) => { launches++; onFail(message); return { stop(){}, exited: Promise.resolve() } }`. Tạo thư viện có một job chờ.
  - `test("a failing worker is reported on every failure and the queue pauses after 3")`: gọi `ctl.tick()` bốn lần (đợi `exited` sau mỗi lần: `await vi.waitFor(() => expect(ctl.workerRunning).toBe(false))`); assert `events` có đúng 3 `worker-error` với `failures` = 1,2,3 và `paused` = false,false,true; `lib.queueInfo()` là `{ paused: true, pauseReason: "loi-worker" }`; lần tick thứ tư KHÔNG gọi `launchWorker` (`launches === 3`).
  - `test("a worker that ends cleanly resets the failure count")`: lỗi 2 lần, rồi một worker chạy sạch, rồi lỗi 2 lần nữa -> không tạm dừng.
  - `test("resume clears the failure count")`: sau khi tự dừng, `await call("resumeQueue")`, một lỗi nữa -> `failures === 1`, không dừng.
  - `test("opening another library resets the count")`.
- [ ] **Bước 2: Test đỏ cho core:** `pauseQueue("loi-worker")` đặt `queue_paused=1` và `pause_reason="loi-worker"`; `pauseQueue()` vẫn `"tay"`.
- [ ] **Bước 3: Test đỏ cho view:** `queueView({paused:true,pauseReason:"loi-worker",...})` có `tone:"warn"`, `title:"Hàng chờ đã dừng"` và `detail` chứa "bị lỗi nhiều lần", KHÔNG chứa "Không gửi được tới".
- [ ] **Bước 4: Chạy** các file trên; mong đợi FAIL.
- [ ] **Bước 5: Cài đặt `library.ts`:** `pauseQueue(reason = "tay")` dùng tham số truy vấn (`UPDATE settings SET queue_paused = 1, pause_reason = ? WHERE id = 1`), trả `{ paused: true, reason }`.
- [ ] **Bước 6: Cài đặt `Controller`:** trường `private workerFailures = 0`. Trong `startWorker`: truyền `onFail` ghi `failed = true` và gọi `this.onWorkerFail(message)`; trong `handle.exited.finally` nếu `!failed` thì `workerFailures = 0`. `onWorkerFail`: tăng đếm; `paused = failures >= WORKER_FAIL_LIMIT`; nếu `paused` gọi `this.library?.pauseQueue("loi-worker")`; phát `{type:"worker-error", message, failures, paused}` rồi `{type:"changed"}`. Đặt `workerFailures = 0` trong `resume()`, `tryOpen`, `chooseLibrary`. `message` cắt tối đa 300 ký tự.
- [ ] **Bước 7: Nối Electron:** `worker-process.ts`: sau `catch` gửi `error` rồi `process.exit(1)`; thêm `process.on("uncaughtException"|"unhandledRejection", (e) => (port.postMessage({type:"error", message: String((e as Error)?.message ?? e)}), process.exit(1)))`. `index.ts launchWorker`: nhận `onFail`; `child.on("message")` thêm `m?.type === "error"` -> `onFail(String(m.message))`; `child.once("exit", (code) => { if (code !== 0 && !reported) onFail(`Tiến trình nền thoát bất thường (mã ${code}).`) })` với cờ `reported` để một sự cố không đếm hai lần.
- [ ] **Bước 8: Nối UI:** `view.ts queueView`: nhánh `loi-worker` đặt TRƯỚC nhánh `pauseReason !== "tay"`. `App.tsx` (trong `Shell`, `useEffect` mới): `window.n2a.onEvent((e) => e.type === "worker-error" && notify(e.paused ? `Hàng chờ đã tự dừng sau ${e.failures} lần lỗi: ${e.message}` : `Tiến trình nền gặp lỗi (lần ${e.failures}): ${e.message}`, "error"))`.
- [ ] **Bước 9: Chạy** `npm run typecheck && npx vitest run src/main src/core/library src/renderer`; PASS.
- [ ] **Bước 10: Kiểm tay:** tạm đặt `N2A_FFMPEG=/khong/co` (hoặc xoá cấu hình provider của truyện), bấm Convert: thấy toast lỗi tối đa 3 lần rồi thanh bên "Hàng chờ đã dừng"; bấm Tiếp tục hoạt động lại. **Bước 11:** thêm một dòng vào `docs/cli-json.md` ở mục `queue`: `pauseReason` có thể là `"loi-worker"`. **Bước 12: Commit** `fix: lỗi worker báo lên UI và hàng chờ tự dừng sau 3 lần (UX-01)`.

### Task 9: Lỗi lệnh ghi dở vẫn làm UI nạp lại (UX-04)

**Files:**
- Modify: `src/main/controller.ts:250-253` (nhánh `catch` của `invoke`)
- Test: `src/main/controller.test.ts` (cạnh test `removeProvider`)

- [ ] **Bước 1: Test đỏ:** `test("a write that fails still tells the renderer to reload")`: ép `removeCustomProvider` lỗi sau khi `moveStoriesToDefault` đã chạy (cấu hình thư mục config chỉ-đọc hoặc `vi.spyOn` lên `removeCustomProvider`), `events = []`, `await call("removeProvider", id)` -> `{ok:false}` VÀ `events` có `{type:"changed"}`. Cặp test: một lệnh trong `READS` (`overview`) lỗi thì KHÔNG phát `changed`.
- [ ] **Bước 2: Chạy** `npx vitest run src/main/controller.test.ts -t "still tells"`; FAIL.
- [ ] **Bước 3: Cài đặt:** trong `catch`, `if (!READS.has(name)) this.deps.emit({ type: "changed" });` trước `return`.
- [ ] **Bước 4: Chạy lại** cả file; PASS. **Bước 5: Commit** `fix: lệnh ghi dở vẫn phát changed (UX-04)`.

### Task 10: Thoát có hạn và một cửa sổ khi mở lần hai (UX-08, UX-09)

**Files:**
- Create: `src/main/timeout.ts`, `src/main/timeout.test.ts`
- Modify: `src/main/index.ts:28-33,131-133,171-187`

**Interfaces:**
- Produces: `export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout">` (không huỷ `p`; xoá timer khi `p` xong để không giữ tiến trình).

- [ ] **Bước 1: Test đỏ** (`timeout.test.ts`, `vi.useFakeTimers`): `p` xong trước hạn -> trả giá trị; `p` không bao giờ xong, `advanceTimersByTime(ms)` -> `"timeout"`; `p` từ chối trước hạn -> từ chối cùng lỗi; sau khi `p` xong không còn timer (`vi.getTimerCount() === 0`).
- [ ] **Bước 2: Chạy**; FAIL (module chưa có). **Bước 3: Cài đặt** `withTimeout`.
- [ ] **Bước 4: Nối `index.ts`:** `before-quit`: `void withTimeout(controller.shutdown(), SHUTDOWN_TIMEOUT_MS).finally(() => app.quit())`. `createWindow`: dòng đầu `if (win) { return; }`. Thêm `let started = false;` đặt `true` sau `await controller.start()` và `createWindow()`; `showWindow`: `if (!started) return;` ở đầu (lần mở thứ hai trong lúc khởi động chỉ bị bỏ qua, cửa sổ đầu sẽ hiện ngay sau).
- [ ] **Bước 5: Kiểm tay UX-09:** `npx electron .` rồi chạy lệnh thứ hai ngay (`for i in 1 2 3; do npx electron . & done`): chỉ một cửa sổ. UX-08: giữ worker (một job dài) rồi Thoát từ tray, mô phỏng treo bằng `kill -STOP` tiến trình worker: app thoát sau khoảng 10 giây.
- [ ] **Bước 6:** `npm run typecheck && npx vitest run src/main`. **Bước 7: Commit** `fix: thoát app có hạn chờ, mở lần hai không sinh cửa sổ thứ hai (UX-08/09)`.

---

## Nhóm E: lộ bí mật

### Task 11: Che bí mật trong lỗi HTTP (PA-05, hậu quả PA-04)

**Files:**
- Modify: `src/core/providers/http.ts:30-60`
- Test: `src/core/providers/http.test.ts`

**Interfaces:**
- Produces: `export function redactSecrets(text: string, secrets: readonly string[]): string`. Thay mọi `secret` có độ dài >= 4 bằng `***`; thay `://[^/\s@]+@` bằng `://***@`; thay `/Bearer\s+\S+/gi` bằng `Bearer ***`.

- [ ] **Bước 1: Test đỏ** (`http.test.ts`; `fetch` giả là hàm trả `Response`/ném lỗi):
  - `redactSecrets("a sk-abc123 b", ["sk-abc123"])` -> `"a *** b"`; secret `"ab"` không bị thay; `"http://u:p@h/v1"` -> `"http://***@h/v1"`; `"Bearer sk-x1"` -> `"Bearer ***"`.
  - `test("an error body that echoes the key does not leak it")`: `fetch` trả 400 với thân `"bad header Authorization: Bearer sk-SECRET123"`, `init.headers = { Authorization: "Bearer sk-SECRET123" }`; `await expect(requestBytes(...)).rejects.toThrow()` và `message` không chứa `sk-SECRET123`.
  - `test("a connection error that names the URL does not leak its password")`: `fetch` ném `new TypeError("Request cannot be constructed from a URL that includes credentials: http://user:SECRETPASS@h/v1/audio/speech")`; message lỗi không chứa `SECRETPASS`.
  - `test("x-api-key header value is redacted too")`.
- [ ] **Bước 2: Chạy** `npx vitest run src/core/providers/http.test.ts`; FAIL. **Bước 3: Cài đặt:** trong `send` dựng `secrets` từ `new Headers(init.headers)` (`authorization` bỏ tiền tố `Bearer `, `x-api-key`) và từ `new URL(url)` (`password`, `username` nếu có, bọc `try`); áp `redactSecrets` cho kết quả `detail()` (truyền `secrets` vào) và cho `e.message` ở nhánh lỗi kết nối.
- [ ] **Bước 4: Chạy lại** cả `npx vitest run src/core/providers`; PASS. **Bước 5: Commit** `fix: che key và mật khẩu URL trong lỗi HTTP (PA-05)`.

### Task 12: Từ chối `baseUrl` có tên đăng nhập hoặc mật khẩu (PA-04)

**Files:**
- Modify: `src/core/providers/config.ts:116` (+ hàm mới export)
- Modify: `src/core/providers/transfer.ts` (đoạn `parseSettingsFile` quanh `:124`)
- Test: `src/core/providers/config.test.ts`, `src/core/providers/transfer.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `export function assertPlainBaseUrl(baseUrl: string): void` ném `InputError("Base URL không được chứa tên đăng nhập hay mật khẩu. Nhập key vào ô Key.")` khi `new URL(baseUrl)` có `username` hoặc `password` khác rỗng; URL không parse được thì bỏ qua (regex cũ đã chặn).

- [ ] **Bước 1: Test đỏ.** `config.test.ts`: `validateCustomProvider` với `http://user:pw@host/v1` và `http://user@host/v1` ném `InputError` (thông báo chứa "Ô Key" -> khớp `/ô Key/`), `http://host:8080/v1?x=1` không ném. `transfer.test.ts`: `parseSettingsFile` của file có provider với `baseUrl: "http://u:SECRETPASS@h/v1"` ném `InputError` và thông báo KHÔNG chứa `SECRETPASS`. `controller.test.ts`: `call("saveProvider"...)`/`createProvider` với URL đó -> `{ok:false}`; entry cũ viết tay vào config có userinfo vẫn nằm trong `providers()` (không bị xoá).
- [ ] **Bước 2: Chạy**; FAIL. **Bước 3: Cài đặt:** gọi `assertPlainBaseUrl(baseUrl)` trong `validateCustomProvider` sau kiểm regex; trong `parseSettingsFile` gọi nó cho mỗi provider nhận vào và gom thành `errors` như các lỗi sai khác (che mật khẩu trong thông báo: dùng `redactSecrets` của Task 11 hoặc không in URL).
- [ ] **Bước 4: Chạy** `npx vitest run src/core/providers src/main/controller.test.ts`; PASS. **Bước 5: Commit** `fix: không nhận Base URL có tên đăng nhập hay mật khẩu (PA-04)`.

### Task 13: Che bí mật trong file xuất và cảnh báo (IE-06)

**Files:**
- Modify: `src/core/providers/transfer.ts` (hàm mới sau `buildProviderExport`), re-export qua `src/core/library/index.ts` nếu `api.ts` import từ đó
- Modify: `src/main/api.ts:396-403`
- Modify: `src/renderer/src/SettingsScreen.tsx:72-76`
- Test: `src/core/providers/transfer.test.ts`, `src/main/controller.test.ts` (cạnh test `exportSettings`)

**Interfaces:**
- Produces: `export function redactExport(file: SettingsFile): { file: SettingsFile; notes: string[] }`. Không đổi tham số đầu vào (trả bản sao). Mẫu khoá nhạy cảm: `/key|token|secret|passw|auth|sig|credential/i`. `api.exportSettings` trả thêm `redacted: string[]` (= `notes`).

- [ ] **Bước 1: Test đỏ** (`transfer.test.ts`), với `SettingsFile` có hai provider:
  - `baseUrl: "http://user:pw@h/v1?key=K1&region=eu"` -> sau che `"http://h/v1?region=eu"`; `notes` có một dòng chứa tên provider và "mật khẩu" và một dòng chứa "key".
  - `extra: { api_key: "K2", temperature: 0.2, nested: { Authorization: "Bearer K3", n: 1 } }` -> `{ api_key: "", temperature: 0.2, nested: { Authorization: "", n: 1 } }`.
  - File không có gì nhạy cảm -> trả `notes: []` và `file` bằng nhau sâu với đầu vào.
  - Giá trị không phải chuỗi ở khoá nhạy cảm (`max_tokens: 100`, khớp `token`) KHÔNG bị xoá (chỉ che giá trị kiểu chuỗi); ghi lại là hành vi cố ý.
  - `controller.test.ts`: lưu provider có `baseUrl` userinfo bằng cách ghi thẳng `config.json` (đường cũ), `call("exportSettings")` với `settingsSave` -> file ghi ra không chứa mật khẩu, `value.redacted.length > 0`.
- [ ] **Bước 2: Chạy**; FAIL. **Bước 3: Cài đặt `redactExport`** và gọi trong `api.exportSettings` ngay sau `exportSettings(...)`, trước `writeSettingsFile`.
- [ ] **Bước 4: UI:** `SettingsScreen.tsx exportFile`: sau toast thường, nếu `r.redacted.length` thì `notify(`Đã che thông tin nhạy cảm trong file xuất: ${r.redacted.join("; ")}`, "warn")`. Cập nhật kiểu trả về trong `src/shared/ipc.ts` nếu có khai báo.
- [ ] **Bước 5: Chạy** `npm run typecheck && npx vitest run src/core/providers src/main`; PASS. **Bước 6: Commit** `feat: file xuất che bí mật trong baseUrl và extra, báo cho người dùng (IE-06)`.

### Task 14: Giọng mặc định không nhận provider ẩn (IE-02)

**Files:**
- Modify: `src/core/library/settings-transfer.ts:4,71`
- Modify (test): `src/core/library/settings-transfer.test.ts:125`

- [ ] **Bước 1: Sửa test cũ thành đỏ:** đổi `test("the built-in providers are valid defaults without being in the file")` sang `provider: "edge", voice: "vi-VN-HoaiMyNeural"` (kỳ vọng giữ: `changed: true`), và thêm `test("a hidden provider such as fake is not a valid default")`: `plan.defaults` là `null` và `plan.warnings.join("\n")` khớp `/fake/`.
- [ ] **Bước 2: Chạy** `npx vitest run src/core/library/settings-transfer.test.ts`; test thứ hai FAIL.
- [ ] **Bước 3: Cài đặt:** `const isBuiltin = (id: string) => builtinProviders().some((m) => m.name === id)` (import từ `../providers/base`); bỏ import `providerNames` nếu không còn dùng. Kiểm `grep -rn "fake" src/core/library/settings-transfer.test.ts` để các test khác dùng `N2A_PROVIDER` không bị ảnh hưởng.
- [ ] **Bước 4: Chạy** cả `npx vitest run src/core/library src/main`; PASS. **Bước 5: Commit** `fix: giọng mặc định khi nhập không nhận provider ẩn fake (IE-02)`.

---

## Task 15: Kiểm toàn đợt

- [ ] `N2A_OUT_DIR=$(mktemp -d) npm run check`: PASS (typecheck, vitest, build CLI, build app, smoke).
- [ ] `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app`: bước kéo thả mới của Task 4 PASS (hai bước đỏ của E2E-01 xử lý ở đợt 1).
- [ ] `grep -rn "SECRETPASS\|sk-SECRET" src --include=*.ts | grep -v test`: không có kết quả (không còn bí mật thử trong mã thật).
- [ ] Đối chiếu từng dòng của bảng spec mục 2 với commit tương ứng; ghi các mục chưa làm (nếu có) vào mô tả PR.
- [ ] Cập nhật `AGENTS.md` bằng đúng ba dòng: `setStory` có `backgroundFromThumbnail: false`; lý do tạm dừng `loi-worker` và `WORKER_FAIL_LIMIT`; file xuất che bí mật (`redactExport`).

## Tự kiểm (đã chạy khi viết plan)

- Bao phủ spec: SD-01 (T4), SD-02 (T1,T2,T3), SD-03 (T2,T3), SD-04 (T2,T3), SD-05/08 (T5), SD-06/07/09 (T6), PA-07 (T7), UX-01 (T8), UX-04 (T9), UX-08/09 (T10), PA-05 (T11), PA-04 (T11,T12), IE-06 (T13), IE-02 (T14).
- Nhất quán kiểu: `bgFromThumbSend` trả `boolean | undefined` (T2) và T3/T1 dùng đúng; `launchWorker` có ba tham số ở T8 ở cả `ControllerDeps`, `manualWorker` (cần cập nhật để chấp nhận tham số thừa: bắt buộc sửa các helper `launchWorker` trong `controller.test.ts:93,740` theo chữ ký mới trong Task 8), `index.ts`.
- Tỉ lệ: không có thân hàm đầy đủ; thân của `redactSecrets`, `redactExport`, `withTimeout`, `sniffImage` do người thực hiện viết theo chữ ký và test.
