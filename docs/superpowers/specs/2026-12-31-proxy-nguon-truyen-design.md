# Proxy cho nguồn truyện: đổi IP và quản lý pool

> 2026-12-31. Chờ người dùng duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.
> Làm **sau** [Điều khiển việc tải truyện](2026-12-31-dieu-khien-tai-truyen-design.md) (nhánh `dieu-khien-tai-truyen`). Tài liệu đó quyết định khi nào dừng và tiếp tục; tài liệu này chỉ quyết định mỗi lượt gọi đi qua IP nào. Bắt đầu khi nhánh đó đã vào `main`, và dùng lại dấu dừng nguồn, bảng thử lại, dòng trạng thái và nút Tiếp tục của nó, không làm lại ở đây.

## Vì sao

Người dùng muốn lưu một truyện rồi để n2a tự tải hết. Các trang giới hạn lượt gọi theo IP nên việc tải bị ngắt: truyenhh.com chặn (429) sau khoảng 20 chương, rồi bắt chờ 1, 2, 4, hơn 8 phút. xtruyen.vn từng chặn hẳn (403) IP nhà của người dùng.

## Phạm vi

**Mục tiêu**

- Nguồn được bật proxy thì mọi lượt gọi của n2a tới nguồn đó đi qua proxy, đổi IP sau 15 lượt.
- IP bị 429 thì nghỉ, lượt gọi đó làm lại bằng IP khác.
- Pool tự lấy, tự kiểm và tự bổ sung proxy miễn phí; người dùng cũng nhập được proxy của mình.

**Giữ nguyên:** mỗi trang một lượt một lúc, cách nhau ít nhất 1 giây **dù đổi IP**; user-agent `n2a/<phiên bản>`; `robots.txt`; không vượt chương khoá.

**Không làm:** proxy cho TTS, AI, cập nhật app; giải CAPTCHA; giả trình duyệt; tự đổi IP để thử lại khi bị 401/403; API đổi IP riêng của từng nhà bán; SOCKS4 (thư viện không hỗ trợ).

**Hỏng nếu:** nguồn đang bật proxy mà n2a gọi thẳng bằng IP nhà; tắt kiểm tra chứng chỉ; mật khẩu proxy lọt ra giao diện, log hay file xuất; lưu trang lỗi của proxy thành nội dung chương; pool cạn mà màn hình đứng im không nói gì.

## Hướng đã chọn

| Hướng | Đánh đổi | |
|---|---|---|
| **A. n2a tự quản lý pool** | Đặt được mốc đổi IP, biết IP nào đang bị chặn, dùng được proxy miễn phí. Nhiều việc hơn | **Chọn** |
| B. Một cổng tự xoay của nhà cung cấp | Ít code, nhưng không đặt được mốc và phải trả phí | Vẫn dùng được trong A qua `{session}` |
| C. Không proxy, chỉ tải chậm | Miễn phí, nhưng truyện dài rất lâu | |

Người dùng muốn dùng danh sách miễn phí (ProxyScrape, GoLogin, FineProxy). Ô nhập proxy riêng *(quyết định của Claude)* dùng chung pool, để đổi sang dịch vụ trả phí mà không sửa app.

## Khảo sát nguồn proxy (2026-12-31)

Thử bằng yêu cầu HTTPS tới trang kiểm tra IP của Cloudflare, không gọi trang truyện.

| Nguồn | Cách lấy | Đo được | Dùng? |
|---|---|---|---|
| ProxyScrape, Việt Nam | API công khai, không cần key, danh sách mới mỗi phút | 40 proxy, khoảng 10 sống, nhưng chỉ **7 IP thật** vì nhiều proxy ra chung một IP | Có |
| ProxyScrape, mọi nước | Cùng API, khoảng 1.500 proxy | Mẫu 110 cái ghi "hỗ trợ HTTPS": 26 sống (24%), 9 cái dưới 3 giây. Mẫu 40 cái không ghi: 3 sống | Có, để bù khi thiếu |
| FineProxy | File JSON công khai, 1.000 dòng | Chỉ 1 proxy Việt Nam, đã chết. Mẫu 60 cái mọi nước: 0 sống | Không |
| GoLogin | HTML của trang không chứa địa chỉ IP nào | | Không |

