# n2a — chuyển tiểu thuyết thành audio

Ứng dụng desktop (Electron) chuyển các file `.txt` tiếng Việt (UTF-8) thành audio đọc truyện: mỗi chương một file `.mp3` và phụ đề `.srt` đặt cạnh, bằng giọng đọc miễn phí của Microsoft Edge hoặc một gateway tương thích OpenAI bạn tự khai báo trong app (ví dụ `http://localhost:20128/v1`).

**Trạng thái:** xem [roadmap và tiến độ](docs/ROADMAP.md). Giai đoạn 3c (bộ cài Windows, khay hệ thống) đã được viết nhưng chưa kiểm trên máy Windows thật. Bản dòng lệnh đã được bỏ ở giai đoạn 4; bản Python cũ nằm ở nhánh `backup`.

## Cài đặt (Windows)

1. Tải `n2a-setup-<phiên bản>-<commit>.exe` từ [bản phát hành mới nhất](https://github.com/Solo-Knowledge/n2a-app/releases/latest). Muốn thử bản chưa phát hành: lấy artifact `n2a-installer` ở tab Actions → workflow `Installer` (chạy mỗi lần push vào `main`, giữ 14 ngày).
2. Chạy file đó. Không cần quyền admin; n2a cài vào `%LOCALAPPDATA%\Programs\n2a`, có lối tắt ở Start menu (và desktop). Không cần cài Node hay ffmpeg.
   **Không muốn cài:** tải `n2a-portable-<phiên bản>-<commit>.zip` ở cùng chỗ, giải nén **hết** ra một thư mục rồi chạy `n2a.exe` trong đó. Bản này dùng chung cấu hình (`%APPDATA%\n2a`) với bản cài; muốn bỏ thì xoá thư mục. Lên bản mới thì giải nén bản mới ra thư mục khác.
3. Mở n2a từ Start menu, chọn thư mục thư viện. Thư viện tạo bằng bản trước giai đoạn 5 (khi chương còn ra `.mp4`) không mở được nữa: n2a báo "thư viện cũ" và để bạn chọn hoặc tạo thư mục khác; file cũ của bạn không bị sửa.

**Cập nhật:** từ bản 0.2.0 trở đi, n2a tự báo khi có bản mới (dải thông báo ở đầu cửa sổ, hoặc Cài đặt → nút kiểm tra); bấm "Cập nhật" thì app tải, cài và tự mở lại. Bản portable không tự cài được, dải thông báo chỉ dẫn tới trang tải. Bản 0.1.0 chưa có tính năng này: cài tay bản 0.2.0 (hoặc mới hơn) một lần, các lần sau cập nhật ngay trong app.

Cài đè bản mới lên bản cũ không làm mất cấu hình, và giữ được thư viện tạo từ giai đoạn 5 trở đi (thư viện cũ hơn xem bước 3).

## Dùng hằng ngày

- **Thư viện:** chọn một thư mục làm thư viện; mỗi truyện có thư mục riêng (`text/`, `out/`, ảnh bìa).
- **Thêm truyện và chương:** tạo truyện, rồi thêm chương từ file `.txt` hoặc dán văn bản.
- **Discover:** tab Discover có các hàng đề xuất và ô tìm truyện trên mọi nguồn (hiện có webnovel.vn, truyenhh.com và metruyenchu.com.vn). Mở một truyện, bấm **Lưu vào thư viện**: n2a tải mục lục và các chương **miễn phí** ở nền (riêng webnovel.vn thường chỉ mở khoảng 20 chương đầu); chương bị khoá hiện "Bị khoá" và không được tải. Chương tải lỗi có nút **Thử lại**. Tải chương không tự tạo audio: bạn chọn chương rồi tạo audio như thường.
- **Dừng và tiếp tục việc tải:** màn hình truyện có một dòng cho biết n2a đang làm gì (tải mục lục, tải chương, kiểm tra, đang chờ thử lại) kèm nút **Dừng**; đã dừng thì có nút **Tiếp tục**, làm tiếp đúng chỗ dở mà không mất chương đã tải. Trang truyện hay giới hạn số lượt tải: khi bị chặn, n2a thử lại ngay tối đa 2 lần rồi **dừng hẳn** với nguồn đó (kể cả sau khi tắt và mở lại app), báo lý do (IP bị chặn, mất kết nối, trang hỏng, trang đổi giao diện) và giờ IP dùng lại được; chương đang dở không bị đánh dấu lỗi. Thông báo dừng thường kèm **đề xuất giới hạn** (ví dụ 16 lượt/phút) với các nút **Áp dụng và tiếp tục**, **Tự chỉnh…** và **Giữ nguyên, tiếp tục** (bấm sớm hơn giờ đó vẫn được, nhưng trang có thể chặn tiếp). n2a không bao giờ tự đổi giới hạn. Thẻ truyện ở Thư viện có nhãn "Đang dừng". Muốn lấy ngay vài chương: chọn chương trong danh sách rồi bấm **Tải nội dung** (hoặc **Tải chương này** trong khung chương); các chương này được tải trước mọi việc khác, kể cả khi truyện đang dừng. Bật hoặc tắt từng nguồn trong Cài đặt, mục "Nguồn truyện"; ở đó cũng đặt **giới hạn tải** của nguồn (mỗi IP tối đa bao nhiêu lượt mỗi giây, phút, giờ; mặc định 5 lượt/giây) và bật **Dùng proxy**. Với metruyenchu.com.vn: chương mới nhất của mỗi truyện luôn bị khoá (trang đòi mã), nên truyện đang ra chậm một chương và truyện đã hoàn thành có thể thiếu chương kết; có truyện có nhiều chương rỗng trên trang, các chương đó hiện lỗi tải "Trang không có nội dung chương.".
- **Proxy (tuỳ chọn):** truyện dài mà trang chặn theo IP thì có thể cho nguồn đi qua danh sách proxy của bạn. Dán proxy vào **Cài đặt > Proxy** (hoặc nạp file `.txt`, hoặc sửa thẳng `proxies.txt` trong thư mục cấu hình, `%APPDATA%\n2a` trên Windows), mỗi dòng một proxy, ví dụ `1.2.3.4:8000`, `http://ten:matkhau@1.2.3.4:8000`, `socks5://1.2.3.4:1080`; tối đa 500 dòng. n2a kiểm từng proxy (còn chạy không, IP ra là gì) rồi dùng theo một trong ba cách: **Cố định một proxy**, **Lần lượt** (mỗi nguồn bám một proxy, bị chặn thì sang proxy kế; bạn gán được nguồn cho từng dòng) hoặc **Mỗi lượt gọi** (mặc định, mỗi lượt một proxy kế tiếp). Với nguồn đã bật Dùng proxy, ba công tắc ở **Cài đặt > Proxy** chọn việc nào đi qua proxy: Discover, tải mục lục, tải chương (mặc định chỉ tải chương, hai việc kia gọi thẳng từ máy bạn cho nhanh). Việc đã bật thì không bao giờ gọi thẳng từ máy bạn; hết proxy dùng được thì nguồn dừng và báo. Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung; mật khẩu proxy không hiện trong app, log hay file xuất. n2a không tự đi tìm proxy.
- **Kiểm tra chương mới và đồng bộ:** với truyện lưu từ nguồn, màn hình truyện có nút **Kiểm tra chương mới** (nếu bật "Tự kiểm mỗi ngày", n2a tự kiểm mỗi ngày một lần, khi mở app lần đầu trong ngày; lần tự kiểm chỉ đọc phần cuối mục lục, nên muốn thấy chương cũ bị gỡ hay đổi tên thì bấm kiểm tra bằng tay. Nếu trang chặn giữa chừng, Thư viện hiện thông báo dừng của nguồn kèm số truyện chưa kiểm). Chương mới hiện nhãn "+N mới" ở thư viện; chương trước đây bị khoá mà nay miễn phí sẽ được tải; chương bị gỡ khỏi nguồn hiện "Không còn ở nguồn" nhưng vẫn giữ lại. Bật "Tự tạo audio chương mới" để chương mới tự vào hàng chờ (tối đa 50 chương mỗi lần). **Đồng bộ nội dung** (tất cả chương hoặc một khoảng) tải lại chương từ nguồn: chương bạn chưa sửa được cập nhật (audio cũ thành "lệch"), chương bạn đã sửa mà nguồn cũng đổi hiện nhãn **Khác nguồn** và không bị ghi đè; mở chương rồi chọn "Dùng bản từ nguồn" hoặc "Giữ bản của tôi". Nên đồng bộ trước khi sửa tay các chương đã tải từ bản cũ của n2a, vì n2a chưa biết bản nguồn của chúng.
- **Làm sạch văn bản:** nút **Làm sạch** ở màn hình truyện (kèm số chỗ cần xem) mở danh sách các chỗ nghi là chữ bị che (ví dụ "th* d*c"), chữ có thể hỏng hoặc watermark của trang nguồn. Watermark đã biết bị cắt và chữ che đoán chắc chắn được sửa tự động; chỗ còn lại bạn nhập chữ đúng rồi chọn phạm vi: chỉ chỗ này, cả truyện hoặc cả nguồn. Quy tắc dùng chung đặt ở **Cài đặt > Chuẩn hoá văn bản**: năm công tắc mặc định cho mọi truyện (cắt watermark, sửa chữ bị che, bỏ dòng chỉ có "...", nối dòng sau dấu ":", nối dòng bị ngắt giữa câu) và quy tắc ở cấp Chung, theo nguồn hoặc theo giọng đọc; trước khi lưu, app hỏi lại và cho biết bao nhiêu truyện chịu ảnh hưởng. Mọi truyện kế thừa cấu hình này theo thứ tự Chung → Nguồn → Giọng đọc → Truyện (cấp sau thắng). Tab **Quy tắc** trong hộp Làm sạch của một truyện cho đặt từng công tắc là "Theo chung", "Bật" hoặc "Tắt", thêm quy tắc riêng của truyện, và với mỗi quy tắc kế thừa (ghi rõ đến từ cấp nào) thì **Ghi đè** (chỉ với "thay từ") hoặc **Tắt** cho riêng truyện đó; quy tắc đã tắt hiện ở "Đã tắt cho truyện này" để bật lại. Đổi cấu hình chỉ làm "lệch" những chương có bản đọc thật sự đổi; đổi lại như cũ thì audio cũ khớp trở lại. Chỉ bản gửi đi đọc bị đổi, file văn bản gốc không bao giờ bị sửa. Sau khi nâng cấp lên bản có tính năng này, chương nào có watermark hoặc chữ che bị sửa sẽ hiện audio cũ là "lệch"; bấm **Tạo lại audio** trong hộp Làm sạch để làm lại, chương không bị đổi chữ giữ nguyên audio.
- **AI đề xuất quy tắc:** tab **AI đề xuất** trong hộp Làm sạch. Bấm **Tìm đề xuất**: app quét các chương trên máy, gom tên và từ nước ngoài, viết tắt, ký hiệu, chữ che, dòng lặp ở nhiều chương, rồi hỏi bạn trước khi gửi ("Gửi N cụm kèm câu trích tới … trong K lượt gọi?"). Chỉ các cụm, tối đa 3 câu trích quanh mỗi cụm, tên truyện và (tối đa 100) cách đọc đã có của truyện được gửi tới provider văn bản bạn chọn trong Cài đặt ("Dùng cho văn bản"), không gửi cả chương. AI đề xuất cách đọc ("Arthur" → "A-thơ"), sửa chữ hoặc cắt; bạn sửa chữ thay, bỏ chọn mục không muốn rồi bấm **Thêm N quy tắc**, các mục thành quy tắc riêng của truyện. Mục AI không chắc không được chọn sẵn. **Bỏ qua mục đã chọn** để không bị đề xuất lại. Kết quả lưu sau mỗi lượt gọi, nên đóng hộp thoại hay bấm Huỷ không mất phần đã trả lời. Lưu ý: phụ đề `.srt` cũng ghi theo chữ đã thay.
- **Hàng chờ:** chương mới vào hàng chờ và được làm lần lượt; có thể tạm dừng, tiếp tục, làm lại một chương.
- **Tạo audio theo khoảng chương:** ở màn hình truyện nhập "Từ chương … đến …" rồi bấm **Tạo audio**; chương đã có audio đúng được bỏ qua. Giữ Shift khi tích ô chương để chọn liền một dải.
- **Nghe truyện:** n2a không có trình phát riêng. Ở màn hình truyện, bấm **Mở thư mục audio** để mở thư mục `out/` rồi mở các file `.mp3` (tên `00001 - <tiêu đề>.mp3`…) bằng trình phát bạn thích (VLC, MPC-HC…). Phụ đề `.srt` cùng tên nằm cạnh nên trình phát tự nạp.
- **Giữ cache giọng:** giọng đã đọc được giữ lại sau khi render (mặc định 48 giờ kể từ lần cuối dùng) để render lại (ví dụ khi file trong `out/` bị mất) mà không phải đọc lại. Chỉnh số giờ (0 = không giữ) hoặc dọn tay trong Cài đặt.
- **Provider:** thêm gateway đọc, tạo ảnh hoặc tạo văn bản trong Cài đặt; xuất và nhập cài đặt (không kèm khoá API).
- **Khoảng nghỉ:** Cài đặt, hàng của một provider đọc, nút **Khoảng nghỉ**: chọn rút ngắn các chỗ im quá dài (ba mức: hết câu, hết đoạn, ngắt cảnh; Edge mặc định 0,45 / 0,65 / 1,2 giây) hoặc giữ nguyên như provider đọc. Áp dụng cho chương tạo từ lúc lưu; audio đã có giữ nguyên, muốn đổi thì tạo lại chương (không phải đọc lại từ provider nếu cache giọng còn).
- **Log vận hành:** app ghi hoạt động và lỗi vào `n2a.log`, chỉ lưu trên máy bạn (Windows: `%APPDATA%\n2a\logs`, tối đa khoảng 10 MB). Mở bằng menu **Trợ giúp > Mở thư mục log** hoặc trong Cài đặt, mục "Hỗ trợ". Log không chứa key API hay nội dung truyện, nhưng có thể có tên truyện và đường dẫn thư mục; hãy xem qua trước khi gửi cho người khác. Khi giao diện gặp lỗi, app hiện màn báo lỗi với nút "Tải lại" và "Mở thư mục log" thay cho cửa sổ trống.

**Khay hệ thống.** Đóng cửa sổ thì n2a ẩn xuống khay: hàng chờ vẫn chạy. Cài đặt → Cài đặt chung: tắt "Thu nhỏ xuống khay khi đóng cửa sổ" thì đóng cửa sổ là thoát hẳn; bật "Khởi động n2a khi mở máy" thì n2a tự chạy ở khay khi đăng nhập Windows (bản portable: dời thư mục thì phải bật lại). Bấm phải vào biểu tượng khay: Mở n2a · Tạm dừng/Tiếp tục hàng chờ · Thoát. **Thoát** dừng sạch (chương đang làm quay về hàng chờ, lần sau làm tiếp từ cache). Tắt máy hoặc đăng xuất cũng dừng sạch. Chỉ chạy được một bản n2a; mở lần hai thì hiện cửa sổ đang chạy.

**Windows Defender / SmartScreen.** Bộ cài chưa được ký số nên SmartScreen có thể cảnh báo: "More info → Run anyway". Nếu Windows Defender báo nhầm, thêm ngoại lệ cho thư mục cài đặt: Windows Security → Virus & threat protection → Manage settings → Exclusions → thêm `%LOCALAPPDATA%\Programs\n2a`.

## Gỡ cài đặt

Settings → Apps → n2a. Trình gỡ **không bao giờ** xoá thư mục thư viện; nó chỉ hỏi có xoá cấu hình (`%APPDATA%\n2a`) hay không.

## Phát triển

Cần Node 24 (xem `.nvmrc`).

```bash
npm ci                         # cần mạng: tải ffmpeg
npm run check                  # kiểm tra kiểu, test, build app, build công cụ e2e, smoke
npm run test:network           # test gọi dịch vụ thật (edge; gateway tương thích OpenAI khi có N2A_OAI_BASE_URL, tùy chọn N2A_OAI_KEY, N2A_OAI_MODEL, N2A_OAI_VOICE)
npm run build:app && npx electron .     # mở cửa sổ ứng dụng
npm run dev:app                          # chạy chế độ dev
```

Test e2e với Electron thật (cần màn hình, trên Linux dùng `xvfb-run -a`; `N2A_PROVIDER=fake` do script đặt):

```bash
npm run build:app && npm run build:e2e-tools
npm run test:e2e:app           # luồng chính và lỗi worker
npm run test:e2e:flows         # cache, xuất/nhập cài đặt, hộp thoại truyện, khoảng chương
npm run test:e2e:packaged      # bản đóng gói (--dir)
```

Dựng bộ cài Windows: trên Windows `npm run package:installer` (ra `dist/installer/`). Số phiên bản = `major.minor` trong `package.json` + `N2A_BUILD_NUMBER` (số lần chạy CI); `N2A_COMMIT` là commit; `N2A_VERSION` ghi đè cả số phiên bản. CI và cách phát hành: [docs/ci-installer.md](docs/ci-installer.md).

Tài liệu: [nghiệp vụ](docs/nghiep-vu.md) · [thiết kế hệ thống](docs/thiet-ke-he-thong.md) · [roadmap](docs/ROADMAP.md).
