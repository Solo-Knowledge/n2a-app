# Đợt 1: chống mất dữ liệu trong library.ts và hạ tầng test

Ngày: 2026-12-04. Nguồn: `docs/reviews/2026-12-04-review-tong-hop.md` (HEAD review `67c99ef`; HEAD hiện tại `d902bd7` chỉ thêm tài liệu, `src/` không đổi).
Plan thi hành: `docs/superpowers/plans/2026-12-04-dot1-chong-mat-du-lieu-va-ha-tang-test.md`.

Ghi chú quy trình: buổi brainstorming này không có người trả lời. Mọi lựa chọn dưới đây là quyết định của tác giả theo khuyến nghị tốt nhất, đánh dấu "Quyết định" và gom lại ở mục 8 (Câu hỏi mở) để chủ dự án đảo lại nếu muốn. Chưa có gì được xây; tài liệu này cần chủ dự án duyệt trước khi chạy plan.

## 1. Mục đích và lý do

Review 4/12 cho thấy rủi ro lớn nhất không nằm ở code mới mà ở các lỗi cũ làm mất dữ liệu người dùng (bản duy nhất của văn bản chương, video đã render) trong `src/core/library/library.ts`. Cùng lúc, lưới an toàn bị thủng: test chưa hermetic (một test quên `env` có thể đọc, thậm chí ghi đè, `config.json` thật), e2e Electron đã đỏ trên HEAD mà không ai biết vì CI không chạy nó.

Đợt 1 làm hai việc, theo thứ tự "sửa lỗi có test hồi quy trước, rồi dựng lưới an toàn":

- Nhóm A, chống mất dữ liệu: FT-08/CB-01, CB-02, CB-03, CB-05.
- Nhóm B, hạ tầng test: TU-01 (đề xuất 5.3.1), E2E-01, E2E-02, E2E-03.

Thành công nghĩa là: mỗi lỗi nhóm A có test hồi quy đã từng đỏ rồi xanh, `npm run check` xanh với cấu hình thật có mặt trên máy dev, `npm run test:e2e:app` xanh, và phần việc phải làm tay (workflow) được ghi rõ để chủ dự án dán vào.

## 2. Mục tiêu, không mục tiêu, phản mục tiêu

Mục tiêu
- Không đường nào trong `library.ts` còn xoá được thư mục/tệp của một truyện hay chương đang sống.
- Một thao tác ghi thất bại giữa chừng (tạo truyện, sửa truyện, thêm chương) không để lại DB trỏ vào tệp không có, hay tệp lẫn lộn với DB, hay hàng mồ côi.
- Chạy vitest không bao giờ đọc/ghi `~/.config/n2a` thật.
- e2e app xanh trên HEAD và có thể chạy trên CI.

Không mục tiêu (để đợt sau)
- SD-01..09, UX-01, PA-*, IE-*, FT-01..07 (trừ khi nằm trong nhóm A/B), CB-04 (migration song song), CB-06/07, TU-02..07, E2E-04..06. Review mục 7, các quyết định 2 đến 10 và 12 không thuộc đợt này.
- Không thêm e2e cho ba tính năng Dec-4, không thêm jsdom/testing-library (đề xuất 5.3.3), không test hai tiến trình thật (5.3.4).
- Không đổi schema SQLite (không thêm migration).
- Không đổi hợp đồng `--json` hay IPC.

Phản mục tiêu (nếu xảy ra thì đợt này thất bại dù test xanh)
- Một bản sửa làm `deleteStory`/`deleteChapter` để rác lại nhiều hơn, mà không báo người dùng.
- Một bản sửa tự xoá thêm dữ liệu (ví dụ dọn "thư mục mồ côi" không có trong DB). Nguyên tắc: đợt này chỉ làm thêm các kiểm tra từ chối, không thêm đường xoá mới.
- Sửa workflow bằng bot (AGENTS.md cấm, và token bot không có quyền).

## 3. Kết quả xác minh với code thật

Tôi đã đọc `library.ts`, `store.ts`, test liên quan và `scripts/e2e/app.mjs` ở HEAD `d902bd7`. Số dòng là của HEAD hiện tại.

