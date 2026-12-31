# Proxy cho nguồn truyện: đổi IP và quản lý pool

> 2026-12-31. Chờ người dùng duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.
> Làm **sau** [Điều khiển việc tải truyện](2026-12-31-dieu-khien-tai-truyen-design.md) (nhánh `dieu-khien-tai-truyen`). Tài liệu đó quyết định khi nào dừng và tiếp tục; tài liệu này chỉ quyết định mỗi lượt gọi đi qua IP nào. Bắt đầu khi nhánh đó đã vào `main`, và dùng lại dấu dừng nguồn, bảng thử lại, dòng trạng thái và nút Tiếp tục của nó, không làm lại ở đây.

## Vì sao

Người dùng muốn lưu một truyện rồi để n2a tự tải hết. Các trang giới hạn lượt gọi theo IP nên việc tải bị ngắt: truyenhh.com chặn (429) sau khoảng 20 chương, rồi bắt chờ 1, 2, 4, hơn 8 phút. xtruyen.vn từng chặn hẳn (403) IP nhà của người dùng.

## Phạm vi

**Mục tiêu**

- Nguồn được bật proxy thì mọi lượt gọi của n2a tới nguồn đó đi qua proxy, đổi IP sau 15 lượt.
- n2a ước lượng giới hạn của từng trang từ lịch sử gọi: chậm lại trước khi bị chặn, và không bắt IP nghỉ khi trang còn chịu được.
- IP bị 429 thì nghỉ, lượt gọi đó làm lại bằng IP khác.
- Người dùng tự nạp danh sách proxy, bằng tay hoặc nhờ agent soạn. n2a kiểm và quản lý các proxy đó.

**Giữ nguyên:** mỗi trang một lượt một lúc, cách nhau ít nhất 1 giây **dù đổi IP**; user-agent `n2a/<phiên bản>`; `robots.txt`; không vượt chương khoá.

**Không làm:** tự thu thập proxy từ các trang danh sách (người dùng quyết định 2026-12-31, có thể làm sau); proxy cho TTS, AI, cập nhật app; giải CAPTCHA; giả trình duyệt; tự đổi IP để thử lại khi bị 401/403; API đổi IP riêng của từng nhà bán; SOCKS4 (thư viện không hỗ trợ).

**Hỏng nếu:** nguồn đang bật proxy mà n2a gọi thẳng bằng IP nhà; tắt kiểm tra chứng chỉ; mật khẩu proxy lọt ra giao diện, log hay file xuất; lưu trang lỗi của proxy thành nội dung chương; pool cạn mà màn hình đứng im không nói gì.

## Hướng đã chọn

| Hướng | Đánh đổi | |
|---|---|---|
| **A. n2a tự quản lý pool** | Đặt được mốc đổi IP, biết IP nào đang bị chặn, dùng được mọi loại proxy. Nhiều việc hơn | **Chọn** |
| B. Một cổng tự xoay của nhà cung cấp | Ít code, nhưng không đặt được mốc và phải trả phí | Vẫn dùng được trong A qua `{session}` |
| C. Không proxy, chỉ tải chậm | Miễn phí, nhưng truyện dài rất lâu | |

Danh sách nạp vào có thể là proxy miễn phí hoặc trả phí; pool xử lý như nhau.

## Khảo sát nguồn proxy (2026-12-31)

Thử bằng yêu cầu HTTPS tới trang kiểm tra IP của Cloudflare, không gọi trang truyện.

Giữ lại để tham khảo khi soạn danh sách; app không gọi các trang này.

| Nguồn | Cách lấy | Đo được | Nên dùng? |
|---|---|---|---|
| ProxyScrape, Việt Nam | API công khai, không cần key, danh sách mới mỗi phút | 40 proxy, khoảng 10 sống, nhưng chỉ **7 IP thật** vì nhiều proxy ra chung một IP | Có |
| ProxyScrape, mọi nước | Cùng API, khoảng 1.500 proxy | Mẫu 110 cái ghi "hỗ trợ HTTPS": 26 sống (24%), 9 cái dưới 3 giây. Mẫu 40 cái không ghi: 3 sống | Có, để có thêm IP |
| FineProxy | File JSON công khai, 1.000 dòng | Chỉ 1 proxy Việt Nam, đã chết. Mẫu 60 cái mọi nước: 0 sống | Không |
| GoLogin | HTML của trang không chứa địa chỉ IP nào | | Không |

