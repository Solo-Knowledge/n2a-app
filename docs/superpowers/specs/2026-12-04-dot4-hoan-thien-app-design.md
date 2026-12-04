# Đợt 4: hoàn thiện app và dọn nợ (thiết kế)

Ngày: 2026-12-04. Nguồn: `docs/reviews/2026-12-04-review-tong-hop.md` (HEAD `d902bd7`). Kế hoạch thi hành: `docs/superpowers/plans/2026-12-04-dot4-hoan-thien-app.md`.

Đợt 1-3 đã giao cho agent khác, đợt này không lặp lại:

| Đợt | Phạm vi (theo lời giao) |
|---|---|
| 1 | chống mất dữ liệu (FT-08/CB-01 `pending_deletes`, CB-02), hạ tầng test (`setupFiles` hermetic, E2E-01, e2e vào CI) |
| 2 | popup sửa truyện SD-01..04 và SD-06, worker UX-01 và PA-07, lộ bí mật PA-04, PA-05, IE-06, IE-02 |
| 3 | cache FT (FT-01..05), CI, bổ sung test (TU, E2E-04) |

Ghi chú về cách làm: phiên brainstorming này không có người trả lời. Mọi điểm lẽ ra phải hỏi đều được tự quyết theo khuyến nghị tốt nhất, ghi ở mục "Quyết định" kèm lý do, và những gì chủ dự án nên xem lại nằm ở mục "Câu hỏi mở". Chủ dự án đã nói rõ **không hoãn UX-17**, nên UX-17 là cụm chính của đợt.

## 1. Ý định và lý do

Sau ba đợt trước, dữ liệu đã an toàn và test đã tin được. Còn lại là những thứ người dùng thật chạm vào hằng ngày mà chưa "xong": menu tiếng Anh có Reload và DevTools, cửa sổ ẩn khay thì hàng chờ dừng hay xong cũng không ai biết, đóng hộp thoại là mất hết chữ đã gõ hoặc ảnh AI đã trả tiền, vài lỗi nhỏ ở hộp provider (tạo trùng, bấm đôi huỷ mất ảnh), và một dãy nợ kỹ thuật mức thấp. Đợt này đưa app tới mức "có thể đưa cho người khác dùng mà không phải giải thích".

Thành công là khi: bản đóng gói không còn đường nào mở DevTools hay điều hướng ra ngoài trang; người dùng biết khi hàng chờ dừng hoặc xong dù cửa sổ đang ẩn; không thao tác đóng nhầm nào làm mất việc đang làm; mọi mục trong phạm vi có test hoặc bước e2e chứng minh.

## 2. Mục tiêu, không phải mục tiêu, phản mục tiêu

Mục tiêu: mọi mục ở mục 3 (kèm trạng thái đã kiểm lại với code thật).

Không phải mục tiêu: đổi hợp đồng JSON của CLI (`docs/cli-json.md`); thêm phụ thuộc mới (AGENTS.md cấm cho `core/providers`, và renderer không cần); thêm màn hình hay cài đặt mới (tắt bật thông báo, chọn giọng menu...); chuyển renderer sang jsdom; làm lại cơ chế truyền đường dẫn bằng token cho `imageData` (xem Q3); sửa những mục đã giao cho đợt 1-3.

Phản mục tiêu (nếu xảy ra thì coi như hỏng dù test xanh): mất `Ctrl+C/V` trong ô nhập vì menu mới; menu dev biến mất ở bản dev (tác giả cần DevTools); thông báo hệ thống bật khi cửa sổ đang hiện và đang dùng; hộp xác nhận hiện khi chưa đổi gì; chặn điều hướng làm hỏng dev server hot reload; CSP renderer đổi (`style-guard.test.ts` giữ nguyên).

## 3. Kết quả kiểm lại từng mục với code thật

Ký hiệu: **Đúng** = tái xác nhận bằng đọc code ở HEAD; **Đúng, nặng hơn** = đúng và phát hiện thêm; **Sai một phần**; **Đã sửa/đã giao** = không làm ở đợt này.

### 3.1 UX-17 và nhóm cửa sổ chính