| ID | Kết luận | Bằng chứng |
|---|---|---|
| FT-08 / CB-01 | **Đúng, và phạm vi rộng hơn review nói** | `deleteStory` (`library.ts:674-693`) xoá hàng DB trước rồi `doRm(storyDir)`; lỗi thì `INSERT INTO pending_deletes (path) VALUES (slug)` (dòng 691). `addStory` (dòng 477) chỉ kiểm `stories.slug`, không kiểm `pending_deletes` nên slug cũ được cấp lại. `retryPending` (dòng 1007-1017) gọi `doRm(join(root, d.path))` không kiểm tra gì; nó chạy ở `syncNames`, mở worker (`worker.ts:128`) và controller (`controller.ts:122,151`). Phát hiện thêm: `removeOutFiles` (dòng 1066-1076) cũng ghi `pending_deletes` với đường dẫn `slug/out/<tên>.mp4|srt`; tên tệp là hàm của (vị trí, tiêu đề) nên xoá chương rồi thêm lại chương cùng vị trí và tiêu đề tạo ra đúng tên đó, và `retryPending` sẽ xoá video mới. Mục trong `.work/.trash` (dòng 1195-1202) không dính vì tên có hậu tố ngẫu nhiên, đúng như review nói. Chưa tái hiện được khoá Windows thật, nhưng cơ chế đã tái hiện bằng hook `fsOps.rm` (test `jobs.test.ts:233` dùng đúng hook này). |
| CB-02 | **Đúng** | `addStory` gọi `mkdir(join(dir,"text"), {recursive:true})` (dòng 489) trước `try` (dòng 491); nhánh `catch` (dòng 518-521) `rm(dir, {recursive:true})`. `mkdir` recursive thành công trên thư mục đã có nên nhánh lỗi xoá cả nội dung có sẵn. Thư mục có sẵn xảy ra thật khi slug còn trong `pending_deletes` (liên quan chặt với CB-01) hoặc người dùng tự để thư mục trong thư viện. |
| CB-03 | **Đúng** | `setStory`: khối thumbnail (dòng 635-642) copy ảnh mới rồi `doRm(thumbFile)` cũ (dòng 637) nếu khác đuôi; khối nền (654-665) `importImage` có thể ném `InputError`; `UPDATE stories` chỉ chạy ở dòng 667-669. Kết hợp `--thumbnail` đổi đuôi (png sang jpg) với `--background` hỏng: tệp thumbnail cũ đã bị xoá, DB vẫn trỏ `thumbnail.png`. Khối nền cũng `doRm` bg cũ (dòng 656, 662) trước DB. |
| CB-05 | **Đúng một phần** | Đúng thứ tự: `addChapter` chèn `chapters` và `job_items` trong một giao dịch (dòng 874-881), ghi tệp văn bản sau (dòng 883). Nhánh `catch` (884-887) chỉ `DELETE FROM chapters`, mà `job_items.chapter_id` là `ON DELETE SET NULL` (`store.ts:71`), nên để lại `job_items` mồ côi (`chapter_id NULL`, trạng thái `cho`) và có thể một job `auto` rỗng. Cửa sổ crash (DB có chương, chưa có tệp) đúng theo code. Không tái hiện crash thật, chỉ tái hiện lỗi ghi. Mức độ thấp hơn các mục khác vì cần lỗi ghi đĩa. |
| TU-01 | **Đúng** | `vitest.config.ts` không có `setupFiles`. `configDir(env)` (`user-config.ts:12-16`) dùng `homedir()` khi `env` thiếu `N2A_CONFIG_DIR`/`XDG_CONFIG_HOME`/`APPDATA`, nên test truyền `env` rỗng như `ai.test.ts:176` đọc `~/.config/n2a/config.json` thật. Chỉ đặt `N2A_CONFIG_DIR` là không đủ đúng như đề xuất 5.3.1 nói, vì nhánh `env.N2A_CONFIG_DIR` đọc từ `env` được truyền vào, không phải `process.env`. |
| E2E-01 | **Đúng, ba chỗ chứ không phải hai** | `StoryDialog.tsx:282` đặt `alt="Thumbnail"`, còn `app.mjs:192` và `app.mjs:335` chờ `getByRole("img", {name: "Ảnh bìa đã chọn"})`; nhãn "ảnh bìa tạo bằng AI" nay nằm trong `ImagePick` (`StoryDialog.tsx:274`) chứ không phải `alt`. Chỗ thứ ba: `app.mjs:203-204` khẳng định đổi ảnh bìa không làm video lệch nền, mà ô "dùng thumbnail làm nền" mặc định bật (SD-04, đúng spec) nên video lệch lý do `nen` là hành vi đúng. Tôi không chạy được e2e trong buổi này (chỉ viết tài liệu), nên "xanh sau khi sửa" phải được xác nhận khi thi hành. |
| E2E-02 | **Đúng** | `app.mjs:22-25` gọi `electron.launch` không có `--user-data-dir`. Ngoài va chạm `userData` giữa hai lần chạy song song còn có khoá single-instance (`src/main/index.ts` dùng `requestSingleInstanceLock`, theo AGENTS.md mục tray), nên lần chạy thứ hai có thể thoát ngay. |
| E2E-03 | **Đúng** | `.github/workflows/ci.yml` không có `timeout-minutes` ở job nào; job `check` đặt `ELECTRON_SKIP_BINARY_DOWNLOAD: "1"` ở cấp job nên không thể tái dùng cho e2e. Không có job e2e app. |

