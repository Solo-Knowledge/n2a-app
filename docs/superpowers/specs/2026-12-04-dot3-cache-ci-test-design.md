# Đợt 3: nhất quán cache, CI và bổ sung test (thiết kế)

Ngày: 2026-12-04. Nguồn: `docs/reviews/2026-12-04-review-tong-hop.md` (HEAD `67c99ef`, code đọc lại tại `d902bd7`). Plan thi hành: `docs/superpowers/plans/2026-12-04-dot3-cache-ci-test.md`.

Tài liệu này chỉ mô tả cái cần làm và lý do. Các quyết định trong mục 11 là tôi tự chọn (không có người trả lời lúc viết); điểm còn mở nằm ở mục 12.

## 1. Mục đích

Đợt 1 sửa mất dữ liệu (`pending_deletes`), e2e đỏ và test không hermetic. Đợt 3 xử lý ba việc còn lại của review, cùng một chủ đề: **những gì app báo "còn/đúng" phải đúng, và phải được test hoặc CI canh giữ**.

- **F, nhất quán cache:** nhãn "Có âm thanh" hiện tại có thể nói dối (đổi `maxChunkChars`, `cacheTag` hoặc chunker thì nhãn vẫn "sẵn sàng" nhưng provider bị gọi lại). Cache có thể không bao giờ được dọn (CLI), dọn chậm khởi động (app), hoặc để rác (thư mục hash cũ, `video.mp4` sau lỗi publish).
- **G, CI:** CI chỉ chạy trên PR, không có CI cho bộ cài, workflow Claude nạp secret trước khi cài plugin không ghim.
- **H, test:** 4 mutant sống sót, các đường không có test (đầu ra `n2a run`, `cleanCache`, cờ nền), ba tính năng Dec-4 chưa có e2e, logic thuần của UI nằm trong `.tsx` nên 0% coverage, chưa có test hai tiến trình.

## 2. Phạm vi và ranh giới với đợt khác

Làm trong đợt này: FT-01..07, IE-01 (nhóm F); CB-06, CB-07 (nhóm G); TU-02..07, E2E-04/05/06, ba nháp e2e, 5.3.3, 5.3.4 (nhóm H).

**Không lặp** (Đợt 1 làm): `setupFiles` hermetic (TU-01), job `e2e-app` trong CI, sửa e2e đỏ (E2E-01), `--user-data-dir` (E2E-02), `pending_deletes` (FT-08/CB-01).
Đợt này **dựa trên** các thứ đó: e2e mới chạy bằng cùng cách khởi động và được gọi từ job `e2e-app` của Đợt 1 (mục 8.4 nói cách nối).

Không làm: PA-*, SD-*, UX-*, IE-02..08, CB-02..05 (trừ khi test hai tiến trình lộ ra CB-04, xem 8.6), quyết định #2, #3, #5, #6, #9, #10 của review.

## 3. Kết quả xác minh từng phát hiện (đọc code thật)

Cột "Kết luận": **Đúng** = code khớp review; **Chỉnh** = đúng một phần, mô tả đã sửa; **Sai** = không đúng. Số dòng là của HEAD `d902bd7`.