| Mục | Kết luận | Bằng chứng (HEAD `d902bd7`) |
|---|---|---|
| UX-17 menu | **Đúng** | `src/main/index.ts` không gọi `Menu.setApplicationMenu`, nên Electron dựng menu mặc định (tiếng Anh, có Reload, Toggle DevTools). `app.setAboutPanelOptions` đã có (dòng 14) nhưng không có mục nào gọi `showAboutPanel`. `BrowserWindow` (dòng 131-142) không đặt `devTools`. |
| UX-17 thông báo | **Đúng** | Chỉ có một `Notification` duy nhất: gợi ý "vẫn chạy ở khay" lần đầu (`index.ts:148-152`). Sự kiện `queue-paused` và `stopped` (`core/library/worker.ts:22-23`) chỉ đi tới renderer qua `emit` và `Activity` (đổi tooltip), không có gì báo khi cửa sổ ẩn. |
| UX-17 hỏi khi đóng | **Đúng** | `Modal` (`ui.tsx:81-119`) đóng ngay khi Esc hoặc `mousedown` lên nền. `StoryDialog` (`close`, dòng 131) bỏ ảnh AI tạm (`dropAiThumb`) không hỏi. `CoverDialog.close` (dòng 88) xoá hết ảnh vừa tạo không hỏi. `ProviderDialog` và `ImageProviderDialog` có `dirty` nhưng không dùng khi đóng. `ChapterEditor` (`StoryScreen.tsx:30`) mất cả văn bản chương đã gõ. |
| UX-05/02 điều hướng | **Đúng** | Không có `will-navigate`, `setWindowOpenHandler`, `web-contents-created` ở đâu trong `src/main`. Thả một file lên vùng ngoài ô nhận file là đường điều hướng điển hình của Electron. |
| UX-05 `invoke` | **Đúng** (mức thấp) | `controller.ts:241`: `(this.api as Record)[name]` rồi `typeof fn !== "function"`. `api["constructor"]`, `api["toString"]`, `api["hasOwnProperty"]` là hàm kế thừa từ `Object.prototype`, qua được kiểm tra. Không khai thác được gì nguy hiểm (`__proto__` không phải hàm) nhưng nên đóng; sau đó `name` không thuộc `READS` còn phát "changed" vô ích. |
| UX-04 | **Đúng** | `invoke` (`controller.ts:240-256`) chỉ phát "changed" ở nhánh thành công. `removeProvider` (`api.ts:514-526`) ghi dở (đã chuyển truyện, chưa xoá entry) rồi ném `ProcessingError`: UI giữ danh sách cũ. |
| UX-06 | **Đúng, nặng hơn** | `tryOpen` (`controller.ts:127-129`) gom mọi lỗi ngoài `LibraryTooNew` thành `missing`. Thêm: khi `retryPending`/`cleanCoverTmp` ném sau khi `this.library` đã gán (dòng 120-122), thư viện vẫn mở dù trạng thái là `missing`, và `api` vẫn chạy được. |
| UX-08 | **Đúng** | `shutdown()` (dòng 84-90) `await this.stopWorker()`, trong đó `await w.exited` (dòng 193-197) không có hạn chót. Worker kẹt thì `before-quit` (`index.ts:181-187`) treo, app không thoát. |
| UX-09 | **Đúng** | `second-instance` đăng ký ngay (dòng 169) và gọi `showWindow`, hàm này `createWindow()` nếu `win` null (dòng 29). Trong lúc `await controller.start()` (dòng 173) cửa sổ chưa có, nên lần mở thứ hai tạo cửa sổ rồi `whenReady` tạo thêm cái nữa (dòng 174). Nếu lần hai tới trước `ready`, `new BrowserWindow` còn ném lỗi. |
| FT-07 | **Đúng** | `chooseLibrary` (dòng 135-157) `await this.stopWorker()` rồi mới thay `this.library`. Giữa hai việc, `tick()` (dòng 205) thấy `worker === null`, `state` còn `ready` ở đường dẫn cũ và có thể `startWorker(this.state.path)` trên thư viện sắp bị đóng. `tryOpen` có cùng cửa sổ. |

### 3.2 Hộp thoại renderer

