# Giới hạn tải và proxy cho nguồn truyện

> 2026-12-31. Chờ người dùng duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.
> Làm **sau** [Điều khiển việc tải truyện](2026-12-31-dieu-khien-tai-truyen-design.md) (nhánh `dieu-khien-tai-truyen`). Tài liệu đó quyết định khi nào dừng và tiếp tục; tài liệu này quyết định gọi nhanh đến đâu, qua IP nào, và làm gì khi một IP bị chặn. Bắt đầu khi nhánh đó đã vào `main`, và dùng lại dấu dừng nguồn, bảng thử lại, dòng trạng thái và nút Tiếp tục của nó, không làm lại ở đây.

## Vì sao

Người dùng muốn lưu một truyện rồi để n2a tự tải hết. Các trang giới hạn lượt gọi theo IP nên việc tải bị ngắt: truyenhh.com chặn (429) sau khoảng 20 chương, rồi bắt chờ 1, 2, 4, hơn 8 phút. xtruyen.vn từng chặn hẳn (403) IP nhà của người dùng.

## Phạm vi

**Mục tiêu**

- Mỗi nguồn có **giới hạn tải** do người dùng đặt, theo giây, phút và giờ. n2a không bao giờ tự sửa giới hạn này.
- Nguồn được bật proxy thì mọi lượt gọi của n2a tới nguồn đó đi qua proxy; IP chạm giới hạn thì đổi sang IP khác.
- Khi một IP bị nguồn chặn (429 hoặc 403): **dừng nguồn**, báo IP nào bị chặn ở nguồn nào, đề xuất giới hạn mới. Người dùng quyết định xong thì tải tiếp bằng IP khác.
- Người dùng tự nạp danh sách proxy, bằng tay hoặc nhờ agent soạn. n2a kiểm và quản lý các proxy đó.

**Giữ nguyên:** mỗi trang một lượt một lúc, cách nhau ít nhất 1 giây **dù đổi IP**; user-agent `n2a/<phiên bản>`; `robots.txt`; không vượt chương khoá.

**Không làm:** tự thu thập proxy từ các trang danh sách (người dùng quyết định 2026-12-31, có thể làm sau); proxy cho TTS, AI, cập nhật app; giải CAPTCHA; giả trình duyệt; tự đổi IP để thử lại khi bị 401/403/429; tự học hay tự sửa giới hạn (người dùng quyết định 2026-12-31); API đổi IP riêng của từng nhà bán; SOCKS4 (thư viện không hỗ trợ).

**Hỏng nếu:** n2a tự đổi giới hạn, hoặc gọi tiếp sau khi IP bị chặn mà người dùng chưa quyết định; nguồn đang bật proxy mà n2a gọi thẳng bằng IP nhà; tắt kiểm tra chứng chỉ; mật khẩu proxy lọt ra giao diện, log hay file xuất; lưu trang lỗi của proxy thành nội dung chương; pool cạn mà màn hình đứng im không nói gì.

## Hướng đã chọn

| Hướng | Đánh đổi | |
|---|---|---|
| **A. n2a tự quản lý pool** | Đặt được mốc đổi IP, biết IP nào đang bị chặn, dùng được mọi loại proxy. Nhiều việc hơn | **Chọn** |
| B. Một cổng tự xoay của nhà cung cấp | Ít code, nhưng không đặt được mốc và phải trả phí | Vẫn dùng được trong A qua `{session}` |
| C. Không proxy, chỉ tải chậm | Miễn phí, nhưng truyện dài rất lâu | |

Danh sách nạp vào có thể là proxy miễn phí hoặc trả phí; pool xử lý như nhau.

| Khi IP bị chặn | Đánh đổi | |
|---|---|---|
| **A. Dừng, đề xuất giới hạn mới, chờ người dùng** | Người dùng kiểm soát hoàn toàn, không đốt hết IP vì giới hạn đặt sai. Để máy tải qua đêm thì có thể sáng ra mới thấy đã dừng | **Người dùng chọn** |
| B. Tự đổi IP và tự học giới hạn | Không cần trông, nhưng thỉnh thoảng cố ý chạm 429 để dò | |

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
PoliteClient: hàng chờ, giới hạn tải của nguồn, robots.txt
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
| `src/core/proxy/pool.ts` | Trạng thái, chọn IP, đánh dấu IP bị chặn. Đồng hồ và mạng truyền vào để test |
| `src/core/proxy/transport.ts` | `fetch` qua `undici.ProxyAgent` (HTTP và SOCKS5) |
| `src/core/sources/http.ts` | Mượn IP trước mỗi lượt gọi, báo kết quả sau đó |