Mục nào đã sai hoặc đã được sửa: không mục nào trong 8 mục này đã được sửa ở `d902bd7`, cũng không mục nào sai hoàn toàn. Các điều chỉnh so với review: FT-08 rộng hơn (thêm đường `removeOutFiles`), CB-05 nhẹ hơn (không có "DB trỏ tệp không có" khi chỉ lỗi ghi, mà là hàng mồ côi), E2E-01 là ba chỗ. Review ghi "chỉ FT-08/CB-01 được kiểm lại bằng cách đọc code"; nay cả tám mục đã được đọc code, trừ E2E-01 và E2E-02 chỉ đọc không chạy.

## 4. Cách tiếp cận

### 4.1 FT-08/CB-01 (pending_deletes)

- Cách 1, chỉ rào ở `retryPending`: trước khi xoá, kiểm đường dẫn có đang thuộc về thứ còn sống không. Rẻ, vá được cả DB cũ đã có hàng pending nguy hiểm, nhưng vẫn để `addStory` cấp lại slug đang chờ xoá, tức hai truyện cùng thư mục cho tới lúc retry.
- Cách 2, chặn tái sử dụng + rào ở `retryPending` (chọn): slug nằm trong `pending_deletes` hoặc còn thư mục trên đĩa thì coi là đã bị chiếm (slug tự sinh nhảy sang `-2`, slug tự chọn bị từ chối); và `retryPending` kiểm "còn sống" trước khi xoá, kèm kiểm đường dẫn có hình dạng đã biết. Hai lớp độc lập, lớp thứ hai cứu cả dữ liệu đã có sẵn trên máy người dùng.
- Cách 3, đổi tên thư mục truyện vào `.work/.trash/` ngay lúc xoá như `removeWorkEntry`. Giải phóng slug ngay nếu rename được, nhưng khi thư mục bị khoá trên Windows thì rename cũng hỏng như `rm`, nên lợi ích cận biên; thêm bề mặt thay đổi. Để sau.

Quyết định: Cách 2.

Quy tắc "còn sống" của `retryPending` (thiết kế, plan cho code):
- Hàng pending chỉ hợp lệ nếu có một trong ba hình dạng: `<slug>` (khớp `^[a-z0-9-]{1,40}$`), `<slug>/out/<tên>.mp4|srt`, `.work/.trash/<tên>`. Hình dạng khác (gồm `..`, đường dẫn tuyệt đối) bị bỏ hàng và không xoá gì.
- `<slug>`: còn sống nếu có hàng `stories.slug = <slug>`.
- `<slug>/out/<tên>.ext`: còn sống nếu truyện còn và có chương mà `video_file`, `wanted_file` hoặc `chapterFileName(position, title)` bằng `<tên>`. Vế cuối che cửa sổ ngắn trong worker (`worker.ts:349-355`: rename tệp xong, chưa commit `video_file`).
- Còn sống: xoá hàng pending, không xoá tệp, không cảnh báo (không có gì người dùng cần làm). Phát hiện này đáng ghi nhật ký, nhưng core không có logger; xem câu hỏi mở 3.

### 4.2 CB-02 (addStory)

Chọn: tạo thư mục truyện bằng `mkdir` không đệ quy; `EEXIST` thành `InputError` và không động vào thư mục đó; hai `mkdir` con và mọi bước còn lại nằm trong `try`; nhánh `catch` chỉ xoá thư mục mà chính lần gọi này vừa tạo. Cộng với `taken()` ở 4.1 thì đường "thư mục đã có" gần như không xảy ra, nhưng đây là lớp thứ hai và cũng đúng khi hai tiến trình chạy `story add` cùng lúc.
Không chọn "library init từ chối thư mục không rỗng" (quyết định 12 của review): khác chủ đề.

### 4.3 CB-03 (setStory)