| Mục | Kết luận | Bằng chứng |
|---|---|---|
| PA-01 | **Đúng, nặng hơn review** | `ProviderDialog.save` (dòng 98-121): nhánh sửa cần `id && provider?.values`. Provider mới có `provider === null`, nên sau lần lưu đầu (`setId`, dòng 113) mọi lần `save()` sau đều gọi `createProvider` tiếp. Vì `dirty` so với `start` (dòng 48) nên vẫn `true` sau khi lưu, nên chỉ cần bấm "Đặt giọng đã chọn làm mặc định" hai lần (không cần Lưu) cũng tạo bản trùng thứ hai (`makeDefault`, dòng 149). |
| PA-02 | **Đúng** | `StoryDialog.summarize` (dòng 137-163) đọc `desc` bị đóng băng lúc bấm; sau `await` gọi `setDesc(r.description)` mà không xét chữ gõ thêm trong lúc chờ. Nếu `desc` rỗng lúc bấm thì cũng không hỏi gì. |
| PA-03 | **Đúng** | `CoverDialog.generate` (dòng 59-79) đặt `running` xong, nút "Tạo ảnh" bị thay ngay bằng "Huỷ tạo ảnh" cùng chỗ (dòng 135-145). Cú nhấp thứ hai của bấm đôi rơi vào "Huỷ tạo ảnh" và gọi `cancelAi`: yêu cầu đã gửi (có thể đã tính tiền) bị bỏ kết quả. |
| IE-03 | **Đúng** | `ImportSettingsDialog`: `apply` bận (dòng 27-42) mà `Modal.onClose` (dòng 63) vẫn `onClose(false)` khi Esc; việc nhập vẫn chạy nền, báo cáo từng phần mất. |
| IE-04 | **Đúng** | `exportFile`/`importFile` (`SettingsScreen.tsx:72-81`) không có cờ bận; bấm đôi gọi hai hộp thoại gốc nối đuôi. |
| IE-05 | **Đúng** | `planProviderImport` dùng `readUserConfig` (`user-config.ts:54-60`) nuốt lỗi, `config.json` hỏng thì coi như `{}`. Xem trước hiện mọi provider "Thêm"; chỉ khi áp dụng mới bị từ chối (`updateUserConfig` dùng `readStrict`). |
| IE-07, IE-08 | **Đúng** | (Giả định cách đánh số, review không tách: IE-07 = giọng mặc định; IE-08 = chi tiết provider.) `ImportSettingsDialog.tsx:92-101` không nói `autoJob` đổi (dữ liệu có sẵn trong `plan.defaults.autoJob`, `settings-transfer.ts:68`). `importChangeNote` (`view.ts:224`) chỉ nói "baseUrl đổi" mà không nêu địa chỉ cũ, và `extra` đổi chỉ hiện chữ "extra" trong `changed` chứ không có nội dung. |
| SD-06 | **Đã giao** cho đợt 2 (khoá React dùng cả data URL, `StoryDialog.tsx:282,285`). | Đợt 4 chỉ làm SD-07..09. |
| SD-07 | **Đúng** | `Huỷ`/Esc (`StoryDialog.tsx:321,254`) gọi `close()` khi `busy` mà không chặn `submit` đang chạy: form đóng trong lúc `api.setStory` còn chạy, `notify` và `close` chạy hai lần. |
| SD-08 | **Đúng** | `isImagePath` chỉ xét đuôi. File WebP đổi tên `.jpg` được `imageData` trả (`api.ts:207-215`, trình duyệt giải mã được WebP) nên hiện preview, rồi `importImage` (qua `probeImage`, codec chỉ `mjpeg/png/gif`, `library.ts:75`) từ chối khi lưu. |
| SD-09 | **Đúng** | `ImagePick` không có nút bỏ chọn; chọn nhầm ảnh chỉ đổi được sang ảnh khác. |
| SD-05 và E2E-05 | **Đúng** | `imageData` (`api.ts:207`) chỉ kiểm đuôi, không `stat`, không trần kích thước; `dataUrlOf` (dòng 39) `readFile` cả file. Một file `.png` 2 GB làm treo main. Symlink tên `.png` trỏ vào file bí mật cũng được đọc (renderer truyền đường dẫn). Cùng một `dataUrlOf` phục vụ `thumbnail`, `storyBackground`, `generateCovers`. |