| ID | Kết luận | Bằng chứng và điều chỉnh |
|---|---|---|
| FT-01 | Đúng | `sweepWork` chỉ được gọi từ `src/main/controller.ts:124,153,173,189`; không có trong `src/cli/`. `runCommand` (`library-cli.ts:~395-448`) kết thúc bằng `runQueue` rồi `lib.close()`. README dòng 82 hứa "mặc định 48 giờ". |
| FT-02 | Đúng | `main/index.ts:173` `await controller.start()` rồi mới `createWindow()` (174). `start()` → `tryOpen` → `await this.sweepSafely` (controller.ts:124); `chooseLibrary` cũng `await` (153). Số đo 1,2 s / 2,4 s lấy từ reviewer, không đo lại. Sweep phần lớn là I/O bất đồng bộ nhưng cửa sổ vẫn chờ. |
| FT-03 | Đúng | `SettingsScreen.tsx:16` `useLive(() => api.cacheInfo())`; `useLive` (`renderer/src/api.ts:44-55`) tải lại sau 500 ms cho **mọi** sự kiện `queue` (progress). `cacheInfo` (`library.ts:1125-1139`) đi `dirSize` mọi thư mục `.work`. Chỉ tốn khi màn Cài đặt đang mở và có job chạy. |
| FT-04 | Đúng | Ảnh chụp chỉ có `work_text_hash/provider/voice/rate` (`store.ts:136-145`, `noteWorkStart` `library.ts:1083`). `audioOf` (199-210) chỉ so bốn trường đó. Khoá chunk thật (`pipeline.ts:155`) gồm `provider.name`, `cacheTag`, `cacheKeyPart(settings)` và `chunk.text` (mà `chunk.text` phụ thuộc `maxChunkChars` và chunker). Bổ sung: `convert` vẫn **đúng** (đổi cấu hình thì chunk đọc lại, không dùng nhầm audio); sai chỉ ở **nhãn** và `work_complete`. |
| IE-01 | Đúng, cùng gốc FT-04 | `audioOf` không có `cacheTag`. Sửa chung một khoá. |
| FT-05 | Đúng | `pipeline.ts:122` `work = <workRoot>/<sha16(cleaned)>`; với `keepWork` không ai xoá thư mục hash khác. `noteWorkStart` không biết tên thư mục hash. |
| FT-06 | Chỉnh | Đường **thành công** chuyển `video.mp4/.srt` ra `out/` (`worker.ts:~346-347`) nên spec file-tạm 5.1 đúng ở đó. Đường **publish lỗi** (ném sau `convert`) để `.work/<id>/video.mp4` và `video.srt` ở lại, và nhánh `workKeepHours === 0` (`worker.ts:~371-375`) chỉ chạy khi publish thành công: chương lỗi với giờ giữ = 0 vẫn giữ toàn bộ cache. |
| FT-07 | Chỉnh | Review nói "worker chạy trên thư viện cũ". Thực tế: `chooseLibrary` (controller.ts:135-158) gán `this.library = library` (mới) rồi `await retryPending / cleanCoverTmp / sweepSafely` **trong khi `this.state` vẫn là `ready` với `path` cũ**. Nếu `tick()` chạy lúc đó và thư viện mới có job chờ, `startWorker(this.state.path)` mở worker trên **đường dẫn cũ** trong khi controller đang giữ thư viện mới. `tryOpen` không dính: `start()` bắt đầu từ `none`, `retryOpen` chỉ gọi khi `missing/too-new`. Cần một test tái hiện trước khi sửa (task F9). |
| TU-02 | Đúng | `library-cli.ts:358` `textProvider: () => getTextProvider(env)` (và 359 cho ảnh). Bỏ `env` thì `getTextProvider()` rơi về `process.env`; không test nào truyền `N2A_PROVIDER` qua `env` của `call`. |
| TU-03 | Đúng | `library.ts:1183` `!(this.now() - used > keepHours * 3_600_000)`; `jobs.test.ts` chỉ dùng 49 h và 47 h cho hạn 48 h. |
| TU-04 | Đúng | Nhánh văn bản của `runCommand` (`library-cli.ts` khối `if (!json)`: "Đã làm N chương, M lỗi", "Hàng chờ đang tạm dừng", "Đã dừng") không có assert nào; các test `run` đều dùng `--json`. |
| TU-05 | Đúng, cần mock | `core/ai/index.ts:36-43` `notConfiguredOnUnknown`. `pickAiProvider` chỉ trả id có thật, nên `UnknownProviderError` chỉ xảy ra khi provider bị xoá giữa lúc chọn và lúc dựng (hoặc test mock). Test phải ép `getTextGenerator/getImageGenerator` ném. |
| TU-06 | Chỉnh | Review nói hook `fsOps.rename` chạy sau lần kiểm tra lại. Đúng, và còn hơn thế: giữa dòng 1169 (kiểm tra 1) và 1188 (kiểm tra 2) **không có `await` nào** ở chế độ `all`, và chỉ có `await stat(dir)` ở chế độ `expired` khi `work_used_at` là NULL. Lần kiểm tra 2 hầu như thừa, nên mutant sống sót là hệ quả của thiết kế, không chỉ thiếu hook. Sửa: dời kiểm tra 2 xuống **sau `mkdir(.trash)`** (ngay trước `doRename`), và thêm `fsOps.mkdir` để test chen vào đúng khe đó. |
| TU-07 | Đúng, cần đo | Một lượt chạy để lại 78 thư mục `n2a-*` (reviewer). Cách chữa tổng quát (globalSetup đặt TMPDIR riêng rồi xoá) rẻ hơn rà từng file. |
| E2E-04 | Đúng | `controller.test.ts` không gọi `cleanCache` (chỉ `cacheInfo` ở 297, 839). `api.ts:241` chuyển `backgroundFromThumbnail` vào `setStory`, `api.ts:532` `cleanCache: () => lib().cleanCache()`: bỏ một trong hai vẫn xanh. |
| E2E-05 | Đúng | `dataUrlOf` (`api.ts:39-40`) đọc hết file không giới hạn; test hiện chỉ kiểm `imageData` qua PNG nhỏ (`controller.test.ts:171-178`). |
| E2E-06 | Đúng | `scripts/e2e/app.mjs:234` `await page.waitForTimeout(1500)`. |
| CB-06 | Đúng | `ci.yml` có `on: pull_request` (kèm `paths-ignore`) và `workflow_dispatch`; commit `6e1eba8` bỏ `push: branches: [main]`. Hai bước "Build Windows package"/"Upload" điều kiện `github.event_name == 'push' && ref == main` nên chỉ còn chạy khi `workflow_dispatch`. Không có `permissions`, không có `timeout-minutes`. `git ls-files .github` không có `installer.yml` dù README dòng 11 và `docs/ci-installer.md` trỏ tới. |
| CB-07 | Đúng, **hạ mức** | `claude-code.yml`: bước `vault-action` nạp `GITHUB_PAT` (ghi) và OAuth token trước, rồi `claude-code-action` cài plugin từ `https://github.com/obra/superpowers.git` không ghim; không kiểm `author_association`. Chủ dự án xác nhận repo **private**: chỉ người có quyền vào repo mới kích hoạt được, nên rủi ro thấp (tài khoản cộng tác viên bị chiếm, hoặc upstream plugin bị đổi). Vẫn đề xuất hardening rẻ. |
| 5.3.3 | Đúng | `StoryDialog.tsx:~236-247` dựng `patch` và cờ `background: !!bg || patch.backgroundFromThumbnail === true` ngay trong `submit`; bảng tổ hợp preview `bgShown` (dòng ~212) là biểu thức lồng trong JSX. Chỉ `backgroundPreview`, `bgFromThumbSend`, `isImagePath` đã nằm trong `view.ts`. |
| 5.3.4 | Đúng | `store.ts:211` (`openDb`) đọc `user_version` ngoài giao dịch (CB-04). Test sweep song song hiện chỉ có trong một tiến trình (`jobs.test.ts:285`). |