Chọn "kiểm hết trước, ghi sau, xoá cũ cuối cùng": (1) kiểm tra mọi ảnh đầu vào bằng `probeImage` trước khi ghi bất cứ thứ gì; (2) ghi tệp mới; (3) một `UPDATE stories`; (4) xoá tệp cũ (best effort, lỗi thì bỏ qua như hiện nay, tệp thừa vô hại). Không chọn staging qua thư mục tạm cho từng ảnh: phức tạp hơn mà chỉ thêm bảo vệ cho lỗi copy giữa chừng (đầy đĩa), hiếm.

### 4.4 CB-05 (addChapter)

- Cách 1: giữ thứ tự DB trước, sửa `catch` để xoá luôn `job_items` và job rỗng. Vá hàng mồ côi nhưng giữ cửa sổ crash.
- Cách 2 (chọn): ghi văn bản ra tệp tạm `text/.new-<uuid>.txt` trước, giao dịch DB, rồi `rename` thành `text/<id>.txt`; rename lỗi thì bù trừ (xoá `job_items`, `chapters`, job rỗng, tệp tạm). Crash ở bất kỳ điểm nào chỉ để lại tệp `.new-*` vô hại hoặc, nếu crash đúng giữa giao dịch và rename, một chương không có tệp (cửa sổ cực hẹp, xem câu hỏi mở 4).
- Cách 3: dành trước `id` bằng cách chèn dòng DB trước (như cũ) nhưng đánh dấu "đang tạo". Cần cột mới, trái không mục tiêu "không đổi schema".

Quyết định: Cách 2. Chương mới có `id` autoincrement nên không đặt tên cuối được trước giao dịch, vì vậy cần bước rename.

### 4.5 TU-01

Chọn `vitest.setup.ts` ở gốc repo, đăng ký trong `vitest.config.ts` (`setupFiles`), đưa vào `tsconfig.json` `include` để được typecheck. Mỗi tệp test nhận một thư mục "nhà" tạm riêng, các biến `HOME`, `USERPROFILE`, `APPDATA`, `XDG_CONFIG_HOME`, `N2A_CONFIG_DIR` trỏ vào đó; xoá `N2A_LIBRARY` và `N2A_PROVIDER`; dọn sau tệp test. Một test `src/core/test-env.test.ts` khẳng định điều này (đây là test đỏ trước). Phần "tuỳ chọn bọc `configDir()` để ném lỗi" của đề xuất 5.3.1 không làm: nó đưa mã kiểm thử vào mã sản phẩm, và với `HOME` đã đổi thì đường ra thật không còn.

### 4.6 E2E-01, E2E-02

Sửa `app.mjs`: (a) hai chỗ chờ ảnh dùng `getByRole("img", {name: "Thumbnail", exact: true})` (ảnh xem trước popup); (b) khẳng định "đổi ảnh bìa" đổi thành: video lệch đúng lý do `nen` khi ô nền theo thumbnail đang bật (hành vi spec), và không lệch lý do nào khác; (c) thêm `--user-data-dir=<tmp>` vào `args`.

### 4.7 E2E-03 (CI)

Bot không sửa được `.github/workflows/` (AGENTS.md). Việc của bot: viết khối YAML hoàn chỉnh vào `docs/ci-e2e-app.md` theo mẫu `docs/ci-installer.md` và cập nhật AGENTS.md sau khi người dán xong. Việc làm tay: dán job `e2e-app` vào `.github/workflows/ci.yml`, thêm `timeout-minutes` vào job `check`, thêm job vào danh sách check bắt buộc của nhánh (nếu chủ dự án đồng ý, câu hỏi mở 5).

## 5. Ràng buộc

- `src/core/library` là nơi giữ mọi nghiệp vụ; `main` và `cli` không thêm luật (AGENTS.md).
- Văn bản hiển thị cho người dùng bằng tiếng Việt; test mới dùng tên tiếng Anh ngắn hoặc tiếng Việt theo thói quen từng tệp.
- Không thêm dependency. Không đổi `schema` (không migration).
- `library.ts` đã được dặn tránh đụng trong spec popup sửa truyện (review mục 7, câu 3). CB-03 sửa `setStory` nhưng không đổi hành vi hiển thị hay logic lệch/nền (`follow`, `thumbChanged`); chỉ đổi thứ tự thao tác. SD-02/03 (đúng chỗ spec cấm) không thuộc đợt này.
- Chạy theo TDD: mỗi sửa lỗi có test đỏ trước, thấy đỏ đúng lý do rồi mới sửa.
- Test dùng `fsOps` đã có sẵn trong `LibraryOptions` làm điểm chèn lỗi, không thêm hook mới vào mã sản phẩm, trừ việc `writeText` mới dùng `doRename` (đã là điểm chèn có sẵn).