### 3.3 Provider và AI

| Mục | Kết luận | Bằng chứng |
|---|---|---|
| PA-08 | **Đúng** | `requestBytes` (`http.ts:62-77`) `await res.arrayBuffer()` rồi mới trả; trần 20 MB (`MAX_IMAGE_BYTES`) kiểm sau ở `download` (`openai-compatible-image.ts:62`). Đường `b64_json` qua `requestJson` còn không có trần nào. |
| Mục 7 câu 6a (key khi sửa baseUrl) | **Đúng** | `formConfig` (`api.ts:140`): `saved?.apiKey` được giữ bất kể `baseUrl` mới, trong khi import chỉ giữ khi cùng địa chỉ (`transfer.ts:272-273`). Hệ quả thật: `testProvider` cũng gửi key cũ tới địa chỉ mới. |
| Mục 7 câu 6b (1/2 ảnh) | **Đúng** | `GatewayImageProvider.generate` (`gateway.ts:16-28`) `break` im lặng khi ảnh thứ hai lỗi; `Library.generateCovers` (`library.ts:780-806`) cũng bỏ ảnh không đọc được (`storeCoverImage` trả null) mà không báo. Người dùng xin 3 ảnh, trả tiền 3, thấy 1. |

### 3.4 Nền codebase, docs, e2e mức thấp

| Mục | Kết luận | Bằng chứng |
|---|---|---|
| CB-04 | **Đúng** | `openDb` (`store.ts:211-218`) đọc `user_version` ngoài giao dịch, rồi chạy `MIGRATIONS[v]` trong `tx` mà không đọc lại. Hai tiến trình cùng thấy 0, tiến trình chậm hơn chạy lại `CREATE TABLE` và ném lỗi SQLite thô. |
| "publish không atomic" | **Sai một phần** | `publish` (`worker.ts:321-367`) cam kết DB sau cả hai `rename`; ngã giữa chừng chỉ để file mồ côi, lần render sau ghi đè. Phần thật sự có rác nằm ở `renamePendingOf` (`library.ts:1022-1060`): bước 1 đổi sang `.tmp-<id>.mp4`, nếu tiến trình chết trước bước 2 thì `video_file` trong DB trỏ tới file không còn, còn `.tmp-<id>.mp4` nằm đó mãi. Đợt này sửa chỗ này, không đổi `publish`. |
| Tên thiết bị Windows | **Đúng, ví dụ thật** | `slugify` (`naming.ts:12-26`) không né tên thiết bị; `RESERVED` (dòng 8) chỉ dùng cho `safeTitle`. Tên truyện "Con" là từ tiếng Việt phổ biến, slug `con`, thư mục `stories/con` là tên thiết bị trên Windows. `validateCustomSlug` cũng cho qua `--slug nul`. |
| Docs `n2a voices` | **Đúng** | `cmdVoices` (`cli/main.ts:238-260`): không `--provider` thì in cột provider đầu dòng và có `--json`. `docs/thiet-ke-he-thong.md:64` vẫn ghi `id<TAB>giới tính<TAB>tên`. README dòng 69 không nói. |
| FT-06 | **Đúng** (chỉ làm nếu đợt 3 chưa lấy) | `worker.ts:239-242`: `convert` ghi `video.mp4` vào `.work/<id>`; `publish` ném (đường quá dài, `rename` lỗi) thì catch ghi lỗi chương, `video.mp4` và `.srt` lớn ở lại tới khi hết hạn cache. |
| FT-07 | Xem 3.1 | |
| E2E-06 | **Đúng** | `scripts/e2e/app.mjs:234` chờ cố định 1,5 giây. |
| E2E-02 | **Đã giao một phần** | Đợt 1 sửa e2e; nếu `--user-data-dir` chưa có, làm ở cụm E (kiểm trước). |
| CB-02, CB-03, CB-05, CB-06, CB-07 | Ngoài phạm vi đợt này (CB-02 thuộc đợt 1, CB-06/07 thuộc CI đợt 3; CB-03 và CB-05 là mức Trung bình/suy ra chưa ai nhận: ghi vào Q7). | |