- 5 proxy trong mẫu trả về chứng chỉ hết hạn thay cho chứng chỉ của trang đích, tức là có thể chúng chen vào giữa kết nối. `undici` đã từ chối cả 5. Vì vậy không bao giờ tắt kiểm tra chứng chỉ.
- Đây là một lần đo; danh sách thay đổi từng phút. **Chưa thử với truyenhh.com.**

Mỗi nguồn proxy là một hàm trả về danh sách, nên thêm nguồn khác sau này không phải sửa pool.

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
     gọi thẳng   ProxyPool ◄── Bộ nạp ◄── ProxyScrape
                     │            ▲  └──── proxy người dùng nhập
                     │            └─ kiểm: sống? IP ra là gì?
                     ▼
              proxy ══ HTTPS ══► trang truyện
```

| Phần | Việc |
|---|---|
| `src/core/proxy/parse.ts` | Đọc và kiểm tra dòng proxy, thay `{session}`, che mật khẩu |
| `src/core/proxy/lists.ts` | Bộ nạp ProxyScrape; mỗi nguồn proxy là một hàm |
| `src/core/proxy/check.ts` | Thử một proxy, trả IP ra, nước, độ trễ |
| `src/core/proxy/pool.ts` | Trạng thái, chọn IP, đếm lượt, cho nghỉ, bổ sung. Đồng hồ và mạng truyền vào để test |
| `src/core/proxy/transport.ts` | `fetch` qua `undici.ProxyAgent` (HTTP và SOCKS5) |
| `src/core/sources/http.ts` | Mượn IP trước mỗi lượt gọi, báo kết quả sau đó |

`undici` thành dependency chính. Lượt qua proxy dùng `fetch` của chính `undici`, vì `fetch` có sẵn của Node có thể không khớp phiên bản với `ProxyAgent`. Lượt gọi thẳng giữ nguyên như hiện nay.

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
2. Mượn IP. Phải chờ IP thì trả lại lượt, chờ xong mới xếp hàng lại, để tìm kiếm không kẹt sau việc nền. Trạng thái chờ đi cùng đường với "đang chờ thử lại" của tài liệu kia, và nút Dừng cắt được nó. IP đang dùng cho trang này còn dưới 15 lượt thì dùng tiếp; hết lượt thì cho nghỉ và lấy IP kế tiếp.
3. Gọi trang. Mỗi lượt, kể cả `robots.txt` và bước chuyển hướng, tính 1 vào bộ đếm. `robots.txt` vẫn nhớ theo trang, không tải lại khi đổi IP.
4. Xử lý theo bảng dưới.

Mỗi lượt gọi mang theo mã nguồn để biết có dùng proxy không. Hàng chờ, bộ đếm và giờ nghỉ tính theo tên miền thật sự được gọi, nên ảnh bìa ở tên miền khác có bộ đếm riêng.

| Kết quả | IP | Lượt gọi |
|---|---|---|
| 2xx, 3xx, 404 | Giữ, tăng bộ đếm | Trả kết quả như hiện nay |
| 429 | Nghỉ với trang này theo `Retry-After`, ít nhất 10 phút | Làm lại bằng IP khác, cùng địa chỉ |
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
  mới ───────────────► sẵn sàng ───────────► đang dùng
   │                      ▲                   │  │  │
   │ kiểm hỏng            │ hết giờ nghỉ      │  │  │ hỏng 2 lần
   ▼                      │                   │  │  ▼
  bỏ                    nghỉ ◄── đủ 15 lượt ──┘  │  loại 30 phút
                          ▲                      │
                          └──────── 429 ─────────┘
```

- **Tính theo IP ra, không theo địa chỉ proxy.** Nhiều proxy ra chung một IP; đếm riêng từng proxy thì trang vẫn thấy một IP gọi 30–45 lượt.
- **"Đang dùng" và "nghỉ" tính riêng từng trang.** IP bị truyenhh.com chặn vẫn dùng được cho webnovel.vn. "Loại" thì áp dụng cho mọi trang.
- **Nghỉ 10 phút** sau đủ 15 lượt *(quyết định của Claude)*. Số liệu có sẵn chỉ cho biết nghỉ 1 phút là chưa đủ: sau đó chỉ tải thêm được 8 chương.

### Chọn IP

Trong số sẵn sàng với trang đó: proxy người dùng nhập trước, rồi Việt Nam, rồi nước khác; cùng nhóm thì cái lâu chưa dùng nhất, sau đó tới độ trễ thấp.

### Nạp và bổ sung