## 6. Rủi ro

- `taken()` thêm `existsSync` có thể làm test hiện có đổi hành vi nếu có test tạo sẵn thư mục slug. Plan có bước chạy toàn bộ `library.test.ts` sau mỗi thay đổi.
- Hàng pending cũ có hình dạng lạ (đường dẫn tuyệt đối do bản cũ) sẽ bị bỏ, không xoá: có thể để lại rác trên đĩa. Chấp nhận, ưu tiên không mất dữ liệu.
- `setupFiles` đổi `HOME` chỉ có tác dụng nếu vitest chạy mỗi tệp test trong tiến trình con (pool `forks`) hoặc `os.homedir()` đọc được env đã sửa. Test `test-env.test.ts` bắt đúng trường hợp này; plan nêu cách dự phòng.
- e2e `app.mjs` chưa chạy được trong buổi viết tài liệu; mọi sửa trong 4.6 là suy luận từ code. Bước chạy e2e trong plan là cổng bắt buộc.
- Job `e2e-app` trên runner thật chưa thử; thời gian ước tính từ review (khoảng 1 phút).

## 7. Tiêu chí xong của đợt

1. Test hồi quy mới (file `src/core/library/data-safety.test.ts`, `src/core/test-env.test.ts`) đã được thấy đỏ trước khi sửa và xanh sau.
2. `N2A_OUT_DIR=<tmp> npm run check` xanh, kể cả khi chạy với `HOME` có `config.json` thật chứa đúng một provider ảnh và một provider văn bản (tái hiện TU-01).
3. `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` xanh hai lần liên tiếp, và chạy song song hai lần không va nhau.
4. `docs/ci-e2e-app.md` có YAML hoàn chỉnh; phần làm tay được liệt kê; AGENTS.md cập nhật mô tả `pending_deletes` và trạng thái CI.
5. Không có thay đổi ngoài danh sách tệp trong plan.

## 8. Câu hỏi mở

Mỗi câu có mặc định đã dùng trong plan; chủ dự án đổi thì sửa plan tương ứng.

1. Slug còn trong `pending_deletes` hoặc còn thư mục trên đĩa: với slug tự sinh nhảy sang `-2` (mặc định, giữ thao tác chạy được); với `--slug` tự chọn thì từ chối bằng `InputError`. Có muốn từ chối luôn cả slug tự sinh, bắt người dùng chờ dọn xong? (Mặc định: không.)
2. Hàng pending hình dạng lạ hoặc đang trỏ vào thứ còn sống bị bỏ im lặng. Có muốn cảnh báo một lần trong `warnings` của `retryPending`? (Mặc định: không, vì warnings đó hiện ra ở CLI/app và gây hoang mang.)
3. Chưa có logger trong core; có muốn thêm đường ghi nhật ký (ví dụ `LibraryOptions.log`) để các lần bỏ hàng pending được ghi lại? (Mặc định: không, ngoài phạm vi.)
4. `addChapter` còn một cửa sổ cực hẹp (crash giữa giao dịch DB và rename) để lại chương không có tệp văn bản. Có muốn thêm kiểm "chương mất văn bản" vào `getStatus` (trạng thái `mat-file` hiện có) trong đợt sau? (Mặc định: để đợt sau.)
5. Job `e2e-app` có nên thành check bắt buộc ngay (quyết định 11 của review), hay chạy một tuần ở chế độ không bắt buộc để đo độ ổn định? (Mặc định: không bắt buộc trong tuần đầu.)
6. `vitest.network.config.ts` có dùng chung `setupFiles` không? (Mặc định: có, vì không hại; nhưng test mạng đọc `N2A_OAI_*` từ env nên không bị đổi.)
7. Với câu hỏi về `N2A_PROVIDER` bị xoá trong setup: nếu có test nào ngầm cần giá trị này từ môi trường, chúng sẽ lộ ra khi chạy; mặc định là sửa test đó để tự đặt, không nới setup.
8. E2E-01(b): mặc định giữ khẳng định "lệch đúng lý do `nen`" (theo SD-04 đang đúng spec). Nếu chủ dự án quyết định bỏ mặc định bật ô nền (review mục 7 câu 2) thì khẳng định cũ quay lại đúng, và bước này phải đảo.