## 4. Các cách làm đã cân nhắc

**Menu và thông báo (UX-17).** (a) Viết thẳng trong `index.ts`, như `tray`: nhanh nhưng `index.ts` có 0% test (review mục 2) và đang bị đợt 2 sửa (UX-01). (b) Tách phần quyết định ra module thuần như `tray-model.ts` (đã có tiền lệ, có test): `app-menu.ts` (bảng mô tả menu theo `packaged`), `window-policy.ts` (cho phép điều hướng không), `queue-notify.ts` (sự kiện nào thành thông báo nào). `index.ts` chỉ nối dây. (c) Đưa menu vào renderer: sai, menu là của main. **Chọn (b)**: kiểm chứng được bằng vitest không cần Electron, và việc sửa `index.ts` chỉ còn vài dòng nên ít đụng đợt 2.

**Hỏi khi đóng hộp thoại.** (a) Sửa từng hộp. (b) Một hook `useCloseGuard` trong `ui.tsx` dùng `confirm` sẵn có, mỗi hộp chỉ khai báo "có thay đổi chưa". (c) Đổi `Modal` để nó tự theo dõi. **Chọn (b)**: `Modal` không biết gì về dữ liệu; (c) làm mọi hộp (kể cả hộp xác nhận) phải hiểu "dirty".

**Giới hạn `imageData`.** (a) Chỉ cap kích thước. (b) Cap + `stat().isFile()` + kiểm magic bytes (PNG/JPEG/GIF), WebP báo riêng. (c) Bỏ đường dẫn từ renderer, main giữ danh sách file đã chọn qua hộp thoại, trả token. **Chọn (b)** vì chặn được đúng các lỗi nêu (file khổng lồ, thiết bị, symlink tới file không phải ảnh, WebP đổi tên) mà không đổi hợp đồng IPC. (c) triệt để hơn nhưng phải xử lý đường kéo thả (`pathForFile` chỉ trong renderer) nên là một dự án riêng (Q3).

**Khi sửa `baseUrl` để trống key.** (a) Giữ như cũ. (b) Giống import: bỏ key khi địa chỉ đổi, hiện ghi chú ở form. **Chọn (b)**: nhất quán với nguyên tắc ở AGENTS.md ("so it never goes to an address a file chose"), và chặn luôn `testProvider` gửi key cũ tới địa chỉ lạ.

## 5. Quyết định (các điều tự quyết, có lý do)