Không phát hiện mục nào **sai hẳn**. Hai mục chỉnh mô tả (FT-06, FT-07) và một mục chỉnh nguyên nhân (TU-06).

## 4. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
1. Nhãn âm thanh ("san-sang", "mot-phan", "can-tao") phản ánh đúng việc render lại có gọi provider hay không, kể cả khi đổi `maxChunkChars`, `cacheTag`, phiên bản chunker.
2. Cache quá hạn được dọn dù người dùng chỉ dùng CLI; cửa sổ app hiện không chờ sweep; màn Cài đặt không quét đĩa mỗi 0,5 s.
3. Một chương render lại nhiều lần không để lại nhiều thư mục hash; publish lỗi không để file video lớn khi giờ giữ = 0.
4. CI chạy lại trên `main`, có bộ cài, quyền tối thiểu, hết giờ rõ ràng; workflow Claude được siết rẻ.
5. Mỗi đột biến trong báo cáo bị một test bắt; ba tính năng Dec-4 có e2e; logic thuần của dialog có unit test.

**Không làm**
- Không đổi định dạng file cache trên đĩa, không đổi tên thư mục `.work/<id>/<hash>`, không xoá cache hiện có khi nâng cấp.
- Không thêm dependency (jsdom, testing-library, yaml). Không sửa `.github/workflows/*` bằng bot (không có quyền); chỉ chuẩn bị nội dung và test canh.
- Không đổi hợp đồng `--json` hiện có (`docs/cli-json.md`).