`undici` thành dependency chính. Lượt qua proxy dùng `fetch` của chính `undici`, vì `fetch` có sẵn của Node có thể không khớp phiên bản với `ProxyAgent`. Lượt gọi thẳng vẫn dùng `fetch` có sẵn, chỉ khác là theo giới hạn tải của nguồn.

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

1. Chờ tới lượt trong hàng chờ của trang và đủ **khoảng cách giây** từ lượt trước.
2. Mượn IP còn trong giới hạn phút và giờ (xem Chọn IP). Phải chờ thì trả lại lượt, chờ xong mới xếp hàng lại, để tìm kiếm không kẹt sau việc nền. Trạng thái chờ đi qua `onWait` của tài liệu kia, và nút Dừng cắt được nó.
3. Gọi trang. Mỗi lượt, kể cả `robots.txt` và bước chuyển hướng, được ghi vào lịch sử của IP đó. `robots.txt` vẫn nhớ theo trang, không tải lại khi đổi IP.
4. Xử lý theo bảng dưới.

Mỗi lượt gọi mang theo mã nguồn để biết giới hạn và có dùng proxy không. Hàng chờ và lịch sử tính theo tên miền thật sự được gọi, nên ảnh bìa ở tên miền khác được đếm riêng, với cùng giới hạn của nguồn.

| Kết quả | IP | Lượt gọi |
|---|---|---|
| 2xx, 3xx, 404 | Giữ, ghi lịch sử | Trả kết quả như hiện nay |
| **429** | Bị chặn ở trang này đến hết `Retry-After` (không có thì 10 phút) | **Dừng nguồn, báo và đề xuất.** Không thử lại |
| **401/403**, đòi đăng nhập | Bị chặn ở trang này 24 giờ | **Dừng nguồn, báo và đề xuất.** Không thử lại |
| Không kết nối được, quá giờ, sai chứng chỉ | Hai lần liên tiếp: loại 30 phút, với mọi trang | Tự làm lại bằng IP khác, vì đây là proxy hỏng chứ không phải bị chặn |
| 5xx | Giữ | Thử lại 2 lần như tài liệu kia, vẫn IP đó |

- Proxy hỏng thì một lượt gọi thử tối đa **5 IP** *(quyết định của Claude)*, rồi dừng nguồn và báo "Không proxy nào kết nối được tới <trang>".
- `robots.txt` cấm đường dẫn không phải IP bị chặn: dừng như tài liệu kia, không có đề xuất.
- **Nguồn không dùng proxy:** IP nhà theo cùng giới hạn. Khi bị 429 vẫn thử lại 2 lần theo tài liệu kia vì không có IP khác; hết cách mới dừng, và cũng kèm đề xuất.
- Giới hạn thời gian: 10 giây để nối qua proxy, 30 giây cho cả lượt.

## Giới hạn tải của mỗi nguồn

Ba giới hạn có hiệu lực cùng lúc, lưu trong cấu hình của nguồn. Người dùng viết "2 kiểu" nhưng kể giây, phút và giờ; làm cả ba.

| Giới hạn | Nghĩa | Tính cho | Nhận |
|---|---|---|---|
| Giây | Cách nhau ít nhất N giây | Cả nguồn, dù đổi IP | 1–300 |
| Phút | Tối đa N lượt trong 60 giây bất kỳ | Từng IP | 1–60, hoặc trống |
| Giờ | Tối đa N lượt trong 60 phút bất kỳ | Từng IP | 1–3.600, hoặc trống |

Giới hạn giây viết theo khoảng cách *(quyết định của Claude)*: n2a không gọi một trang quá 1 lượt mỗi giây, nên "N lượt mỗi giây" sẽ chỉ có một giá trị.

| Nguồn | Mặc định *(quyết định của Claude)* |
|---|---|
| truyenhh.com | 1 giây · 15 lượt/phút · 90 lượt/giờ |
| Nguồn khác | 1 giây, phút và giờ để trống, tức như hiện nay |