- 5 proxy trong mẫu trả về chứng chỉ hết hạn thay cho chứng chỉ của trang đích, tức là có thể chúng chen vào giữa kết nối. `undici` đã từ chối cả 5. Vì vậy không bao giờ tắt kiểm tra chứng chỉ.
- Đây là một lần đo; danh sách thay đổi từng phút. **Chưa thử với truyenhh.com.**

## Kiến trúc

```
Tải truyện, kiểm tra, Discover, ảnh bìa
                │
                ▼
PoliteClient: hàng chờ theo trang, cách 1 giây, robots.txt
                │ nguồn này có bật proxy?
        không ──┴── có
          │          │ mượn IP
          ▼          ▼
     gọi thẳng   ProxyPool ◄── proxies.txt ◄── người dùng hoặc agent
                     │  ▲
                     │  └─ kiểm: sống? IP ra là gì?
                     ▼
              proxy ══ HTTPS ══► trang truyện
```

| Phần | Việc |
|---|---|
| `src/core/proxy/parse.ts` | Đọc và kiểm tra dòng proxy, thay `{session}`, che mật khẩu |
| `src/core/proxy/store.ts` | Đọc và ghi `proxies.txt` |
| `src/core/proxy/check.ts` | Thử một proxy, trả IP ra, nước, độ trễ |
| `src/core/proxy/pool.ts` | Trạng thái, chọn IP, đếm lượt, cho nghỉ. Đồng hồ và mạng truyền vào để test |
| `src/core/proxy/transport.ts` | `fetch` qua `undici.ProxyAgent` (HTTP và SOCKS5) |
| `src/core/sources/http.ts` | Mượn IP trước mỗi lượt gọi, báo kết quả sau đó |

`undici` thành dependency chính. Lượt qua proxy dùng `fetch` của chính `undici`, vì `fetch` có sẵn của Node có thể không khớp phiên bản với `ProxyAgent`. Lượt gọi thẳng vẫn dùng `fetch` có sẵn, chỉ khác là theo nhịp ở mục Nhịp tải.

## Proxy trong một lượt gọi

n2a mở đường ống qua proxy (`CONNECT truyenhh.com:443`), rồi thiết lập TLS thẳng với trang trong đường ống đó. Proxy thấy IP nhà và tên trang, không đọc hay sửa được nội dung, và không chèn được IP nhà vào yêu cầu. Ngược lại, 429 hay 403 nhận được qua đường ống chắc chắn là của trang. Proxy từ chối mở đường ống (kể cả bằng mã 403) là lỗi kết nối của proxy.

```ts
const lease = await pool.acquire(host, { signal, priority });
try {
  const res = await undiciFetch(url, { dispatcher: lease.dispatcher, redirect: "manual", headers, signal });
  lease.report({ status: res.status, retryAfter });   // 200, 404, 429, 403…
} catch (e) {
  lease.report({ failed: e });                        // proxy chết, quá giờ, sai chứng chỉ
}
```

Thứ tự một lượt gọi:

1. Chờ tới lượt trong hàng chờ của trang và đủ 1 giây từ lượt trước.
2. Mượn IP. Phải chờ IP thì trả lại lượt, chờ xong mới xếp hàng lại, để tìm kiếm không kẹt sau việc nền. Trạng thái chờ đi cùng đường với "đang chờ thử lại" của tài liệu kia, và nút Dừng cắt được nó. IP đang dùng cho trang này chưa đủ 15 lượt liên tiếp và còn hạn mức thì dùng tiếp; không thì đổi sang IP còn nhiều hạn mức nhất (xem Phán đoán giới hạn).
3. Gọi trang. Mỗi lượt, kể cả `robots.txt` và bước chuyển hướng, tính 1 vào bộ đếm. `robots.txt` vẫn nhớ theo trang, không tải lại khi đổi IP.
4. Xử lý theo bảng dưới.

Mỗi lượt gọi mang theo mã nguồn để biết có dùng proxy không. Hàng chờ, bộ đếm và giờ nghỉ tính theo tên miền thật sự được gọi, nên ảnh bìa ở tên miền khác có bộ đếm riêng.