**Phản mục tiêu** (thất bại dù chạy được)
- Nhãn "sẵn sàng" mà lần render kế vẫn gọi provider (chính lỗi FT-04), hoặc ngược lại: hạ nhãn của mọi chương cũ chỉ vì cột mới chưa có dữ liệu.
- Sweep xoá cache của chương đang trong job chưa xong, hoặc đụng `out/`, `stories/`, `library.db`.
- Dọn thư mục hash khi chưa chắc render thành công (mất cache đã mua bằng tiền ở gateway).
- Test e2e phụ thuộc giờ thật, mạng thật, hoặc ghi vào cấu hình thật của người dùng.

## 5. Các phương án

### 5.1 Khoá nhất quán của cache (FT-04, IE-01)

- **A. Cột mới `chapters.work_cache_key` (chuỗi băm).** Snapshot thêm một giá trị `sha16(maxChunkChars, cacheTag, CHUNKER_VERSION)`. Một migration `ALTER TABLE ADD COLUMN`. So khớp ở `audioOf` và `noteWorkStart`. Nhẹ, đúng chuẩn migration sẵn có.
- **B. Ba cột riêng** (`work_max_chunk`, `work_cache_tag`, `work_chunker`). Dễ đọc khi gỡ lỗi nhưng thêm 3 cột và 3 chỗ so sánh; không cho thông tin nào mới.
- **C. Bỏ nhãn, chỉ hỏi `convert` "bao nhiêu chunk có sẵn".** Chính xác tuyệt đối nhưng cần dựng provider và chunk lại văn bản cho mỗi chương mỗi lần liệt kê: đắt (đọc file, chunk, `readdir`).

**Chọn A.** Lý do: một chuỗi băm đủ để biết "khác", migration tối thiểu, và tính được ở `audioOf` rẻ (xem 6.2). Khoá tính một lần mỗi provider mỗi lần liệt kê, không mỗi chương.

### 5.2 Nơi chạy sweep của CLI (FT-01)

- **A. Cuối `n2a run`** (sau `runQueue`, khi không còn job chờ, không bị ngắt): giống `Controller.startWorker` (`controller.ts:179-192`). Lệnh khác không đổi.
- **B. Mọi lệnh CLI.** Chậm cho lệnh đọc đơn giản (`status`).
- **C. Lệnh `n2a cache sweep` riêng** và để người dùng tự gọi. Không giải quyết "người chỉ dùng `n2a run`".

**Chọn A**, cộng giữ `cache clean` như cũ.

### 5.3 Sweep của app không chặn cửa sổ (FT-02)

- **A. Chạy nền không `await`, có `AbortSignal`** huỷ khi đóng/đổi thư viện; `shutdown` chờ nó dừng.
- **B. `setTimeout` vài giây rồi mới sweep.** Vẫn có thể trùng lúc người dùng thao tác; không giải quyết việc đóng thư viện giữa chừng.

**Chọn A**, chạy bằng `queueMicrotask`/`setImmediate` sau khi `state` đã đặt và sự kiện `state` đã phát.

### 5.4 Màn Cài đặt (FT-03)

- **A. `useLive` nhận tuỳ chọn bỏ qua sự kiện `queue`**; hàm trì hoãn là hàm thuần trong `view.ts` (test được).
- **B. Cache kết quả `cacheInfo` ở main trong 5 giây.** Thêm trạng thái ở main, dễ lệch.

**Chọn A**. `cacheInfo` vẫn tải lại khi có `changed`/`state` (job xong, dọn tay).

### 5.5 Dọn thư mục hash cũ (FT-05)