- Nguồn bật proxy phải có giới hạn phút hoặc giờ, nếu không sẽ không bao giờ đổi IP. Bật proxy khi cả hai đang trống thì n2a điền sẵn 15 lượt/phút và cho người dùng thấy trước khi lưu.
- Chỉ người dùng sửa giới hạn, trong Cài đặt hoặc qua thông báo IP bị chặn. Pool chỉ đọc.
- Đổi giới hạn có hiệu lực từ lượt gọi kế tiếp; lịch sử đã có được tính lại theo giới hạn mới.
- Chạm giới hạn **không phải lỗi**: đổi IP, hoặc chờ và hiện giờ tải tiếp. Chờ bao lâu cũng không dừng nguồn, vì đó là mức người dùng đặt.
- 15 IP × 90 lượt là 1.350 lượt mỗi giờ. Nếu không IP nào bị chặn, 3.000 chương mất khoảng 2 giờ. Mức 90 lượt/giờ của truyenhh.com chưa được kiểm chứng.

## Khi một IP bị chặn

```
IP bị 429/403
   │
   ├─ đánh dấu IP bị chặn ở nguồn này
   ├─ chương đang dở vẫn "chưa tải"
   ├─ tính đề xuất từ lịch sử của IP đó
   ├─ dừng nguồn (dấu dừng của tài liệu kia, kèm đề xuất)
   └─ thông báo trong app; cửa sổ đang ẩn thì thêm thông báo hệ thống
          │
          ▼ người dùng chọn
   [Áp dụng và tiếp tục]   lưu giới hạn đề xuất, tải tiếp bằng IP khác
   [Tự chỉnh…]             sửa ba ô ngay tại chỗ, lưu rồi tải tiếp
   [Giữ nguyên, tiếp tục]  không đổi giới hạn, tải tiếp bằng IP khác
```

```
⚠ truyenhh.com đã chặn IP 1.2.3.4 (HTTP 429)
  IP này vừa gọi 20 lượt trong 1 phút, 20 lượt trong 1 giờ.
  Đề xuất: giảm giới hạn phút từ 25 xuống 16 lượt.
  Còn 14 IP dùng được.
  [Áp dụng và tiếp tục]  [Tự chỉnh…]  [Giữ nguyên, tiếp tục]
```

**Cách tính đề xuất** *(quyết định của Claude)*: gọi `m` và `h` là số lượt thành công của IP đó trong 60 giây và 60 phút trước khi bị chặn.

| Lịch sử | Đề xuất |
|---|---|
| Các lượt dồn trong phút cuối (`m` ≥ 80% `h`) | Giới hạn phút = 80% của `m` |
| Các lượt trải dài hơn | Giới hạn giờ = 80% của `h` |
| `h` dưới 4, hoặc trong 24 giờ qua có IP khác gọi nhiều hơn `h` lượt trong một giờ mà không bị chặn | **Giữ nguyên.** Có thể IP này đã bị trang chặn từ trước hoặc có người dùng chung |
| 403 | **Giữ nguyên**, nói rõ 403 thường do trang từ chối IP hoặc nhận ra bot, giảm tốc có thể không giúp |

- Đề xuất làm tròn xuống, ít nhất 1, và luôn thấp hơn giới hạn đang đặt. Không thấp hơn được nữa thì đề xuất tăng khoảng cách giây lên gấp đôi.
- Thông báo không tự mất khi sang ngày mới, khác với dấu dừng 429 của tài liệu kia. Nút **Tiếp tục** ở màn hình truyện và các nút tải khác tương đương "Giữ nguyên, tiếp tục".
- Nhiều truyện cùng nguồn chỉ có một thông báo. Nguồn khác vẫn tải bình thường.
- Không còn IP nào: ẩn chữ "bằng IP khác", hiện giờ IP sớm nhất được dùng lại và nhắc nạp thêm proxy.
- Tìm kiếm hay xem truyện mà gặp chặn: IP vẫn bị đánh dấu, thông báo và đề xuất hiện ngay tại màn hình đó, việc nền không bị dừng.

## Quản lý pool

### Vòng đời một proxy

```
           kiểm đạt               được chọn
  mới ───────────────► sẵn sàng ───────────► đang dùng
   │                      ▲  ▲                │  │  │
   │ kiểm hỏng            │  └─ chạm giới hạn ┘  │  │ hỏng 2 lần
   ▼                      │     (chờ có lượt)    │  ▼
  loại 30 phút            │                      │  loại 30 phút
                          └── hết giờ ── bị chặn ◄┘ 429/403
                                         (dừng nguồn, báo)
```

