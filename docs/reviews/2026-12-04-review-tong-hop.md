# Review tổng hợp n2a (2026-12-04)

Phạm vi: toàn bộ codebase tại HEAD `67c99ef`, tập trung vào các điều chỉnh ngày 3–4/12/2026 và pipeline tương tác của người dùng trên app. Kèm rà soát unit test và e2e.

Cách làm: 8 reviewer chạy song song, mỗi người một mảng. Chỉ đọc và phân tích, không ai sửa repo. Thử đột biến và chạy e2e đều trong bản sao riêng, với `HOME` và `N2A_CONFIG_DIR` tạm.

Mức độ trong tài liệu là của từng reviewer. Chỉ FT-08/CB-01 được kiểm lại bằng cách đọc code. Các mục còn lại chưa được kiểm lại độc lập.

Mã ID: FT (file tạm), IE (xuất/nhập), SD (popup sửa truyện), PA (provider/AI), UX (pipeline app), CB (phần nền), TU (unit test), E2E (test app/e2e).

## 1. Kết luận ngắn

- Code mới của Dec-4 nhìn chung chắc. Không reviewer nào tìm thấy lỗi nghiêm trọng trong ba tính năng mới.
- Bảo mật xuất/nhập đứng vững: 7 trong 8 đột biến bị test bắt, và không có đường nào làm xoá ngoài `.work/`.
- Rủi ro lớn nhất là lỗi cũ về mất dữ liệu ở `pending_deletes` (mục 3, #1), không phải code mới.
- Core được test tốt (phủ khoảng 90–100%), nhưng toàn bộ UI renderer có 0% unit coverage. e2e Electron đang đỏ trên HEAD mà không ai biết vì CI không chạy nó.

## 2. Baseline đo được

- `npm run typecheck`: sạch.
- vitest: 42 file, 585 test. Trên máy dev có cấu hình thật thì 584/585 pass. Với `HOME` trống thì 585/585 pass.
- Test fail duy nhất là `src/core/ai/ai.test.ts > getters: fake under N2A_PROVIDER=fake, AiNotConfigured otherwise`. Nguyên nhân: test truyền env rỗng nên `configDir` rơi về `~/.config/n2a/config.json` thật. Máy có đúng một provider mỗi loại thì `pickAiProvider` tự chọn và không ném `AiNotConfigured`. CI sạch nên không thấy.
- Coverage (v8, hermetic): core khoảng 90–100%; `src/renderer/src/*.tsx` 0% (chỉ `view.ts` được test, 99%); `src/main/index.ts` 0%; `library.ts` 94,3%; `main/api.ts` 89,4%; `cli/library-cli.ts` 77%; `controller.ts` nhánh 69%.
- e2e chạy thật dưới Xvfb: `smoke.mjs` đạt, `interrupt.mjs` đạt, `app.mjs` **đỏ** trên HEAD (xem E2E-01).

## 3. Cần xử lý trước

| # | Vấn đề | ID | Độ chắc |
|---|---|---|---|
| 1 | **Mất dữ liệu.** `deleteStory` không xoá được thư mục thì ghi `pending_deletes(<slug>)` (`library.ts:688-691`). Tạo lại truyện cùng tên thì `retryPending` (`library.ts:1007`) xoá `join(root, path)` mà không kiểm tra, mất cả `out/*.mp4` và `text/<id>.txt` (bản duy nhất của văn bản chương). Mục `.trash` mới của Dec-4 không dính vì tên có timestamp và uuid. | FT-08, CB-01 | Hai reviewer độc lập tái hiện (khoá file giả lập bằng `fsOps.rm`, chưa thử khoá Windows thật). Đã đọc code xác nhận cơ chế. |
| 2 | `addStory` (`library.ts:488-520`) chạy `mkdir` trước `try`. Nhánh lỗi xoá cả thư mục slug, nên thư mục đã có sẵn nội dung bị mất khi `--thumbnail` hỏng. | CB-02 | Đã tái hiện |
| 3 | e2e Electron đỏ trên HEAD, CI không chạy nên không ai biết. `alt` ảnh xem trước đổi thành "Thumbnail" (`StoryDialog.tsx:282`) làm hai bước chờ hết giờ. Assert "đổi ảnh bìa không làm video lệch" không còn đúng vì ô nền mặc định bật. | E2E-01 | Đã tái hiện. Sửa 2 chỗ trong bản sao thì xanh 2 lần liên tiếp. |
| 4 | Thả `.txt` vào ô ảnh popup sửa truyện vừa báo "Chỉ nhận ảnh" vừa thêm file làm chương mới (có thể kích hoạt job TTS nếu bật `autoJob`). Sự kiện drop nổi bọt lên `<main onDrop>` của `StoryScreen` (`StoryDialog.tsx:65`, `StoryScreen.tsx:106-117`). | SD-01, UX-03 | Đã tái hiện bằng UI thật |
| 5 | Lỗi worker bị nuốt, tự fork lại mỗi 4 giây. Main chỉ xử lý message `type==="event"` (`main/index.ts:78-82`). Sidebar chỉ ghi "1 job đang chờ", không có toast, job không bao giờ xong. | UX-01 | Tái hiện một phần |
| 6 | Test không hermetic. Không test nào ghi vào config thật, nhưng `saveCustomProvider`, `setAiChoice`, `registerLibrary` mặc định `process.env`, nên một test quên env là ghi đè key thật. | TU-01 | Đã tái hiện (hook fs ghi truy cập config) |

## 4. Phát hiện theo mảng

### 4.1 Giữ file tạm / dọn cache (FT) — Cao 2, Trung bình 3, Thấp khoảng 7
- **FT-08 (Cao):** xem mục 3, #1.
- **FT-01 (Cao, suy ra từ code):** chỉ `Controller` gọi `sweepWork`, CLI thì không. Người chỉ dùng `n2a run` giữ cache vô thời hạn, trái phản mục tiêu "giữ cache mãi mãi", trong khi README nói "48 giờ".
- **FT-04 (Trung bình, đã tái hiện):** ảnh chụp không chứa `maxChunkChars`, `cacheTag`, phiên bản chunker. Render 1000 ký tự rồi đổi sang 200 làm provider bị gọi lại 11 lần mà nhãn vẫn `san-sang` (phản mục tiêu số 2 của spec).
- **FT-02/FT-03 (Trung bình, đã đo):** `sweepWork` được `await` trước `createWindow()` (`main/index.ts:172-175`). Với 300 chương, 12 000 file: `cacheInfo` 1,2 giây, sweep 2,4 giây. `cacheInfo` còn bị gọi lại mỗi 0,5 giây khi Settings mở và có job chạy.
- **FT-05 (Thấp–Trung bình, đã tái hiện):** sửa văn bản 2 lần rồi render lại để lại 3 thư mục hash. Chương render lặp thì `work_used_at` luôn mới nên thư mục hash cũ không bao giờ hết hạn. Đề xuất rẻ: sau `convert` thành công, xoá các thư mục hash khác.
- **FT-06, FT-07 (Thấp):** `publish` lỗi để `video.mp4` lớn ở lại `.work/<id>`. `chooseLibrary` có cửa sổ mà `tick()` có thể chạy worker trên thư viện cũ (nghi ngờ).
- **Đã kiểm và ổn:** tên vào `removeWorkEntry` đến từ `readdir`, symlink bị loại, bỏ tên bắt đầu bằng `.`. Hai sweep song song không đếm đôi. Đồng hồ lùi không làm hết hạn sớm. Migration đúng chuẩn, mặc định 48.

### 4.2 Xuất/nhập cài đặt (IE) — Trung bình 3, Thấp–Trung bình 4, Thấp khoảng 6
- **IE-06 (đã tái hiện):** file xuất mang nguyên `baseUrl` (kể cả `user:pass@`, `?key=`), `extra` (ví dụ `api_key`), `label`, `voices`. `apiKey` thì không. Chỉ có một dòng cảnh báo cố định.
- **IE-01 (suy ra từ code):** huy hiệu "Có âm thanh" (`audioOf`, `library.ts:199`) không tính `cacheTag`, cùng gốc với FT-04.
- **IE-02 (suy ra từ code):** `settings-transfer.ts:71` dùng `providerNames()` nên provider ẩn `fake` hợp lệ làm giọng mặc định, và test "built-in providers are valid defaults" khẳng định điều đó.
- **IE-03/04/05/07/08 (Thấp–Trung bình):** Esc khi đang áp dụng làm mất báo cáo một phần; Xuất/Nhập bấm đôi mở hai hộp thoại; `config.json` hỏng thì xem trước hiện mọi provider là "Thêm"; hộp nhập không hiện thay đổi `autoJob`, `baseUrl` cũ và nội dung `extra`.
- **Đã kiểm và ổn:** file xuất không có `apiKey`; `extra` chỉ vào body JSON nên không đổi được URL hay header; key chỉ giữ khi `baseUrl` y hệt; hash file kiểm lại khi apply; renderer không truyền đường dẫn; `choices` được validate; đúng một `updateUserConfig`; `config.json` hỏng thì từ chối.
- **Đột biến:** 8 điểm bảo mật, 7 bị bắt. Sống sót: bỏ kiểm `choices.defaults` là boolean (90/90 test vẫn xanh).

### 4.3 Popup sửa truyện (SD) — Cao 1, Trung bình 4, Thấp 4
- **SD-01 (Cao):** xem mục 3, #4.
- **SD-02 (đã tái hiện):** bỏ tick rồi đổi thumbnail, truyện không video thì nền vẫn bị đè (preview hiện nền cũ). Truyện có video thì bỏ tick là no-op không phản hồi.
- **SD-03 (đã tái hiện):** đổi tên truyện có thumbnail tự tạo làm core vẽ lại thumbnail, nhưng dialog tính `thumbChanged` bằng `thumb !== undefined`. Truyện có video đang tick sẽ lệch nền và preview.
- **SD-04 (đã tái hiện):** truyện tạo không chọn nền có `bg_from_thumbnail=1` nên ô tick mặc định bật. Đổi thumbnail trên truyện có video làm mọi chương có video bị lệch. Preview (1 chương) khớp kết quả, có hộp xác nhận.
- **SD-05 (suy ra từ code):** `imageData` (`main/api.ts:207`) chỉ kiểm đuôi, không giới hạn kích thước, không kiểm nội dung hay symlink, không nhất quán với nguyên tắc xuất/nhập "renderer không truyền đường dẫn".
- **SD-06..09 (Thấp):** key React dùng cả data URL; Esc/Huỷ khi đang `busy` không chặn `submit`; WebP đổi tên `.jpg` có preview rồi bị core từ chối; không có cách bỏ ảnh/nền đã chọn trong form.
- **Đã kiểm và ổn:** logic thuần (`bgFromThumbSend`, `backgroundPreview`, `isImagePath`) đúng spec và có test; mở rồi Lưu không đổi thì không đánh dấu lệch; race `useImageData`; `READS` đủ hai lệnh mới.

### 4.4 Provider custom và AI (PA) — Cao 2, Trung bình 3, Thấp 10
- **PA-07 (Cao, đã tái hiện ở mức chunker):** `parseCustomEntry` (`config.ts:70-73`) chỉ kiểm `Number.isFinite`. `maxChunkChars` ≤ 0 do sửa tay `config.json` làm `chunkParagraphs` treo vĩnh viễn, worker đứng.
- **PA-01 (Cao, suy ra từ code):** `ProviderDialog.tsx:98-121`: "Đặt giọng làm mặc định" (lưu lần 1), Huỷ, rồi Lưu sẽ tạo provider trùng.
- **PA-04 (đã tái hiện):** `baseUrl` dạng `http://user:SECRETPASS@host/v1` được chấp nhận, mật khẩu lọt vào toast, `job_items.error` (library.db) và CLI.
- **PA-02, PA-03 (suy ra từ code):** gõ mô tả trong lúc chờ AI thì bị ghi đè; bấm đôi "Tạo ảnh" huỷ yêu cầu vừa gửi nên ảnh đã tốn tiền mà mất kết quả.
- **PA-05, PA-08 (đã tái hiện):** key lọt vào lỗi khi gateway echo header Authorization; phản hồi ảnh 150 MB tải hết (RSS +493 MB) rồi mới báo vượt 20 MB.
- **Đã kiểm và ổn:** `Authorization` bị fetch bỏ khi redirect sang origin khác (riêng 307 gửi lại nguyên body); ảnh không bao giờ bị thử lại; `count` giới hạn 1–4; key ghi 0600, không ra renderer; provider bị xoá chỉ làm lỗi chương liên quan; không còn tàn dư Azure/Google/OpenAI (trừ migration).
- **Lưu ý:** `N2A_PROVIDER=fake` làm mất `cacheTag` nên test và e2e không bao giờ thấy lỗi cache theo cấu hình.

### 4.5 Pipeline tương tác người dùng (UX) — 17 mục, không có mức nghiêm trọng
- **UX-01 (Cao):** xem mục 3, #5.
- **UX-03 (Trung bình):** xem mục 3, #4 (trùng SD-01).
- **UX-17 (Trung bình, đã tái hiện):** menu Electron mặc định bằng tiếng Anh, có Reload và Toggle Developer Tools, không có Help/About.
- **UX-04:** lỗi sau một lần ghi dở (ví dụ `removeProvider`) không phát "changed", UI giữ dữ liệu cũ.
- **UX-06:** mọi lỗi mở thư viện ngoài `LibraryTooNew` đều hiện "Không tìm thấy thư viện… ổ đĩa chưa cắm".
- **UX-08/09:** thoát chờ `shutdown()` không có timeout; mở lần hai lúc khởi động có thể sinh hai cửa sổ.
- **UX-05/02 (nghi ngờ):** `invoke` tra `api[name]` qua prototype; chưa có `will-navigate`/`setWindowOpenHandler`. Thả file bằng CDP chưa làm đổi URL.
- **Đã kiểm và ổn:** hợp đồng IPC khớp; preload chỉ lộ `invoke`, `onEvent`, `pathForFile`; `sandbox` và `contextIsolation` bật; CSP chặt; không cuộn ngang ở 960×600; Esc và focus ở hộp xác nhận đúng.

### 4.6 Phần nền codebase (CB) — Cao 2, Trung bình 6, Thấp 5
- **CB-01, CB-02 (Cao):** xem mục 3, #1 và #2.
- **CB-04 (đã tái hiện):** `openDb` (`store.ts:211`) đọc `user_version` ngoài giao dịch. Hai `library init` song song lỗi ở 7/12 lần với stack thô.
- **CB-03 (đã tái hiện):** `setStory` đổi file trước khi cập nhật DB. `--thumbnail` hợp lệ cộng `--background` hỏng xoá thumbnail cũ nhưng DB vẫn trỏ file đó.
- **CB-06:** `ci.yml` chỉ có `pull_request` và `workflow_dispatch` (commit `6e1eba8` bỏ `push`), các bước `push` là mã chết. `installer.yml` không có trong repo dù README trỏ tới, nên launcher và NSIS không chạy ở CI nào. Thiếu `permissions`.
- **CB-07 (suy ra từ code):** `claude-code.yml` nạp PAT ghi và OAuth token trước khi cài plugin từ repo không ghim commit; không kiểm `author_association`. Mức độ phụ thuộc repo public hay private.
- **CB-05 (suy ra từ code):** `addChapter` chèn DB và job trước khi ghi file văn bản; ghi lỗi để lại `job_items` mồ côi.
- **Thấp:** `publish` không atomic; crash giữa hai bước rename để lại `.tmp-<id>.mp4`; slug không tránh tên thiết bị Windows; `n2a voices` có thêm cột provider mà tài liệu chưa cập nhật.
- **Đã kiểm và ổn:** fuzz 400 vòng cho chunker, timeline, cue; `convert` thật với đường dẫn có dấu cách, `'`, `%`, `:`, tiếng Việt; mã thoát và `--json` khớp `docs/cli-json.md`; SQL đều tham số hoá; Ctrl+C trả 130.

## 5. Test có đủ không?

### 5.1 Unit test core/CLI (TU) — Cao 1, Trung bình 4, Thấp 6
- Đột biến 28 điểm: 24 bị bắt, 4 sống sót.
- Mutant sống sót:
  - **TU-03:** đổi `>` thành `>=` ở hạn (`library.ts:1183`); test chỉ dùng 49h và 47h cho hạn 48h.
  - **TU-02:** bỏ `env` ở `textProvider` mặc định của CLI (`library-cli.ts:358`).
  - **TU-06:** bỏ riêng một trong hai lần kiểm tra "chương đang hoạt động" ở `removeWorkEntry`. Lần kiểm tra lại ngay trước rename không thể bị test hiện tại bắt vì hook `fsOps.rename` chạy sau nó (97/97 test vẫn xanh). Đây là phản mục tiêu số 1 của spec file tạm.
  - **TU-05:** chuyển `UnknownProviderError` thành `AiNotConfigured` (`core/ai/index.ts:41`).
- **TU-04:** đầu ra văn bản của `n2a run` (không `--json`) không có test (`library-cli.ts:425-441`).
- **TU-07:** một lượt chạy để lại 78 thư mục tạm `n2a-*` vì `mkdtempSync` không dọn.
- Được bảo vệ tốt: dọn cache (kiểm chương đang hoạt động, rename trước khi xoá, không đụng `out/`), giới hạn giờ giữ, reset `work_complete`, giữ key theo `baseUrl`, chặn `__proto__`, không thử lại ảnh, `discardCovers`.

### 5.2 Test app và e2e (E2E) — Cao 1, Trung bình 3, Thấp 3
- **E2E-01 (Cao):** xem mục 3, #3.
- **E2E-04 (đã tái hiện bằng đột biến):** bỏ `backgroundFromThumbnail` khỏi `api.setStory` hoặc làm `cleanCache` không làm gì vẫn pass 76/76 test. `controller.test.ts` không bao giờ gọi `cleanCache`.
- **E2E-02 (đã tái hiện):** `app.mjs` không cô lập `userData` của Electron. Khi chạy `electron <file>` thì `userData` là `$HOME/.config/Electron` (không đụng app đóng gói), nhưng hai lần chạy song song vẫn va nhau. Sửa: thêm `--user-data-dir`.
- **E2E-03:** `ci.yml` không có `timeout-minutes`, trong khi `interrupt.mjs` không kill tiến trình con nếu CLI không thoát khi nhận SIGINT.
- **E2E-05, E2E-06 (Thấp):** `dataUrlOf` không giới hạn kích thước, không test; bước "nghe thử" chờ cố định 1,5 giây.
- Ba tính năng Dec-4 chưa có bước e2e nào. Đã viết 3 nháp, cả ba chạy xanh ngay lần đầu và không lộ lỗi thật nào của app.
- Cơ chế đã kiểm chứng khả thi: stub hộp thoại gốc bằng `app.evaluate(({dialog}) => ...)`; làm thời gian trôi bằng `UPDATE chapters SET work_used_at` rồi đổi thư viện; kéo thả bằng `DragEvent` với `File` có đường dẫn thật.

### 5.3 Đề xuất hạ tầng test
1. Thêm `setupFiles` cho vitest: ép `HOME`, `USERPROFILE`, `APPDATA`, `XDG_CONFIG_HOME`, `N2A_CONFIG_DIR` về thư mục tạm, và (tuỳ chọn) bọc `configDir()` để ném lỗi khi chạy dưới vitest mà đường dẫn nằm ngoài tmp. Chỉ đặt `N2A_CONFIG_DIR` là không đủ vì nhiều test truyền `env` rỗng tường minh.
2. Đưa e2e app vào CI (job `e2e-app`, khoảng 1 phút mỗi PR trên Linux, cần `xvfb-run`; job hiện đặt `ELECTRON_SKIP_BINARY_DOWNLOAD=1` nên phải tải Electron).
3. Cho renderer 0% coverage: rẻ nhất là e2e trong CI kèm tách logic thuần ra `view.ts` (bảng tổ hợp preview, dựng `patch` và cờ `background` của `previewStory`). jsdom và @testing-library/react chỉ đáng làm sau.
4. Test hai tiến trình thật (child_process) cho migration đồng thời và sweep đồng thời.
5. Đưa lần kiểm tra lại `cacheInUse` vào test bằng hook chạy TRƯỚC `doRename`.

## 6. Chưa kiểm được
- Windows thật (khoá file, rename, đường dẫn dài, UNC/NTLM): chỉ suy ra từ code.
- Go launcher (`tools/launcher/main_test.go`): máy không có Go.
- Ca biên Unicode NFC/NFD, hai `Library` mở cùng thư mục, crash giữa chừng: reviewer unit test hết thời gian, chưa viết hay chạy thử.
- Hiệu năng với truyện nghìn chương, ffmpeg mồ côi khi kill main, kéo thả file bằng chuột thật.
- `*.network.test.ts` và workflow trên GitHub.

## 7. Các quyết định cần chủ dự án
1. Có sửa `pending_deletes` của `deleteStory`/`retryPending` ngay không (FT-08, CB-01)? Khuyến nghị làm trước nhất.
2. Ô "dùng thumbnail làm nền" mặc định bật: giữ như spec, hay chỉ cảnh báo khi người dùng chủ động tick (SD-04)?
3. Có cho sửa `library.ts` theo SD-02/03 không? Spec hiện cấm đụng vào.
4. Có đặt trần kích thước cho preview ảnh, ví dụ 20–30 MB (SD-05)?
5. Xuất có nên quét và cảnh báo khi `baseUrl` có `user:pass@`/`?key=` hoặc `extra` có khoá giống key (IE-06)? Giọng mặc định có nên bỏ `fake` (IE-02)?
6. Sửa `baseUrl` mà để trống key đang dùng lại key cũ cho địa chỉ mới (`api.ts:136-140`), trong khi import thì bỏ key. Có đồng bộ theo import không? Ảnh thứ hai trở đi lỗi đang bị nuốt im lặng: có báo "chỉ tạo được 1/2 ảnh" không?
7. Có đưa `maxChunkChars`, `cacheTag`, phiên bản chunker vào ảnh chụp, hay giữ nhãn là "gợi ý" (FT-04)?
8. CLI có tự dọn quá hạn sau `n2a run` không (FT-01)? Sweep nên chạy nền sau khi cửa sổ hiện, thay vì chặn khởi động (FT-02)?
9. Khi worker lỗi liên tục, có tự tạm dừng hàng chờ và báo lỗi thay vì thử lại mãi (UX-01)?
10. App có nên chặn điều hướng, đặt menu tiếng Việt kèm "Giới thiệu", thông báo hệ thống khi hàng chờ tự dừng hoặc xong lúc cửa sổ ẩn (UX-17)? Đóng hộp thoại khi đã có thay đổi hoặc ảnh AI vừa tạo có nên hỏi xác nhận?
11. Có thêm job e2e app vào CI và bắt buộc xanh, và thêm `setupFiles` hermetic cho vitest?
12. Có khôi phục trigger `push` cho CI và thêm `installer.yml` vào repo? Repo public hay private (quyết định mức của CB-07)? `library init` có nên từ chối thư mục không rỗng (CB-02)? Với `work_keep_hours = 0`, cache dở của chương lỗi có nên bị dọn ngay?

## 8. Phụ lục: tài liệu đầy đủ của các reviewer

Báo cáo chi tiết (bảng đối chiếu spec → code → test, kịch bản tái hiện, đề xuất sửa) nằm trong thư mục scratchpad của phiên review, có thể bị dọn khi khởi động lại máy:

`/tmp/claude-1000/s/287720529732/scratchpad/review/`
- `rv-file-tam.md`, `rv-import-export.md`, `rv-story-dialog.md`, `rv-providers-ai.md`
- `rv-ux-pipeline.md`, `rv-codebase-base.md`
- `audit-unit-tests.md`, `audit-e2e-app.md`
- `coverage-uncovered.txt` (dòng và nhánh chưa phủ theo từng file)

Nháp e2e: `/tmp/claude-1000/s/287720529732/scratchpad/e2e-drafts/` (`d1-file-tam.mjs`, `d2-import-export.mjs`, `d3-story-dialog.mjs`).