- **A. Sau publish thành công**, xoá các thư mục con `[0-9a-f]{16}` khác thư mục vừa dùng (`ConvertResult.workDir` mới).
- **B. Ngay đầu `convert`** khi vào thư mục hash mới. Mất cache cũ trước khi biết lần render này thành công.

**Chọn A** (phản mục tiêu ở mục 4).

## 6. Thiết kế nhóm F

### 6.1 Phiên bản chunker và khoá nhận diện
- `src/core/text/chunker.ts`: `export const CHUNKER_VERSION = 1`. Quy ước: **tăng khi `chunkParagraphs` đổi đầu ra với cùng đầu vào**. Một test "vân tay" (băm đầu ra trên văn bản mẫu, so với hằng số) làm lỗi nếu đổi thuật toán mà quên tăng.
- `src/core/pipeline.ts`: `export function cacheIdentity(p: { maxChunkChars: number; cacheTag?: string }): string` = `sha16(JSON.stringify({ m: p.maxChunkChars, t: p.cacheTag ?? "", c: CHUNKER_VERSION }))`. Đặt cạnh khoá chunk để hai chỗ không lệch nhau.

### 6.2 Snapshot và nhãn
- Migration mới (phần tử cuối của `MIGRATIONS`, `store.ts`): `ALTER TABLE chapters ADD COLUMN work_cache_key TEXT;`. `NULL` = dữ liệu cũ, chưa biết.
- Worker (`worker.ts:254`) truyền `cacheKey: cacheIdentity(provider)` vào `noteWorkStart`.
- `noteWorkStart`: `same` vẫn đòi bốn trường cũ giống; thêm `old.work_cache_key === null || old.work_cache_key === snap.cacheKey`. Luôn ghi khoá mới. Nghĩa là: **dữ liệu cũ không bị hạ nhãn khi nâng cấp**, và được "nhận" khoá ở lần render kế.
- `audioOf`: nếu `ch.work_cache_key !== null` và khoá hiện tại của provider hiệu lực khác thì trả `can-tao`. Khoá hiện tại lấy qua `this.opts.voiceProvider ?? getProvider` (cùng đường với `library.ts:252`), tính **một lần mỗi provider id mỗi lần liệt kê** bằng một `Map` truyền từ vòng lặp (các chỗ gọi ở 566, 987, 1315). Provider không dựng được (đã xoá, thiếu key): khoá hiện tại là `null` và **không hạ nhãn** (chương đó không render được dù sao; giữ hành vi cũ).
- Dưới `N2A_PROVIDER=fake`, ép `ttsFromConfig` giữ `cacheTag` và `maxChunkChars` của provider thật (hiện chúng rơi mất, nên test và e2e không bao giờ thấy lỗi cấu hình). Thay đổi nhỏ ở `core/providers/index.ts:~40-50`; không ảnh hưởng tên provider trong khoá chunk (`fake`).

### 6.3 Dọn quá hạn trong CLI (FT-01)
Sau `runQueue` trong `runCommand`, khi `!s.interrupted` và `lib.queueInfo().pendingJobs === 0`: `await lib.sweepWork()`; nếu `removed > 0` và không `--json` thì in một dòng ra stderr ("Đã dọn cache quá hạn của N chương (X MB)."). Lỗi sweep chỉ in cảnh báo ra stderr, không đổi mã thoát. Chế độ `--json` không in thêm gì (hợp đồng không đổi).

### 6.4 Sweep nền (FT-02) và trạng thái chuyển thư viện (FT-07)
- `Library.sweepWork(o?: { signal?: AbortSignal })`: kiểm `signal.aborted` giữa các thư mục (`removeWorkEntries`).
- `Controller`: `scheduleSweep(lib)` đặt `this.sweeping = { lib, ctl, done }`, chạy sau `setImmediate`, không `await` trong `tryOpen/chooseLibrary`. `stopSweep()` huỷ và chờ `done` trước `library.close()` (ở `tryOpen`, `chooseLibrary`, `shutdown`).
- `chooseLibrary`: đặt `this.state = { kind: "ready", path: root }` **cùng lúc** gán `this.library = library` (trước mọi `await`), sửa FT-07.