- **Tính theo IP ra, không theo địa chỉ proxy.** Nhiều proxy ra chung một IP; đếm riêng từng proxy thì trang vẫn thấy một IP gọi 30–45 lượt.
- **Lịch sử, "đang dùng" và "bị chặn" tính riêng từng trang.** IP bị truyenhh.com chặn vẫn dùng được cho webnovel.vn. "Loại" thì áp dụng cho mọi trang.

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
- Dòng có `{session}` là cổng của dịch vụ trả phí: chạm giới hạn, hoặc khi tiếp tục sau khi bị chặn, thì n2a thay bằng mã ngẫu nhiên mới (8 chữ và số) để lấy IP khác. Dòng này luôn sẵn sàng. Mỗi mã được coi là một IP; chỉ kiểm khi nạp hoặc bấm Kiểm tra, không kiểm từng mã.
- Sai tài khoản (407): báo ở dòng đó trong Cài đặt, không thử lại đến khi dòng đó được sửa.

### Kiểm proxy

- **Khi nào:** khi danh sách thay đổi; lần đầu có nguồn cần proxy sau khi mở app; khi hết 30 phút bị loại; khi bấm Kiểm tra.
- **Cách kiểm:** 20 cái một lúc, mỗi cái tối đa 8 giây, gọi `https://www.cloudflare.com/cdn-cgi/trace`. Đạt khi chứng chỉ đúng, có IP ra và IP đó khác IP nhà. Có IP đầu tiên là bắt đầu tải ngay, không chờ kiểm hết.
- Kiểm hỏng thì vẫn nằm trong danh sách, ghi "không kết nối được", và bị loại 30 phút. n2a không tự xoá dòng nào; người dùng có nút **Xoá proxy hỏng**.
- Kiểm proxy đi thẳng tới trang kiểm tra IP, không gọi trang truyện. Kết quả kiểm nằm trong bộ nhớ, mở lại app thì kiểm lại *(quyết định của Claude)*.

### Chọn IP

1. Dùng tiếp IP hiện tại đến khi nó chạm giới hạn phút hoặc giờ, hoặc bị chặn, hoặc hỏng.
2. Khi đổi: trong số còn trong giới hạn, lấy IP gọi ít nhất trong một giờ qua; bằng nhau thì lấy IP có độ trễ thấp.

Không còn mốc "15 lượt đổi một lần": giới hạn phút làm việc đó. Đặt 15 lượt/phút thì cứ 15 lượt đổi một IP.

Lịch sử (trang, IP ra, thời điểm, mã HTTP) lưu ở `source-history.json` trong thư mục cấu hình, giữ 24 giờ, cùng giờ hết chặn của từng IP. Nhờ vậy tắt mở app không làm n2a quên một IP đã gần chạm giới hạn giờ. File hỏng hay thiếu thì coi như chưa có lịch sử.

### Khi không còn IP

| Tình huống | n2a làm gì |
|---|---|
| Đang kiểm danh sách | Chờ, hiện "Đang kiểm proxy…" |
| Mọi IP đã chạm giới hạn | Chờ, hiện "Đã đạt giới hạn tải, tiếp tục lúc 10:52"; không giữ hàng chờ của trang |
| Các IP còn lại đều bị chặn, hoặc không proxy nào sống | Dừng nguồn, nêu lý do và giờ nên thử lại nếu biết; nhắc nạp thêm proxy |
| Danh sách trống | Dừng nguồn, báo "Chưa có proxy nào" |
| Tìm kiếm, đề xuất, xem truyện mà phải chờ hơn 10 giây | Báo ngay, không để màn hình treo |

Không bao giờ tự quay về IP nhà. Muốn vậy, người dùng tắt proxy của nguồn đó.

## Màn hình

Cài đặt, mục **Nguồn truyện** (đã có) thêm giới hạn và proxy cho từng nguồn; mục mới **Proxy** giữ danh sách:

```
truyenhh.com                                      [x] Bật nguồn
  Cách nhau ít nhất [1] giây
  Mỗi IP tối đa [15] lượt/phút, [90] lượt/giờ     (để trống = không giới hạn)
  [x] Dùng proxy

Danh sách proxy                      24 sẵn sàng · 3 bị chặn · 11 hỏng
  http://user:•••@1.2.3.4:8000     sống · VN · 0,4 giây      [Xoá]
  socks5://5.6.7.8:1080            không kết nối được        [Xoá]
  [ Dán proxy, mỗi dòng một cái ]                            [Thêm]
  [Nạp từ file .txt] [Mở thư mục] [Kiểm tra] [Xoá proxy hỏng]

Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.
```