| Kết quả | IP | Lượt gọi |
|---|---|---|
| 2xx, 3xx, 404 | Giữ, tăng bộ đếm | Trả kết quả như hiện nay |
| 429 | Nghỉ với trang này đúng `Retry-After` (không có thì 10 phút); hết nghỉ thì hạn mức bắt đầu từ 0 | Làm lại bằng IP khác, cùng địa chỉ |
| Không kết nối được, quá giờ, sai chứng chỉ | Lần đầu: nhường IP khác. Hai lần liên tiếp: loại 30 phút, với mọi trang | Làm lại bằng IP khác |
| 5xx | Giữ | Thử lại 2 lần như tài liệu kia, vẫn IP đó; không tính vào giới hạn 5 IP |
| 401/403, đòi đăng nhập | Không dùng lại cho trang này trong 24 giờ | **Dừng nguồn và báo.** Người dùng bấm Tiếp tục thì chạy bằng IP khác |

- Một lượt gọi thử tối đa **5 IP** *(quyết định của Claude)*. Hết 5 mà toàn 429 thì báo giới hạn lượt tải; còn lại báo "Không proxy nào kết nối được tới <trang>". Cả hai đều dừng nguồn theo tài liệu kia.
- Các lần đổi IP thay cho 2 lần thử lại của tài liệu kia với 429 và lỗi mạng: 429 luôn đổi IP, dù trang bắt chờ bao lâu. Nguồn không bật proxy vẫn theo đúng bảng của tài liệu kia.
- Giới hạn thời gian: 10 giây để nối qua proxy, 30 giây cho cả lượt.

## Quản lý pool

### Vòng đời một proxy

```
           kiểm đạt              được chọn
  mới ───────────────► sẵn sàng ◄──────────► đang dùng
   │                      ▲    15 lượt hoặc   │     │
   │ kiểm hỏng            │    hết hạn mức    │429  │ hỏng 2 lần
   ▼                      │                   ▼     ▼
  loại 30 phút            └── hết giờ nghỉ ── nghỉ  loại 30 phút
```

- **Tính theo IP ra, không theo địa chỉ proxy.** Nhiều proxy ra chung một IP; đếm riêng từng proxy thì trang vẫn thấy một IP gọi 30–45 lượt.
- **Hạn mức, "đang dùng" và "nghỉ" tính riêng từng trang.** IP bị truyenhh.com chặn vẫn dùng được cho webnovel.vn. "Loại" thì áp dụng cho mọi trang.
- **Nghỉ chỉ xảy ra khi bị 429.** Đủ 15 lượt thì nhường IP khác và hồi hạn mức dần, không bị khoá.

### Danh sách proxy

Một file chữ `proxies.txt` trong thư mục cấu hình của n2a (Windows: `%APPDATA%\n2a`), mỗi dòng một proxy *(quyết định của Claude: file chữ để cả người dùng lẫn agent đều sửa được)*:

```
# dòng bắt đầu bằng # là ghi chú
http://user:pass@1.2.3.4:8000
socks5://1.2.3.4:1080
1.2.3.4:8080
http://user-session-{session}:pass@gate.example.com:7000
```

- **Ba cách nạp:** dán vào Cài đặt; chọn file `.txt` để thêm vào; hoặc sửa thẳng `proxies.txt`, bằng tay hay nhờ agent. n2a đọc lại file khi nó thay đổi, không cần mở lại app.
- Dòng không ghi giao thức được hiểu là `http`. Dòng sai hoặc SOCKS4 bị bỏ qua và được liệt kê kèm số dòng. Dòng trùng chỉ tính một. Tối đa 500 proxy.
- Khi thêm hay xoá trong app, các dòng khác và ghi chú trong file giữ nguyên.
- Dòng có `{session}` là cổng của dịch vụ trả phí: đủ 15 lượt hoặc gặp 429 thì n2a thay bằng mã ngẫu nhiên mới (8 chữ và số) để lấy IP khác. Dòng này luôn sẵn sàng, không có "nghỉ". Mỗi mã được coi là một IP; chỉ kiểm khi nạp hoặc bấm Kiểm tra, không kiểm từng mã. Giới hạn 5 IP mỗi lượt gọi vẫn áp dụng.
- Sai tài khoản (407): báo ở dòng đó trong Cài đặt, không thử lại đến khi dòng đó được sửa.

### Kiểm proxy