### 6.5 `cacheInfo` ở Cài đặt (FT-03)
`view.ts`: `liveDelay(e: { type: string }, o?: { queue?: boolean }): number | null` (100 ms cho sự kiện thường, 500 ms cho `queue` khi `queue !== false`, `null` = bỏ qua). `useLive(load, deps, { queue: false })` ở dòng `SettingsScreen.tsx:16`.

### 6.6 Thư mục hash cũ (FT-05) và file sau lỗi (FT-06)
- `ConvertResult` thêm `workDir: string` (đường dẫn thư mục hash vừa dùng). Trường mới, không đổi trường cũ.
- Worker, sau publish `"ok"` và `workKeepHours > 0`: `lib.pruneStaleHashDirs(chapterId, result.workDir)` xoá thư mục con tên `^[0-9a-f]{16}$` khác `basename(workDir)`, theo kiểu tốt nhất có thể (`rm` lỗi thì bỏ qua, hết hạn sẽ dọn theo cả thư mục `.work/<id>`).
- Worker, nhánh `catch` có `failed`: xoá `video.mp4`, `video.srt` trong `.work/<id>`; nếu `workKeepHours === 0` xoá luôn cả `.work/<id>` và đặt `work_complete = 0, work_used_at = NULL`. **Không** xoá khi bị ngắt/tạm dừng/huỷ (chương sẽ chạy lại từ cache).

## 7. Thiết kế nhóm G (CI)

Bot không sửa được `.github/workflows/`. Do đó đợt này có **hai loại việc**:
1. Việc người làm tay: nội dung đầy đủ (diff `ci.yml`, tệp `installer.yml`, diff `claude-code.yml`) nằm trong plan, mục "Phần làm tay".
2. Việc bot làm được: test canh trạng thái workflow (đọc văn bản YAML bằng regex, không thêm dependency), cập nhật `README.md`/`AGENTS.md`/`docs/ci-installer.md` cho khớp, và nối e2e mới vào job `e2e-app`.

**CB-06.** Khôi phục `push: branches: [main]` (giữ `paths-ignore` như PR), thêm `permissions: contents: read` ở cấp workflow, `timeout-minutes` cho job (E2E-03: 30 cho `check`), thêm `installer.yml` từ `docs/ci-installer.md` (đã có sẵn nội dung; thêm `permissions: contents: read`, `timeout-minutes: 45`). Nếu người chủ chưa thêm được `installer.yml`, phương án dự phòng là sửa README dòng 11 cho đúng sự thật ("chưa bật; xem docs/ci-installer.md").

**CB-07 (repo private, mức thấp).** Hardening rẻ, theo thứ tự lợi:
1. Điều kiện `if` thêm kiểm `author_association` thuộc `OWNER/MEMBER/COLLABORATOR` (issue_comment: `github.event.comment.author_association`; issues: `github.event.issue.author_association`).
2. Ghim plugin: nếu `plugin_marketplaces` chấp nhận ref/commit thì ghim SHA đã duyệt; nếu không, ghi rủi ro còn lại. **Cần đối chiếu tài liệu của `anthropics/claude-code-action` lúc làm tay** (Context7 không dùng được phiên này, chưa kiểm).
3. `permissions` tối thiểu theo job đã có; thêm `timeout-minutes` cho `claude-exec`.
4. Ghi vào tài liệu: nếu repo chuyển public, mục này lên mức Cao (PAT ghi + OAuth + plugin chưa ghim).

## 8. Thiết kế nhóm H (test)

8.1 **Mutant sống sót.** TU-03 (biên đúng 48 h), TU-06 (kiểm tra lại trước rename, qua `fsOps.mkdir`), TU-02 (truyền `env` cho text/image provider qua CLI), TU-05 (`UnknownProviderError` → `AiNotConfigured`, bằng `vi.mock`). Mỗi test được **chứng minh bắt mutant** bằng cách đảo thủ công đoạn code (bước ghi trong plan).