- Mặc định: proxy tắt ở mọi nguồn. Mỗi proxy ghi rõ đang bị nguồn nào chặn và đến giờ nào.
- Thông báo IP bị chặn hiện ở màn hình truyện, Thư viện và Cài đặt.
- **Kiểm tra** kiểm lại cả danh sách. Không gọi trang truyện.
- Màn hình truyện dùng dòng trạng thái của tài liệu kia, thêm "Đang kiểm proxy…" và "Đã đạt giới hạn tải, tiếp tục lúc…".
- Tắt hay bật proxy của một nguồn có hiệu lực từ lượt gọi kế tiếp.

## Dữ liệu

- Danh sách proxy ở `proxies.txt`. `config.json` thêm `sources.<id>.limit` (`gapSeconds`, `perMinute`, `perHour`) và `sources.<id>.proxy`. Giá trị sai hay thiếu thì dùng mặc định của nguồn.
- Schema 18 (sau 17 của tài liệu kia): `source_stops` thêm cột `detail` (JSON: IP, mã HTTP, `m`, `h`, đề xuất), để thông báo còn nguyên sau khi mở lại app.
- Mật khẩu proxy nằm dạng chữ trong `proxies.txt`, như key của provider trong `config.json` hiện nay. Giao diện chỉ nhận bản đã che. File xuất cài đặt giữ nguyên định dạng, không mang theo giới hạn hay cài đặt proxy.
- Log ghi: IP ra, nước, mã HTTP, lý do đổi IP, kết quả mỗi đợt kiểm. Không ghi tài khoản hay mật khẩu.
- Ảnh bìa của nguồn bật proxy cũng đi qua proxy, kể cả khi nằm ở tên miền khác. Nút mở trang nguồn dùng trình duyệt nên vẫn là IP nhà.

## Kiểm thử

- Giới hạn với đồng hồ giả: cửa sổ 60 giây và 60 phút, khoảng cách giây dù đổi IP, đổi giới hạn giữa chừng, lịch sử còn sau khi mở lại, nguồn không proxy, ô trống.
- Đề xuất: từng dòng của bảng, làm tròn, giới hạn đã ở mức thấp nhất. **Không đường nào ghi giới hạn mà không qua lệnh của người dùng.**
- Pool: hai proxy chung IP ra đếm chung, chọn IP, bị chặn theo từng trang, loại sau 2 lần hỏng, pool cạn, `{session}`.
- Dừng khi bị chặn: đúng một lượt gọi bị 429 rồi không gọi thêm; ba nút; thông báo còn sau khi mở lại app; chương vẫn `chua-tai`.
- Danh sách: các dạng dòng, dòng sai, trùng, ghi chú được giữ, file đổi khi app đang chạy, file không có.
- Client: mỗi dòng của bảng kết quả; tối đa 5 proxy hỏng; **nguồn bật proxy không bao giờ gọi thẳng**, kể cả khi pool rỗng, ảnh bìa và `robots.txt`.
- Vận chuyển: proxy giả chạy tại máy cho HTTP và SOCKS5, có mật khẩu, 407, đứt giữa chừng, chứng chỉ sai bị từ chối.
- Mật khẩu không có trong API trả về giao diện, log, file xuất.
- E2e: máy chủ giả trả 429 sau 20 lượt theo từng IP ra. Giới hạn 15 lượt/phút thì 60 chương xong, không bị dừng. Giới hạn 25 lượt/phút thì dừng, hiện đề xuất 16, bấm áp dụng thì tải xong bằng IP khác.
- Không test nào gọi proxy hay trang thật.
- **Mốc phải qua trước khi làm màn hình proxy:** xong phần lõi (`src/core/proxy` và client) thì dừng, chạy tay một script dùng chính phần lõi đó, tải tối đa 60 chương truyenhh.com qua danh sách proxy người dùng nạp, không lưu nội dung, dừng ngay khi gặp 429 hoặc 403. Chỉ chạy khi người dùng đồng ý. Không qua được thì báo lại và xét đổi loại proxy; màn hình proxy chờ quyết định đó.

## Thành phần

**Thêm mới**