1. **Khi nào:** nguồn bật proxy có việc mà pool dưới 10 IP sẵn sàng, tối đa 5 phút một lần. Không có việc thì không nạp.
2. **Lấy danh sách:** ProxyScrape Việt Nam trước. Còn thiếu thì lấy các nước khác (tắt được bằng "Chỉ dùng IP Việt Nam").
3. **Lọc:** bỏ SOCKS4, dòng sai, IP nội bộ, cái đang bị loại; các nước khác chỉ lấy cái ghi hỗ trợ HTTPS.
4. **Kiểm:** 20 cái một lúc, mỗi cái tối đa 8 giây, tối đa 200 cái mỗi đợt, gọi `https://www.cloudflare.com/cdn-cgi/trace`. Đạt khi chứng chỉ đúng, có IP ra và IP đó khác IP nhà.
5. **Dừng** khi có 30 IP sẵn sàng. Có IP đầu tiên là bắt đầu tải ngay, không chờ kiểm hết.

Vì sao 30: mỗi lượt mất khoảng 1,3 giây nên 10 phút cần khoảng 460 lượt, tức 30 IP × 15 lượt. Chỉ có 7 IP Việt Nam thì được khoảng 105 lượt mỗi 10 phút, chậm hơn khoảng 4 lần.

Lấy danh sách và kiểm proxy luôn đi thẳng bằng IP nhà, và không bao giờ gọi trang truyện. Pool nằm trong bộ nhớ, mở lại app thì nạp lại *(quyết định của Claude)*: proxy miễn phí chết quá nhanh để đáng lưu.

### Khi không còn IP

| Tình huống | n2a làm gì |
|---|---|
| Đang nạp | Chờ, hiện "Đang tìm proxy…" |
| Có IP hết nghỉ trong 10 phút tới | Việc nền chờ, hiện "Chờ IP đến 10:52"; không giữ hàng chờ của trang |
| Lâu hơn, hoặc không có IP nào | Dừng nguồn, nêu lý do và giờ nên thử lại nếu biết |
| Tìm kiếm, đề xuất, xem truyện mà phải chờ hơn 10 giây | Báo ngay, không để màn hình treo |

Không bao giờ tự quay về IP nhà. Muốn vậy, người dùng tắt proxy của nguồn đó.

### Proxy người dùng nhập

```
http://user:pass@1.2.3.4:8000
socks5://1.2.3.4:1080
http://user-session-{session}:pass@gate.example.com:7000
```

- Hai dòng đầu là proxy thường, theo đúng vòng đời ở trên, và được kiểm trước khi dùng. Kiểm hỏng thì vẫn nằm trong danh sách, ghi "không kết nối được", và không được dùng đến lần kiểm sau.
- Dòng có `{session}` là cổng của dịch vụ trả phí: đủ 15 lượt hoặc gặp 429 thì n2a thay bằng mã ngẫu nhiên mới (8 chữ và số) để lấy IP khác. Dòng này luôn sẵn sàng, không có "nghỉ". Mỗi mã được coi là một IP; chỉ kiểm khi thêm dòng hoặc bấm Kiểm tra, không kiểm từng mã. Giới hạn 5 IP mỗi lượt gọi vẫn áp dụng.
- Danh sách miễn phí chỉ được nạp khi ô ProxyScrape bật, không có dòng `{session}` nào dùng được, và cả pool (gồm proxy riêng) còn dưới 10 IP sẵn sàng.
- Sai tài khoản (407): báo ở dòng đó trong Cài đặt, không thử lại đến khi người dùng sửa.

## Màn hình

Cài đặt, mục mới **Proxy cho nguồn truyện**:

```
Dùng proxy cho:  [x] truyenhh.com  [ ] metruyenchu.com.vn  [ ] webnovel.vn
Đổi IP sau [15] lượt

[x] Tự lấy proxy miễn phí từ ProxyScrape
    [ ] Chỉ dùng IP Việt Nam
    Proxy miễn phí do người lạ vận hành: họ thấy IP của bạn và tên trang
    bạn mở, không đọc được nội dung. Tốc độ thất thường.

Proxy của tôi
  http://user:•••@1.2.3.4:8000     sống · VN · 0,4 giây      [Xoá]
  [ Dán proxy, mỗi dòng một cái ]                            [Thêm]

Sẵn sàng 24 IP · nghỉ 3 · loại 11                        [Kiểm tra]
```