- **Khi nào:** khi danh sách thay đổi; lần đầu có nguồn cần proxy sau khi mở app; khi hết 30 phút bị loại; khi bấm Kiểm tra.
- **Cách kiểm:** 20 cái một lúc, mỗi cái tối đa 8 giây, gọi `https://www.cloudflare.com/cdn-cgi/trace`. Đạt khi chứng chỉ đúng, có IP ra và IP đó khác IP nhà. Có IP đầu tiên là bắt đầu tải ngay, không chờ kiểm hết.
- Kiểm hỏng thì vẫn nằm trong danh sách, ghi "không kết nối được", và bị loại 30 phút. n2a không tự xoá dòng nào; người dùng có nút **Xoá proxy hỏng**.
- Kiểm proxy đi thẳng tới trang kiểm tra IP, không gọi trang truyện. Kết quả kiểm nằm trong bộ nhớ, mở lại app thì kiểm lại *(quyết định của Claude)*.

### Phán đoán giới hạn từ lịch sử

Với mỗi trang, n2a giữ hai số ước lượng, dùng chung cho mọi IP của trang đó:

- **Sức chứa:** số lượt một IP đã nghỉ đủ được gọi liền một mạch. Ban đầu 15.
- **Tốc độ hồi:** số lượt một IP được trả lại mỗi phút. Ban đầu 1,5 (15 lượt mỗi 10 phút).

Mỗi IP có một **hạn mức**: gọi một lượt thì trừ 1, thời gian trôi thì cộng theo tốc độ hồi, không quá sức chứa. Mốc 15 lượt trong Cài đặt chỉ quyết định lúc đổi IP, không khoá IP.

| Lịch sử cho thấy | n2a điều chỉnh |
|---|---|
| 60 lượt liền không bị 429, và trong đó có lúc phải chờ hạn mức | Tốc độ hồi × 1,25 |
| Từ 2 IP khác nhau bị 429 trong 30 phút | Tốc độ hồi × 0,8, hạn mức mọi IP giảm nửa. Nhớ mức vừa hỏng, 2 giờ không tăng tới 95% mức đó. Tối đa một lần giảm mỗi 15 phút |
| Các IP bị 429 đều vừa đầy hạn mức khi bắt đầu mạch gọi | Giảm sức chứa xuống 80% số lượt đã gọi được, thay vì giảm tốc độ hồi |
| Chỉ một IP bị 429 | Chỉ IP đó nghỉ. Có thể người khác đang dùng chung IP, không phải giới hạn của trang |

- **Chọn IP:** không trong giờ nghỉ, còn hạn mức nhiều nhất, rồi tới độ trễ thấp.
- **Mọi IP hết hạn mức:** tải chậm lại, chờ vài giây đến vài chục giây cho lượt kế tiếp. Không dừng, không báo lỗi.
- Tốc độ hồi không xuống dưới 0,2 lượt mỗi phút. Khoảng cách 1 giây giữa hai lượt không bao giờ giảm.
- Lịch sử (thời điểm gọi, mã HTTP, theo trang và IP ra, giữ 24 giờ) và hai số ước lượng lưu ở `rate-history.json` trong thư mục cấu hình, để mở lại app không học từ đầu. Hai số ước lượng quá 7 ngày không dùng thì về mặc định.
- Các hệ số trên là quyết định của Claude, chọn bằng mô phỏng.

### Nhịp tải theo từng nguồn

Người dùng muốn nhịp tải của mỗi nguồn đi theo giới hạn đã ước lượng (2026-12-31).

    nhịp bền = 60 giây ÷ (số IP dùng được × tốc độ hồi), không dưới 1 giây

- Tổng hạn mức còn trên một nửa: cách nhau 1 giây, nên việc ngắn vẫn nhanh. Dưới một nửa: chuyển sang nhịp bền, để tải đều thay vì chạy nhanh rồi đứng chờ.
- Nhịp tính lại sau mỗi lượt gọi, nên tự đổi khi có IP chết, có IP mới hay ước lượng thay đổi. Mỗi trang một nhịp riêng.
- **Nguồn không dùng proxy cũng theo nhịp này**, coi IP nhà là một IP duy nhất, với hai khác biệt: chưa từng bị 429 thì không giới hạn gì (giữ 1 giây như hiện nay); và chỉ cần IP nhà bị 429 là điều chỉnh. Lần 429 đầu tiên đặt sức chứa bằng 80% số lượt vừa gọi được và tốc độ hồi 1,5. Việc dừng hay thử lại sau 429 vẫn theo tài liệu điều khiển việc tải.
- Ước lượng của IP nhà và của proxy lưu riêng, vì trang có thể đối xử khác nhau.
- **Người dùng chỉnh được** *(quyết định của Claude)*: mỗi nguồn chọn **Tự động** (mặc định) hoặc **Cố định** N giây, từ 1 đến 300. Cố định thì không dùng nhịp bền và không chờ hạn mức, nhưng 429 vẫn xử lý như thường và lịch sử vẫn được ghi.
- Tìm kiếm, đề xuất và xem truyện luôn dùng 1 giây, trừ vào hạn mức như mọi lượt khác, để màn hình không chậm theo việc tải nền.