- D1. Menu tiếng Việt: Tệp (Thu về khay, Thoát), Chỉnh sửa (Hoàn tác, Làm lại, Cắt, Sao chép, Dán, Chọn tất cả), Xem (Phóng to, Thu nhỏ, Cỡ chữ gốc, Toàn màn hình), Cửa sổ (Thu nhỏ, Đóng), Trợ giúp (Giới thiệu n2a). Chỉ khi `!app.isPackaged` thêm "Tải lại" và "Công cụ nhà phát triển" vào Xem. Mọi mục đặt `label` tường minh (role chỉ để có phím tắt; nhãn của role theo ngôn ngữ hệ điều hành, không đáng tin là tiếng Việt). Bản đóng gói còn đặt `webPreferences.devTools: false` để phím tắt cũng không mở được. Lý do: chủ dự án muốn bỏ ở bản đóng gói; tác giả vẫn cần ở bản dev.
- D2. "Giới thiệu": `app.showAboutPanel()` với `setAboutPanelOptions` có sẵn, thêm `iconPath` (Windows và Linux dùng được, Electron docs) và `credits` ngắn. Không mở liên kết ngoài (không có URL dự án trong repo; Q5).
- D3. Điều hướng: `window-policy.ts` cho phép đúng URL của chính trang đang tải (file `index.html` hoặc nguồn gốc dev server khi có `ELECTRON_RENDERER_URL`), từ chối mọi thứ khác; `setWindowOpenHandler` luôn `deny`, không mở trình duyệt ngoài (app không có liên kết ngoài, và `shell.openExternal` là bề mặt tấn công không cần). Đăng ký bằng `app.on("web-contents-created")` để phủ cả `webContents` tương lai. So sánh bằng `new URL`, không dùng `startsWith` (khuyến nghị checklist bảo mật của Electron).
- D4. Thông báo hệ thống: chỉ khi cửa sổ ẩn hoặc thu nhỏ. Ba trường hợp: hàng chờ tự dừng vì dịch vụ bị chặn (`queue-paused` với lý do khác `"tay"`); hàng chờ xong (`stopped`, `done+failed>0`, không `paused`/`interrupted`/`lostLock`), có kể số chương lỗi; worker chết (chỉ nếu đợt 2 đã thêm sự kiện lỗi, nếu chưa thì bỏ qua, Q4). Nhấp vào thông báo mở cửa sổ. Không thêm cài đặt tắt bật (không phải mục tiêu).
- D5. Hỏi khi đóng: chỉ hỏi khi thật sự có thay đổi: form khác giá trị đầu; có ảnh AI vừa tạo (chưa dùng, hoặc đã chọn làm thumbnail nhưng chưa lưu); nội dung chương đã sửa; đang chờ AI (có yêu cầu bay: đóng sẽ huỷ). Thông điệp nêu rõ mất gì. Esc, bấm nền, nút Huỷ đều đi qua cùng một cửa. Hộp xác nhận, hộp báo cáo, hộp chỉ đọc không hỏi.
- D6. `imageData`: trần `MAX_PREVIEW_BYTES = 25 * 1024 * 1024` (cao hơn trần tải 20 MB của ảnh AI, vừa đủ cho ảnh bìa thật); cùng trần cho `thumbnail`/`storyBackground`/`generateCovers` (quá trần: trả null như file mất). Symlink tới file ảnh thật vẫn cho (người dùng có thể dùng), nhưng nội dung phải là ảnh (magic bytes) và đích phải là file thường.
- D7. `requestBytes` nhận `maxBytes` tuỳ chọn: kiểm `Content-Length` trước, rồi đọc `res.body` từng khối, vượt trần thì `cancel()` và ném lỗi vĩnh viễn, không đọc nốt. Ảnh dùng 20 MB cho `url`, và `ceil(20 MB * 4/3) + 1 KB` cho JSON `b64_json`.
- D8. Cảnh báo "chỉ tạo được k/n ảnh": `ImageProvider.generate` nhận thêm `onPartial?(reason)`; `Library.generateCovers` trả thêm `warnings: string[]` (gồm cả ảnh bị bỏ vì không đọc được); `api.generateCovers` trả `{ images, warning }`; CoverDialog hiện toast `warn`; CLI in cảnh báo ra stderr, **JSON không đổi**.
- D9. `AppState` thêm `{ kind: "failed"; path; message }` cho mọi lỗi mở thư viện khác `LibraryTooNew` và khác thiếu file; khi lỗi, đóng và bỏ `this.library`. `Setup` hiện lý do và nút Thử lại.
- D10. `shutdown` có hạn 10 giây: hết hạn thì `kill()` worker (khoá `worker` hết hạn nhờ heartbeat cũ, chương trở về `cho` ở lần mở sau). `WorkerHandle` thêm `kill()`.
- D11. Khởi động: `createWindow` idempotent; `second-instance` trước khi `ready` chỉ đặt cờ `wantShow`, `whenReady` đọc cờ.
- D12. `invoke` dùng `Object.hasOwn(api, name)`; nhánh lỗi cũng phát "changed" nếu `name` không thuộc `READS` (dữ liệu có thể đã đổi dở).
- D13. Chuyển `normUrl` của `transfer.ts` thành `sameAddress(a, b)` xuất từ `core/providers/config.ts`; `transfer.ts` và `api.ts` cùng dùng.
- D14. `slugify` thêm hậu tố `-truyen` khi kết quả khớp tên thiết bị (`con` thành `con-truyen`), `validateCustomSlug` từ chối chúng. Thư viện cũ đã có slug `con` giữ nguyên (không đổi tên thư mục đang dùng).
- D15. `renamePendingOf` khởi đầu bằng bước 0: với mỗi chương `rename_pending=1`, nếu `.tmp-<id>.mp4` còn mà `<video_file>.mp4` không còn thì đổi ngược lại (kèm `.srt`). Lặp lại được, không đổi hành vi cũ.
- D16. `openDb` bọc việc đọc phiên bản lại trong `tx` (đã giữ khoá ghi) và chỉ chạy các bước còn thiếu.