- Mặc định: proxy tắt ở mọi nguồn; ProxyScrape bật sẵn nhưng chỉ chạy khi có nguồn dùng proxy. Mốc đổi IP nhận 1–100.
- **Kiểm tra** nạp và kiểm ngay, hiện số IP dùng được. Không gọi trang truyện.
- Màn hình truyện dùng dòng trạng thái của tài liệu kia, thêm "Đang tìm proxy…" và "Chờ IP đến…".
- Tắt hay bật proxy của một nguồn có hiệu lực từ lượt gọi kế tiếp.

## Dữ liệu

- `config.json`: thêm nhóm `sourceProxy` (`rotateAfter`, `free`, `vietnamOnly`, `own`) và `sources.<id>.proxy`. Không đổi schema thư viện.
- Mật khẩu proxy lưu như key của provider hiện nay. Giao diện chỉ nhận bản đã che. File xuất cài đặt giữ nguyên định dạng, không mang theo cài đặt proxy nào.
- Log ghi: IP ra, nước, mã HTTP, lý do đổi IP, kết quả mỗi đợt nạp. Không ghi tài khoản hay mật khẩu.
- Ảnh bìa của nguồn bật proxy cũng đi qua proxy, kể cả khi nằm ở tên miền khác. Nút mở trang nguồn dùng trình duyệt nên vẫn là IP nhà.

## Kiểm thử

- Pool với đồng hồ giả: đổi sau 15 lượt, hai proxy chung IP ra đếm chung, nghỉ theo từng trang, `Retry-After`, loại sau 2 lần hỏng, thứ tự chọn, pool cạn, `{session}`.
- Client: mỗi dòng của bảng kết quả; tối đa 5 IP; vẫn cách 1 giây khi đổi IP; **nguồn bật proxy không bao giờ gọi thẳng**, kể cả khi pool rỗng, ảnh bìa và `robots.txt`.
- Vận chuyển: proxy giả chạy tại máy cho HTTP và SOCKS5, có mật khẩu, 407, đứt giữa chừng, chứng chỉ sai bị từ chối.
- Mật khẩu không có trong API trả về giao diện, log, file xuất.
- E2e: máy chủ giả trả 429 sau 20 lượt theo từng IP ra; tải 60 chương qua các proxy giả thì xong, không chương nào `loi-tai`.
- Không test nào gọi proxy hay trang thật.
- **Mốc phải qua trước khi làm giao diện:** xong phần lõi (`src/core/proxy` và client) thì dừng, chạy tay một script dùng chính phần lõi đó, tải tối đa 60 chương truyenhh.com qua ProxyScrape, không lưu nội dung, dừng ngay khi gặp 403. Chỉ chạy khi người dùng đồng ý. Không qua được thì báo lại và xét chỉ dùng proxy trả phí; phần giao diện chờ quyết định đó.

## Tài liệu cần sửa kèm

`docs/ROADMAP.md` (§3 và dòng "Tải dồn dập"), `docs/nghiep-vu.md` (BR-11), `docs/thiet-ke-he-thong.md`, `AGENTS.md`, và câu "vượt chặn bot, giả mạo để lách giới hạn của nguồn" ở mục Không làm của [spec định hướng](2026-12-13-dinh-huong-moi-design.md): đổi thành "Vượt khoá, giả mạo user-agent hay trình duyệt. Được đổi IP qua proxy khi người dùng bật cho nguồn đó."

## Để người làm tự quyết

Tên hàm và kiểu, cách `PoliteClient` biết lượt gọi thuộc nguồn nào, cách đóng kết nối cũ khi đổi IP, câu chữ chi tiết.

## Rủi ro

- **Trang có thể đã chặn sẵn IP miễn phí.** Khi đó 403 sẽ dừng nguồn thường xuyên và phải bấm Tiếp tục. Lần thử tay cho biết trước điều này.
- Ngưỡng 15 lượt và 10 phút nghỉ suy từ truyenhh.com; trang khác có thể khác.
- Proxy miễn phí có thể thuộc máy của người không biết mình đang cho dùng nhờ; chính ProxyScrape cảnh báo proxy có thể bị nhiễm.
- ProxyScrape đổi hay đóng API thì chỉ còn proxy người dùng nhập.
- Với xtruyen.vn, trang có thể nhận ra bot chứ không chỉ IP; proxy có thể không đủ.