**Mô phỏng** 3.000 lượt gọi, 1,3 giây mỗi lượt, trang giả cho một IP 20 lượt liền rồi hồi dần. So với cách cũ (nghỉ cứng 10 phút sau 15 lượt):

| Trang cho mỗi IP hồi | 15 IP, nghỉ cứng | 15 IP, tự học | 7 IP, nghỉ cứng | 7 IP, tự học |
|---|---|---|---|---|
| 0,5 lượt/phút | 368 phút | 367 phút | 825 phút | 825 phút |
| 1 lượt/phút | 202 phút | 184 phút | 451 phút | 413 phút |
| 2 lượt/phút | 136 phút | 95 phút | 290 phút | 213 phút |
| 3 lượt/phút | 136 phút | 67 phút | 290 phút | 177 phút |

Mô phỏng chưa có phần nhịp bền; phần này chỉ dàn đều thời gian chờ nên tổng thời gian gần như không đổi. Không cách nào nhanh hơn 65 phút vì vẫn cách nhau ít nhất 1 giây. Đổi lại, tự học dò giới hạn nên đôi khi chạm 429 ở trang dễ tính (60 lần trong 3.000 lượt ở dòng 2 lượt/phút, 15 IP). Giới hạn thật của truyenhh.com chưa biết; mô phỏng chỉ so hai cách với nhau.

### Khi không còn IP

| Tình huống | n2a làm gì |
|---|---|
| Đang kiểm danh sách | Chờ, hiện "Đang kiểm proxy…" |
| Mọi IP hết hạn mức | Tải chậm lại, hiện "Đang giãn nhịp" |
| Mọi IP đang nghỉ vì 429, có cái xong trong 10 phút tới | Việc nền chờ, hiện "Chờ IP đến 10:52"; không giữ hàng chờ của trang |
| Lâu hơn, hoặc không proxy nào sống | Dừng nguồn, nêu lý do và giờ nên thử lại nếu biết; nhắc nạp thêm proxy |
| Danh sách trống | Dừng nguồn, báo "Chưa có proxy nào" |
| Tìm kiếm, đề xuất, xem truyện mà phải chờ hơn 10 giây | Báo ngay, không để màn hình treo |

Không bao giờ tự quay về IP nhà. Muốn vậy, người dùng tắt proxy của nguồn đó.

## Màn hình

Cài đặt, mục mới **Proxy cho nguồn truyện**:

```
Nguồn                Proxy   Nhịp tải           Ước lượng hiện tại
truyenhh.com          [x]    [Tự động ▾]        2,7 giây/lượt · 15 IP
metruyenchu.com.vn    [ ]    [Tự động ▾]        1 giây/lượt · chưa thấy giới hạn
webnovel.vn           [ ]    [Cố định ▾] [2] giây
                                                [Học lại từ đầu]
Đổi IP sau [15] lượt

Danh sách proxy                      24 sẵn sàng · 3 nghỉ · 11 hỏng
  http://user:•••@1.2.3.4:8000     sống · VN · 0,4 giây      [Xoá]
  socks5://5.6.7.8:1080            không kết nối được        [Xoá]
  [ Dán proxy, mỗi dòng một cái ]                            [Thêm]
  [Nạp từ file .txt] [Mở thư mục] [Kiểm tra] [Xoá proxy hỏng]

Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.
```

- Mặc định: proxy tắt ở mọi nguồn. Mốc đổi IP nhận 1–100.
- **Kiểm tra** kiểm lại cả danh sách. Không gọi trang truyện.
- Màn hình truyện dùng dòng trạng thái của tài liệu kia, thêm "Đang kiểm proxy…" và "Chờ IP đến…".
- Tắt hay bật proxy của một nguồn có hiệu lực từ lượt gọi kế tiếp.

## Dữ liệu