## 6. Thứ tự và xung đột với các đợt khác

Mỗi cụm (A đến F trong kế hoạch) làm độc lập được. Chỗ có thể đụng nhau:

| Cụm | Đụng với | Cách xử lý |
|---|---|---|
| A (hộp thoại) | `StoryDialog.tsx` đợt 2 (SD-01..04, 06) | Việc ở `StoryDialog` (A1 phần StoryDialog, A3, A5) làm **sau khi đợt 2 hợp nhất**. Phần còn lại của A làm ngay. |
| B (main) | `main/index.ts`, `controller.ts` đợt 2 (UX-01, worker lỗi) | Viết các module thuần mới trước (không xung đột), nối dây vào `index.ts` sau khi đợt 2 hợp nhất. |
| C (provider/AI) | `http.ts` (PA-05) và `transfer.ts` (IE-06) đợt 2 | Thêm hàm mới, không sửa hàm đợt 2 sửa; rebase trước khi hợp nhất. |
| D (nền) | `library.ts` `retryPending` đợt 1 | D3 (rename recovery) làm sau đợt 1. D1, D2 không đụng. |
| E (docs, e2e) | CI và e2e đợt 1, 3 | Mọi bước e2e mới nối vào `scripts/e2e/app.mjs` sau cùng. |

## 7. Việc để lại cho người thi hành

Chọn tên hàm, vị trí chính xác từng dòng khi code đã đổi, văn bản tiếng Việt chi tiết của hộp thoại (theo giọng sẵn có: ngắn, thẳng), và icon `iconPath` (dùng `assets/icon.png` đã có, như tray).

## 8. Câu hỏi mở

- Q1. Giờ ẩn: thông báo "hàng chờ xong" có nên bật cả khi cửa sổ đang hiện nhưng mất focus? Đã chọn: không (chỉ ẩn hoặc thu nhỏ), để không làm phiền. Đổi sau chỉ là sửa một điều kiện trong `queue-notify.ts`.
- Q2. Bản đóng gói có cần lối thoát cho hỗ trợ kỹ thuật (ví dụ biến môi trường `N2A_DEVTOOLS=1` mở DevTools) không? Đã chọn: không có, đúng lời chủ dự án "bỏ ở bản đóng gói".
- Q3. Có làm `imageData` bằng token do main cấp (không nhận đường dẫn từ renderer) không? Đã chọn: không, làm kiểm tra nội dung (D6). Phải làm nếu coi renderer là không đáng tin hoàn toàn.
- Q4. Thông báo "worker chết" phụ thuộc sự kiện lỗi của UX-01 (đợt 2). Chưa biết đợt 2 sẽ chọn dạng nào (`AppEvent` mới hay trạng thái). Người thi hành cụm B6 xem kết quả đợt 2 rồi nối; nếu chưa có thì bỏ nhánh này.
- Q5. Mục "Giới thiệu" có nên có địa chỉ trang dự án/báo lỗi không? Repo chưa có URL công khai (Q về repo public hay private của review mục 7 câu 12 chưa trả lời). Đã chọn: không có liên kết.
- Q6. Cách đánh số IE-07/IE-08 và SD-06..09 trong review gộp một dòng; đã giả định như mục 3.2. Nếu đợt 2 hiểu SD-06 khác thì chỉ cần đổi nhãn, nội dung việc không đổi.
- Q7. CB-03 (`setStory` đổi file trước DB) và CB-05 (`addChapter` ghi DB trước file văn bản) chưa thuộc đợt nào. Khuyến nghị đưa vào đợt 5 hoặc giao đợt 1.
- Q8. Slug có sẵn là tên thiết bị (`con`) trong thư viện đã tạo: chỉ cảnh báo ở lần mở, hay tự đổi tên? Đã chọn: không làm gì (chưa ai báo lỗi, tự đổi tên thư mục đang dùng rủi ro hơn).
- Q9. Trần 25 MB cho ảnh preview và 10 giây chờ tắt worker là số đặt theo ước lượng, chưa đo trên Windows thật.