8.2 **Đầu ra `n2a run` (TU-04)** ba nhánh văn bản: xong, tạm dừng, ngắt; cộng nhánh sweep của F.

8.3 **Thư mục tạm (TU-07).** `globalSetup` của vitest: đặt `TMPDIR/TEMP/TMP` về một thư mục riêng cho cả lượt chạy rồi xoá khi xong. Cộng test đếm "không rò" không cần (teardown đã xoá).

8.4 **E2E.** Gom helper của nháp thành `scripts/e2e/lib/harness.mjs`; ba kịch bản `scripts/e2e/flows/{cache,import-export,story-dialog}.mjs` (từ nháp d1, d2, d3, dựng lại ở plan vì thư mục nháp nằm ở `/tmp`); `scripts/e2e/flows/run-all.mjs` chạy lần lượt; script `npm run test:e2e:flows`. Job `e2e-app` của Đợt 1 chỉ cần thêm một dòng chạy script này (phần người làm tay vì là workflow). E2E-06: bỏ `waitForTimeout(1500)`.

8.5 **Logic thuần ra `view.ts` (5.3.3):** `previewBackgroundFlag`, `buildStoryPatch`, `backgroundShown` (bảng tổ hợp) và `liveDelay`; `StoryDialog.tsx` gọi lại, hành vi giữ nguyên; test bảng đầy đủ.

8.6 **Hai tiến trình (5.3.4).** `src/core/library/multiprocess.test.ts` dùng `child_process.fork` với một script nhỏ (`multiprocess-child.ts` chạy qua `tsx`? **không có `tsx`**: dùng bản build CLI hoặc `node --experimental-strip-types`; Node 24 chạy `.ts` trực tiếp). Hai kịch bản: (a) hai tiến trình `sweepWork` song song trên cùng thư viện: tổng `removed` đúng, không lỗi; (b) hai tiến trình mở thư viện cũ cùng lúc để migrate: hiện lỗi 7/12 (CB-04), nên viết bằng `test.fails` kèm ghi chú; khi CB-04 được sửa test đổi thành `test`.