- Danh sách proxy ở `proxies.txt`. `config.json` chỉ thêm `sourceProxy.rotateAfter`, `sources.<id>.proxy` và `sources.<id>.gapSeconds` (không có là Tự động). Không đổi schema thư viện.
- Mật khẩu proxy nằm dạng chữ trong `proxies.txt`, như key của provider trong `config.json` hiện nay. Giao diện chỉ nhận bản đã che. File xuất cài đặt giữ nguyên định dạng, không mang theo cài đặt proxy nào.
- `rate-history.json`: lịch sử gọi và ước lượng giới hạn theo trang. Hỏng hay thiếu thì học lại từ đầu.
- Log ghi: IP ra, nước, mã HTTP, lý do đổi IP, kết quả mỗi đợt kiểm. Không ghi tài khoản hay mật khẩu.
- Ảnh bìa của nguồn bật proxy cũng đi qua proxy, kể cả khi nằm ở tên miền khác. Nút mở trang nguồn dùng trình duyệt nên vẫn là IP nhà.

## Kiểm thử

- Pool với đồng hồ giả: đổi sau 15 lượt, hai proxy chung IP ra đếm chung, từng dòng của bảng phán đoán, hết hạn mức thì chậm lại chứ không dừng, nhịp bền theo số IP và tốc độ hồi, nhịp cố định, nguồn gọi thẳng chưa từng 429 giữ 1 giây, nhớ ước lượng qua lần mở app, nghỉ theo từng trang, `Retry-After`, loại sau 2 lần hỏng, thứ tự chọn, pool cạn, `{session}`.
- Danh sách: các dạng dòng, dòng sai, trùng, ghi chú được giữ, file đổi khi app đang chạy, file không có.
- Client: mỗi dòng của bảng kết quả; tối đa 5 IP; vẫn cách 1 giây khi đổi IP; **nguồn bật proxy không bao giờ gọi thẳng**, kể cả khi pool rỗng, ảnh bìa và `robots.txt`.
- Vận chuyển: proxy giả chạy tại máy cho HTTP và SOCKS5, có mật khẩu, 407, đứt giữa chừng, chứng chỉ sai bị từ chối.
- Mật khẩu không có trong API trả về giao diện, log, file xuất.
- E2e: máy chủ giả trả 429 sau 20 lượt theo từng IP ra; tải 60 chương qua các proxy giả thì xong, không chương nào `loi-tai`.
- Không test nào gọi proxy hay trang thật.
- **Mốc phải qua trước khi làm giao diện:** xong phần lõi (`src/core/proxy` và client) thì dừng, chạy tay một script dùng chính phần lõi đó, tải tối đa 60 chương truyenhh.com qua danh sách proxy người dùng nạp, không lưu nội dung, dừng ngay khi gặp 403. Chỉ chạy khi người dùng đồng ý. Không qua được thì báo lại và xét đổi loại proxy; phần giao diện chờ quyết định đó.

## Tài liệu cần sửa kèm

`docs/ROADMAP.md` (§3 và dòng "Tải dồn dập"), `docs/nghiep-vu.md` (BR-11), `docs/thiet-ke-he-thong.md`, `AGENTS.md`, và câu "vượt chặn bot, giả mạo để lách giới hạn của nguồn" ở mục Không làm của [spec định hướng](2026-12-13-dinh-huong-moi-design.md): đổi thành "Vượt khoá, giả mạo user-agent hay trình duyệt. Được đổi IP qua proxy khi người dùng bật cho nguồn đó."

## Để người làm tự quyết

Tên hàm và kiểu, cách `PoliteClient` biết lượt gọi thuộc nguồn nào, cách đóng kết nối cũ khi đổi IP, câu chữ chi tiết.

## Rủi ro

- **Trang có thể đã chặn sẵn IP miễn phí.** Khi đó 403 sẽ dừng nguồn thường xuyên và phải bấm Tiếp tục. Lần thử tay cho biết trước điều này.
- Trang có thể tính giới hạn theo cách khác mô hình này (ví dụ phạt dài dần, hay giới hạn cả ngày). Khi đó ước lượng kém chính xác, nhưng 429 vẫn được xử lý đúng.
- Proxy miễn phí có thể thuộc máy của người không biết mình đang cho dùng nhờ; chính ProxyScrape cảnh báo proxy có thể bị nhiễm.
- Proxy miễn phí chết nhanh và app không tự bổ sung, nên danh sách miễn phí phải được nạp lại thường xuyên.
- Với xtruyen.vn, trang có thể nhận ra bot chứ không chỉ IP; proxy có thể không đủ.