| Thành phần | Việc |
|---|---|
| `src/core/sources/limits.ts` | Kiểu giới hạn, mặc định từng nguồn, tính một IP còn được gọi không và đến khi nào |
| `src/core/sources/history.ts` | Lịch sử gọi theo trang và IP, giờ hết chặn, đọc ghi `source-history.json` |
| `src/core/sources/suggest.ts` | Tính đề xuất từ lịch sử. Hàm thuần, không ghi gì |
| `src/core/proxy/*` | `parse`, `store`, `check`, `pool`, `transport` (mục Kiến trúc) |
| `src/renderer/src/SourceBlockedNotice.tsx` | Thông báo IP bị chặn, đề xuất và ba nút; dùng ở ba màn hình |
| `src/renderer/src/ProxySettings.tsx` | Danh sách proxy trong Cài đặt |
| `scripts/try-proxy-source.mjs` | Script chạy thử tay 60 chương |
| `scripts/e2e/lib/proxy-server.mjs`, `scripts/e2e/flows/source-limit.mjs` | Proxy giả và luồng e2e |

**Sửa** (tên theo kế hoạch của tài liệu kia)

| Thành phần | Sửa gì |
|---|---|
| `src/core/sources/http.ts` | Khoảng cách theo nguồn thay cho 1 giây cố định; mượn IP; ghi lịch sử; 429 qua proxy không thử lại |
| `src/core/sources/errors.ts` | `SourceLimited`, `SourceRefused` mang theo IP và đề xuất |
| `src/core/sources/types.ts`, ba file nguồn, `downloads.ts` (ảnh bìa) | Truyền mã nguồn theo mỗi lượt gọi; `SourceWait` thêm loại chờ giới hạn và chờ kiểm proxy |
| `src/core/sources/config.ts` | Đọc, ghi giới hạn và ô dùng proxy |
| `src/core/library/source-stop.ts`, `store.ts` | Cột `detail`, schema 18, không tự bỏ dấu này khi sang ngày mới |
| `src/main/controller.ts`, `api.ts`, `src/renderer/src/api.ts` | Tạo pool; lệnh lưu giới hạn, tiếp tục kèm giới hạn mới, quản lý danh sách proxy |
| `src/main/queue-notify.ts`, `index.ts`, `oplog.ts` | Thông báo hệ thống khi IP bị chặn; log |
| `SettingsScreen.tsx`, `StoryScreen.tsx`, `LibraryScreen.tsx`, `DiscoverScreen.tsx`, `view.ts` | Ô giới hạn, chỗ hiện thông báo, câu trạng thái |
| `package.json` | `undici` thành dependency chính |

**Không đụng tới:** TTS, AI, cập nhật app, hàng chờ audio, cách phân tích trang của từng nguồn, định dạng file xuất cài đặt.

**Thứ tự làm:** (1) giới hạn, lịch sử, đề xuất và thông báo, chạy với IP nhà; (2) proxy và pool; (3) chạy thử tay; (4) màn hình proxy. Phần 1 dùng được ngay cả khi chưa có proxy.

## Tài liệu cần sửa kèm

`docs/ROADMAP.md` (§3 và dòng "Tải dồn dập"), `docs/nghiep-vu.md` (BR-11), `docs/thiet-ke-he-thong.md`, `AGENTS.md`, và câu "vượt chặn bot, giả mạo để lách giới hạn của nguồn" ở mục Không làm của [spec định hướng](2026-12-13-dinh-huong-moi-design.md): đổi thành "Vượt khoá, giả mạo user-agent hay trình duyệt. Được đổi IP qua proxy khi người dùng bật cho nguồn đó."

## Để người làm tự quyết

Tên hàm và kiểu, cách `PoliteClient` biết lượt gọi thuộc nguồn nào, cách đóng kết nối cũ khi đổi IP, câu chữ chi tiết.

## Rủi ro

- **Trang có thể đã chặn sẵn IP miễn phí.** Khi đó 403 sẽ dừng nguồn thường xuyên và phải bấm Tiếp tục. Lần thử tay cho biết trước điều này.
- Trang có thể tính giới hạn theo cách khác (phạt dài dần, giới hạn cả ngày). Khi đó đề xuất kém chính xác và có thể phải chỉnh vài lần.
- Mỗi lần IP bị chặn là dừng hẳn đến khi người dùng bấm, kể cả lúc nửa đêm. Đặt giới hạn thấp hơn mức cần thì ít gặp hơn.
- Proxy miễn phí có thể thuộc máy của người không biết mình đang cho dùng nhờ; chính ProxyScrape cảnh báo proxy có thể bị nhiễm.
- Proxy miễn phí chết nhanh và app không tự bổ sung, nên danh sách miễn phí phải được nạp lại thường xuyên.
- Với xtruyen.vn, trang có thể nhận ra bot chứ không chỉ IP; proxy có thể không đủ.