8.7 **E2E-04/05.** `controller.test.ts`: `cleanCache` qua `api` (xoá cache không dùng, giữ cache trong job) và `setStory` truyền `backgroundFromThumbnail`; E2E-05: test `dataUrlOf` (MIME, base64 khứ hồi, tệp lớn) và trần kích thước (phụ thuộc quyết định #4, mục 12).

## 9. Tương thích dữ liệu cũ

| Dữ liệu | Hành vi |
|---|---|
| Thư viện trước migration (`work_cache_key` chưa có) | Migration thêm cột `NULL`; mọi chương giữ nhãn cũ; ở lần render kế khoá được ghi. |
| Chương có `work_*` nhưng `work_cache_key = NULL` | `audioOf` bỏ qua so khoá (không hạ nhãn). `noteWorkStart` coi `NULL` là "giống". |
| Thư viện mở bởi bản n2a cũ sau khi đã nâng | `user_version` lớn hơn bản cũ nên bản cũ từ chối mở (`LibraryTooNew`): hành vi chuẩn, không đổi. |
| Thư mục hash cũ đã tồn tại nhiều | Chỉ dọn ở lần render thành công kế tiếp của chương đó; không quét hàng loạt khi nâng cấp. |
| `ConvertResult.workDir` | Trường mới; không phá chỗ dùng cũ (`convert` được gọi từ CLI `n2a convert` và worker). |
| Đổi `CHUNKER_VERSION` trong tương lai | Nhãn các chương đang có cache hạ về `can-tao` đúng như việc chúng sẽ đọc lại; không xoá file. |

Test migration: mở thư viện ở `user_version = SCHEMA_VERSION - 1` (cột bị bỏ bằng `dropWorkColumns`, cần thêm `work_cache_key` vào danh sách ở `test-helpers.ts:65`), kiểm dữ liệu giữ nguyên và nhãn không đổi.

## 10. Rủi ro và phối hợp

- **Xung đột sửa chung với Đợt 1:** `vitest.config.ts` (Đợt 1 thêm `setupFiles`, đợt này thêm `globalSetup`), `scripts/e2e/app.mjs`, `package.json` (script). Cách giảm: file mới thay vì sửa file chung; thêm khoá riêng; rebase sau Đợt 1.
- **`library.ts` do nhiều đợt cùng chạm** (Đợt 1: `pending_deletes`; Đợt 3: `audioOf`, `noteWorkStart`, `removeWorkEntry`). Các hàm khác nhau; vẫn nên hợp nhất Đợt 1 trước.
- **Chi phí `audioOf`:** dựng provider cho mỗi id mỗi lần liệt kê, đọc `config.json` một lần mỗi id. Lấy từ `Map` theo lần liệt kê; không cache lâu (người dùng có thể sửa `baseUrl`).
- **Sweep nền và đóng thư viện:** nguy cơ chạy trên DB đã đóng. Giảm bằng `AbortSignal` + chờ `done` trước `close` và test riêng (F8).
- **Trần ảnh (E2E-05)** có thể chặn người dùng đang dùng ảnh lớn: chỉ làm khi chủ dự án chốt (quyết định #4).

## 11. Những điều tôi tự quyết (xem lại)

1. Khoá cache là một cột băm, `NULL` nghĩa là "chưa biết, không hạ nhãn".
2. CLI chỉ sweep sau `n2a run`, không ở `--json`, không khi bị ngắt hay còn job chờ.
3. Sweep của app chạy nền, huỷ được; `chooseLibrary` đặt `state` sớm.
4. Thư mục hash cũ chỉ bị xoá sau publish thành công và khi `workKeepHours > 0`.
5. Với `workKeepHours = 0`, chương lỗi (không phải bị ngắt) bị dọn cache ngay (câu hỏi #12 của review, phần cuối).
6. `ttsFromConfig` dưới `N2A_PROVIDER=fake` giữ `cacheTag/maxChunkChars` thật.
7. Test canh workflow bằng regex trên văn bản; chấp nhận mong manh hơn một bộ parse YAML để khỏi thêm dependency.
8. Test 5.3.4 (b) dùng `test.fails` cho CB-04 thay vì sửa CB-04 trong đợt này.
9. e2e mới nằm ở `scripts/e2e/flows/` và chạy bằng một script riêng, không nhồi vào `app.mjs`.

## 12. Câu hỏi mở

1. **Trần kích thước ảnh preview (quyết định #4, E2E-05):** 25 MB là đề xuất; nếu chưa chốt, bỏ task H8.3.
2. **Hạ nhãn khi `work_cache_key = NULL`?** Tôi chọn không hạ. Nếu muốn nghiêm (mọi chương cũ về "cần tạo" một lần), đổi một điều kiện, đổi lại là mất nhãn hàng loạt sau nâng cấp.
3. **Sweep CLI có phát sự kiện `--json` không?** Tôi chọn không (giữ hợp đồng). Nếu cần, thêm sự kiện `swept` vào `docs/cli-json.md`.
4. **Plugin superpowers:** `plugin_marketplaces` có hỗ trợ ghim SHA không? Cần xem tài liệu `claude-code-action` lúc làm tay (Context7 chưa xác thực trong phiên này).
5. **`installer.yml`:** người chủ thêm tay (khuyến nghị) hay chấp nhận sửa README thành "chưa bật"?
6. **CB-04 (migration song song):** có đưa vào Đợt 3 luôn (sửa `openDb` đọc `user_version` trong giao dịch) hay giữ `test.fails` chờ đợt sau?
7. **Chương lỗi với giờ giữ = 0:** dọn cache ngay (tôi chọn) hay giữ chunk để thử lại?
8. **Đưa `CHUNKER_VERSION` vào khoá nhận diện hay chỉ `maxChunkChars + cacheTag`?** Tôi chọn đưa vào theo yêu cầu; chi phí chỉ là một hằng số cần nhớ tăng (có test vân tay nhắc).
9. **Đo lại FT-02:** số 1,2 s / 2,4 s chưa kiểm lại; sau khi sửa nên đo lại với 300 chương.
