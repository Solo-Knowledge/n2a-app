# Giới hạn tải và proxy cho nguồn truyện

> 2026-12-31. Chờ người dùng duyệt. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.
> Làm **sau** [Điều khiển việc tải truyện](2026-12-31-dieu-khien-tai-truyen-design.md) (nhánh `dieu-khien-tai-truyen`). Tài liệu đó quyết định khi nào dừng và tiếp tục; tài liệu này quyết định gọi nhanh đến đâu, qua IP nào, và làm gì khi một IP bị chặn. Bắt đầu khi nhánh đó đã vào `main`, và dùng lại dấu dừng nguồn, dòng trạng thái và nút Tiếp tục của nó, không làm lại ở đây. Bảng thử lại của nó (chờ 5, 15, 30, 60 giây hay theo `Retry-After`) được thay bằng bảng ở đây, cho cả nguồn không dùng proxy.

## Vì sao

Người dùng muốn lưu một truyện rồi để n2a tự tải hết. Các trang giới hạn lượt gọi theo IP nên việc tải bị ngắt: truyenhh.com chặn (429) sau khoảng 20 chương, rồi bắt chờ 1, 2, 4, hơn 8 phút. xtruyen.vn từng chặn hẳn (403) IP nhà của người dùng.

## Phạm vi

**Mục tiêu**

- Mỗi nguồn có **giới hạn tải** do người dùng đặt, theo giây, phút và giờ. n2a không bao giờ tự sửa giới hạn này.
- Nguồn được bật proxy thì những việc người dùng chọn (Discover, tải mục lục, tải chương; mặc định chỉ tải chương, *người dùng quyết định 2027-01-02*) đi qua proxy, theo một trong ba chế độ: một proxy cố định, lần lượt theo danh sách, hoặc đổi IP mỗi lượt gọi.
- Gặp lỗi thì thử lại 2 lần, rồi đi tiếp theo chế độ proxy. **Hết cách thì dừng nguồn**, báo người dùng và đề xuất giới hạn mới.
- Người dùng tự nạp danh sách proxy, bằng tay hoặc nhờ agent soạn. n2a kiểm và quản lý các proxy đó.

**Thay đổi so với trước:** `PoliteClient` bỏ khoảng cách cứng 1 giây, theo giới hạn của nguồn. Mặc định 5 lượt/giây, và thử lại ngay theo nhịp đó chứ không chờ (người dùng quyết định 2026-12-31).

**Giữ nguyên:** mỗi trang một lượt một lúc, xong lượt này mới gọi lượt kế; user-agent `n2a/<phiên bản>`; `robots.txt`; không vượt chương khoá.

**Không làm:** tự thu thập proxy từ các trang danh sách (người dùng quyết định 2026-12-31, có thể làm sau); proxy cho TTS, AI, cập nhật app; giải CAPTCHA; giả trình duyệt; tự học hay tự sửa giới hạn (người dùng quyết định 2026-12-31); API đổi IP riêng của từng nhà bán; SOCKS4 (thư viện không hỗ trợ).

**Hỏng nếu:** n2a tự đổi giới hạn, hoặc gọi tiếp sau khi nguồn đã dừng mà người dùng chưa bấm; tự gọi lại một IP đã lỗi trước khi hết giờ lỗi; việc đang bật proxy mà n2a gọi thẳng bằng IP nhà; tắt kiểm tra chứng chỉ; mật khẩu proxy lọt ra giao diện, log hay file xuất; lưu trang lỗi của proxy thành nội dung chương; pool cạn mà màn hình đứng im không nói gì.

## Hướng đã chọn

| Hướng | Đánh đổi | |
|---|---|---|
| **A. n2a tự quản lý pool** | Đặt được mốc đổi IP, biết IP nào đang bị chặn, dùng được mọi loại proxy. Nhiều việc hơn | **Chọn** |
| B. Một cổng tự xoay của nhà cung cấp | Ít code, nhưng không đặt được mốc và phải trả phí | Vẫn dùng được trong A qua `{session}` |
| C. Không proxy, chỉ tải chậm | Miễn phí, nhưng truyện dài rất lâu | |

Danh sách nạp vào có thể là proxy miễn phí hoặc trả phí; pool xử lý như nhau.

| Khi IP bị chặn | Đánh đổi | |
|---|---|---|
| **A. Thử lại, đổi IP theo chế độ, hết IP mới dừng và báo** | Tải được lâu mà không phải trông. Giới hạn đặt quá cao thì có thể dùng hết cả danh sách trước khi dừng | **Người dùng chọn** (2026-12-31) |
| B. Dừng ngay ở IP đầu tiên bị chặn | Không đốt IP, nhưng phải bấm liên tục | |
| C. Tự học giới hạn | Không cần trông, nhưng n2a tự đổi giới hạn và cố ý chạm 429 để dò | |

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
| `src/core/proxy/transport.ts` | `fetch` của `undici` qua đường hầm tự mở (HTTP và SOCKS5) |
| `src/core/sources/http.ts` | Mượn IP trước mỗi lượt gọi, báo kết quả sau đó |

`undici` thành dependency chính. Lượt qua proxy dùng `fetch` của chính `undici`, vì `fetch` có sẵn của Node có thể không khớp phiên bản với `Agent` của gói `undici`. Không dùng `ProxyAgent`: đo ngày 2026-12-31 (undici 7.30.2), proxy cắt kết nối thì nó tự gọi lại 4.952 lần trong 3 giây. Lượt gọi thẳng vẫn dùng `fetch` có sẵn, chỉ khác là theo giới hạn tải của nguồn.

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

1. Chờ tới lượt trong hàng chờ của trang.
2. Đọc giới hạn hiện tại của nguồn, mượn IP theo chế độ đang chọn (xem Chế độ dùng proxy). Phải chờ thì trả lại lượt, chờ xong mới xếp hàng lại, để tìm kiếm không kẹt sau việc nền. Trạng thái chờ đi qua `onWait` của tài liệu kia, và nút Dừng cắt được nó.
3. Gọi trang. Mỗi lượt, kể cả `robots.txt` và bước chuyển hướng, được ghi vào lịch sử của IP đó. `robots.txt` vẫn nhớ theo trang, không tải lại khi đổi IP.
4. Xử lý theo bảng dưới.

Mỗi lượt gọi mang theo mã nguồn để biết giới hạn và có dùng proxy không. Hàng chờ và lịch sử tính theo tên miền thật sự được gọi, nên ảnh bìa ở tên miền khác được đếm riêng, với cùng giới hạn của nguồn.

| Kết quả | Tên lỗi hiện cho người dùng | Thử lại | Hết thử lại thì IP |
|---|---|---|---|
| 2xx, 3xx, 404 | | Không cần | Giữ, ghi lịch sử |
| **429** | Gọi quá nhanh (429) | 2 lần, ngay | **Lỗi** ở trang này đến hết `Retry-After`, tối đa 24 giờ (không có hoặc đã qua thì 10 phút) |
| Không nối được | Không kết nối được | 2 lần, ngay | **Lỗi** ở mọi trang trong 30 phút |
| Quá giờ | Quá giờ | 2 lần, ngay | như trên |
| Sai chứng chỉ | Sai chứng chỉ | Không | như trên |
| Proxy đòi tài khoản | Sai tài khoản proxy (407) | Không | **Lỗi** ở mọi trang đến khi sửa dòng đó |
| **401, 403** | Trang từ chối IP (403) | Không, vì gọi lại cùng IP không đổi kết quả | **Lỗi** ở trang này trong 24 giờ |
| 5xx | Trang đang hỏng (5xx) | 2 lần, ngay | Không tính là IP lỗi. **Dừng nguồn ngay**, ở mọi chế độ |
| `robots.txt` cấm, đòi đăng nhập | Trang không cho đọc | Không | Không tính là IP lỗi. **Dừng nguồn ngay**, ở mọi chế độ |

- **"Ngay"** nghĩa là theo đúng nhịp của giới hạn giây: 5 lượt/giây thì cách nhau 0,2 giây. **Không chờ `Retry-After`, không có thời gian lùi.** `Retry-After` chỉ dùng để biết khi nào IP lỗi được dùng lại.
- **IP lỗi vì 429 tối đa 24 giờ**, kể cả khi trang đòi chờ lâu hơn: hết 24 giờ IP được dùng lại, còn bị chặn thì lỗi tiếp. Nhờ vậy, một giờ hết lỗi còn cách hơn 24 giờ chỉ có thể do đồng hồ máy bị chỉnh lùi, và được coi như đã qua.
- "Thử lại 2 lần" là tổng 3 lần gọi. **Đếm theo IP và trang, không theo yêu cầu:** 3 lần gọi lỗi liên tiếp trên một IP thì IP đó lỗi, kể cả khi 3 lần đó thuộc các yêu cầu khác nhau. Một lần thành công trên IP đó thì đếm lại từ đầu. Nếu không, ở Mỗi lượt gọi một IP bị chặn sẽ bị gọi mãi vì yêu cầu nào cũng xong nhờ IP khác. Lần thử lại không bị giới hạn phút và giờ giữ lại, nhưng vẫn được đếm.
- Yêu cầu sau chỉ gửi khi yêu cầu trước đã có trả lời, nên thời gian phát hiện là 3 × thời gian trả lời: khoảng 1 giây với truyenhh.com (0,3 giây mỗi lần).
- **Mất mạng ở máy người dùng:** khi 2 proxy liên tiếp không kết nối được, n2a thử trang kiểm tra IP bằng đường thẳng. Cũng không được thì là mất mạng: dừng nguồn, báo "Mất kết nối mạng", và không đánh dấu proxy nào lỗi *(quyết định của Claude)*. Nếu không, một lần rớt Wi-Fi sẽ làm cả danh sách bị loại 30 phút.
- IP lỗi rồi thì đi đâu tiếp là do chế độ quyết định (xem Khi nào dừng).
- **Nguồn không dùng proxy:** IP nhà theo cùng giới hạn. Dừng giống chế độ Cố định, và cũng kèm đề xuất.
- Giới hạn thời gian: **5 giây** để nối qua proxy, 30 giây cho cả lượt (metruyenchu.com.vn có trang mất 13 giây mới trả lời).

## Giới hạn tải của mỗi nguồn

Ba giới hạn có hiệu lực cùng lúc, lưu trong cấu hình của nguồn, đều tính cho **từng IP**. Ô trống là không giới hạn.

| Giới hạn | Nghĩa | Nhận | Mặc định, mọi nguồn |
|---|---|---|---|
| Giây | N lượt mỗi giây, rải đều: hai lượt cách nhau ít nhất 1/N giây | 1–100, hoặc trống | **5** (cách nhau 0,2 giây) |
| Phút | Tối đa N lượt trong 60 giây bất kỳ | 1–6.000, hoặc trống | trống |
| Giờ | Tối đa N lượt trong 60 phút bất kỳ | 1–360.000, hoặc trống | trống |

- **Mặc định là một hằng số trong `limits.ts`**, để người dùng sửa ở bản build sau. `config.json` chỉ lưu giới hạn người dùng đã tự đặt, không chép mặc định vào; nhờ vậy ai chưa chỉnh thì tự nhận mặc định mới khi cập nhật app.
- **Tốc độ thật với mặc định.** Mỗi trang chỉ có một lượt gọi tại một thời điểm *(quyết định của Claude)*. truyenhh.com trả lời trong khoảng 0,3 giây, nên tốc độ thật khoảng 3 lượt/giây; trang trả lời dưới 0,2 giây thì được đủ 5.
- Muốn chậm hơn 1 lượt/giây thì dùng giới hạn phút, ví dụ 20 lượt/phút.
- Chỉ người dùng sửa giới hạn, trong Cài đặt hoặc qua thông báo IP bị chặn. Pool và `PoliteClient` chỉ đọc.
- Đổi giới hạn có hiệu lực từ lượt gọi kế tiếp, không cần mở lại app; lịch sử đã có được tính lại theo giới hạn mới.
- Chạm giới hạn **không phải lỗi**: đổi IP nếu chế độ cho phép, nếu không thì chờ và hiện giờ tải tiếp. Chờ bao lâu cũng không dừng nguồn, vì đó là mức người dùng đặt; trong lúc một nguồn chờ, các nguồn khác vẫn tải.

## Khi nào dừng

**Dừng** nghĩa là: không gửi thêm yêu cầu nền nào tới nguồn đó, chương đang dở vẫn "chưa tải", các nguồn khác tải bình thường, và n2a báo người dùng.

| Chế độ | Một IP lỗi (đã thử lại 2 lần) | Dừng khi |
|---|---|---|
| **Cố định** (và nguồn không dùng proxy) | Không có IP khác | IP đó lỗi |
| **Lần lượt** | Nguồn nhảy sang IP kế tiếp, làm lại đúng yêu cầu đó. Hết danh sách thì vòng về đầu | Vòng lại gặp IP đã lỗi, tức là mọi IP trong danh sách đều đã lỗi |
| **Mỗi lượt gọi** | Yêu cầu đó thử tiếp ở IP kế; các yêu cầu sau bỏ qua IP lỗi | Một yêu cầu đã được thử đủ (1 lần và 2 lần thử lại) trên mọi IP mà vẫn lỗi |

Ví dụ danh sách A, B, C:

```
Cố định A:       A ✗ ↻ ✗ ↻ ✗ → DỪNG

Lần lượt:        A ✗✗✗ → B ✗✗✗ → C ✓ ✓ ✓ … C ✗✗✗ → về A: đã lỗi, B: đã lỗi → DỪNG
                                                      A hết giờ lỗi thì được dùng lại

Mỗi lượt gọi:    vòng 1: A ✗  B ✗  C ✗
                 vòng 2: A ✗  B ✗  C ✗
                 vòng 3: A ✗  B ✗  C ✗ → DỪNG
```

- **Mỗi lượt gọi thử theo vòng** *(quyết định của Claude)*: qua hết các IP rồi mới quay lại IP đầu, đúng tinh thần đổi IP mỗi lượt và đỡ phải đứng chờ. Số lần thử trên mỗi IP vẫn là 3.
- **Không chế độ nào đứng chờ vì lỗi.** Hết IP dùng được là dừng ngay và báo. Chỉ chờ khi chạm giới hạn phút hoặc giờ mà người dùng đặt.
- Ở Mỗi lượt gọi, IP bị 403 hay sai chứng chỉ ở vòng đầu thì không có mặt ở vòng sau.
- **IP lỗi không lỗi mãi.** Hết giờ ở bảng trên thì nó được dùng lại như thường, nên danh sách đủ dài có thể không bao giờ phải dừng: truyenhh.com thường chỉ bắt chờ 1 phút ở lần chặn đầu.
- IP đã bị đánh dấu lỗi từ trước khi yêu cầu bắt đầu thì không tính là còn phải thử.
- Tìm kiếm, xem truyện: cùng luật; hết IP thì báo ngay và không dừng việc nền.
- Đổi chế độ, gán IP khác hoặc nạp thêm proxy khi nguồn đang dừng không tự chạy lại; người dùng bấm Tiếp tục.

**Hai mức thông báo**

| Mức | Khi nào | Hiện thế nào |
|---|---|---|
| Một IP bị chặn, vẫn tải tiếp | Lần lượt, Mỗi lượt gọi | Dòng nhỏ trong app: "truyenhh.com chặn IP 1.2.3.4, chuyển sang 5.6.7.8". Đề xuất trong Cài đặt cập nhật ngay; áp dụng được khi đang tải, có hiệu lực từ yêu cầu kế tiếp |
| **Nguồn đã dừng** | Bảng trên | Thông báo có nút như dưới đây; cửa sổ đang ẩn thì thêm thông báo hệ thống |

```
⚠ Đã dừng tải từ truyenhh.com: cả 15 IP đều bị chặn
  Gần nhất: IP 1.2.3.4 (HTTP 429), sau 20 lượt trong 1 phút.
  Đề xuất: đặt giới hạn 16 lượt/phút cho mỗi IP (đang để trống).
  IP sớm nhất dùng lại được lúc 10:38.
  [Áp dụng và tiếp tục]  [Tự chỉnh…]  [Giữ nguyên, tiếp tục]
```

Bấm tiếp tục trước giờ đó vẫn được: n2a dùng IP có giờ hết lỗi sớm nhất. Chế độ Cố định có thêm nút **Chọn proxy khác**. IP hỏng do không kết nối được thì thông báo ghi "không kết nối được" và không có đề xuất giới hạn.

**Cách tính đề xuất** *(quyết định của Claude)*: gọi `m` và `h` là số lượt thành công của IP đó trong 60 giây và 60 phút trước lần 429 **đầu tiên** của yêu cầu bị chặn. Các lần thử lại không tính. `v` là tốc độ thật trong 10 giây cuối (lượt/giây).

Xét lần lượt, dừng ở dòng đầu tiên đúng:

| Lịch sử | Đề xuất |
|---|---|
| 403 | **Giữ nguyên**, nói rõ 403 thường do trang từ chối IP hoặc nhận ra bot, giảm tốc có thể không giúp |
| Từ 3 IP khác nhau bị chặn trong 10 phút, mỗi IP mới gọi dưới 4 lượt | Trang có thể giới hạn **cả nguồn**, không theo IP: ô phút = 80% tổng lượt của mọi IP trong phút cuối ÷ số IP dùng được. Nói rõ đổi IP có thể không giúp |
| `h` dưới 4 | **Giữ nguyên.** IP này có thể đã bị trang chặn từ trước |
| Trong 24 giờ qua có IP khác gọi từ **1,5 lần** `h` trở lên trong một giờ mà không bị chặn | **Giữ nguyên.** IP này có thể đang có người dùng chung |
| Đã có giới hạn phút, bị chặn khi `m` còn dưới 80% giới hạn đó, và ít nhất 80% của `m` nằm trong 10 giây cuối | **Ô giây** = 80% của `v`, làm tròn xuống. IP còn xa giới hạn phút mà vẫn bị chặn thì thủ phạm là gọi quá dồn. Kết quả dưới 1 thì bỏ qua dòng này |
| Các lượt dồn trong phút cuối (`m` ≥ 80% `h`), hoặc ô phút đang trống | Ô phút = 80% của `m` |
| Đã có giới hạn phút mà vẫn bị chặn sau thời gian dài hơn | Ô giờ = 80% của `h` |

**Chế độ ảnh hưởng tới cách đếm thế nào**

| | Cố định, Lần lượt | Mỗi lượt gọi |
|---|---|---|
| Ai gánh lượt gọi | Một IP gánh hết | Chia đều cho N IP |
| `m`, `h` đếm gì | Lượt của IP bị chặn, cũng là lượt của cả nguồn | Chỉ lượt của IP bị chặn. **Không bao giờ dùng tổng của cả nguồn**, trừ dòng "giới hạn cả nguồn" |
| Khi một IP bị chặn | Các IP khác hầu như chưa dùng | Các IP khác cũng đã gọi gần bằng `h`, sắp bị chặn theo. Vì vậy so sánh với IP khác phải cần 1,5 lần, và dòng báo nhỏ khuyên áp dụng đề xuất ngay |
| Đề xuất 16 lượt/phút nghĩa là | Cả nguồn 16 lượt/phút | Cả nguồn tối đa 16 × N lượt/phút |

- Giới hạn và đề xuất luôn viết theo **mỗi IP**, nên đổi chế độ không làm sai số đã đặt. Bên cạnh luôn ghi mức tương ứng cho cả nguồn ở chế độ hiện tại, ví dụ "mỗi IP 16 lượt/phút · cả nguồn tối đa 240 lượt/phút với 15 IP".
- Đổi chế độ không xoá lịch sử: trang vẫn nhớ các lượt IP đó đã gọi.

- Đề xuất làm tròn xuống, ít nhất 1, và luôn thấp hơn giới hạn đang đặt (ô trống coi như không giới hạn). Không thấp hơn được nữa thì đề xuất giữ nguyên và nạp thêm proxy. Mỗi lần chỉ đề xuất một ô, hai ô kia giữ nguyên.
- Đề xuất được tính ngay ở lần 429 đầu tiên, kể cả khi thử lại sau đó thành công.
- **Đề xuất nằm ở một chỗ duy nhất** (bản ghi IP bị chặn gần nhất của nguồn). Thông báo và Cài đặt cùng đọc chỗ đó, nên luôn giống nhau.
- **Trong Cài đặt**, khung dừng nguồn chỉ báo nguồn đang dừng và có nút Tiếp tục (thêm Chọn proxy khác ở chế độ Cố định), không lặp lại đề xuất. Đề xuất hiện ngay dưới ô giới hạn của nguồn và tự cập nhật khi có IP bị chặn, kể cả khi màn hình đang mở. **Áp dụng** lưu ngay số đề xuất. Nguồn đang dừng thì có thêm **Áp dụng và tiếp tục**.
- Đề xuất ở Cài đặt còn lại sau khi người dùng chọn "Giữ nguyên, tiếp tục". Nó mất khi được áp dụng, khi bấm Bỏ qua, khi giới hạn đang đặt đã bằng hoặc thấp hơn, hoặc khi có đề xuất mới thay thế.
- Thông báo không tự mất khi sang ngày mới, khác với dấu dừng 429 của tài liệu kia. Nút **Tiếp tục** ở màn hình truyện và các nút tải khác tương đương "Giữ nguyên, tiếp tục".
- Nhiều truyện cùng nguồn chỉ có một thông báo. Nguồn khác vẫn tải bình thường.

## Quản lý pool

### Vòng đời một proxy

```
           kiểm đạt               được chọn
  mới ───────────────► sẵn sàng ───────────► đang dùng
   │                      ▲  ▲                │  │  │
   │ kiểm hỏng            │  └─ chạm giới hạn ┘  │  │ hỏng 3 lần liền
   ▼                      │     (chờ có lượt)    │  ▼
  loại 30 phút            │                      │  loại 30 phút
                          └── hết giờ ── bị chặn ◄┘ 429/403
                                         (sau khi thử lại)
```

- **Tính theo IP ra, không theo địa chỉ proxy.** Nhiều proxy ra chung một IP; đếm riêng từng proxy thì trang vẫn thấy một IP gọi 30–45 lượt.
- **Lịch sử, "đang dùng" và "bị chặn" tính riêng từng trang.** IP bị truyenhh.com chặn vẫn dùng được cho webnovel.vn. Proxy hỏng thì bị loại ở mọi trang.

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
- Dòng có `{session}` là cổng của dịch vụ trả phí: n2a thay bằng mã ngẫu nhiên (8 chữ và số), mỗi mã cho một IP. Cố định và Lần lượt giữ một mã khi chưa lỗi; Mỗi lượt gọi đổi mã mỗi lần tới lượt dòng này. Ở cả ba chế độ, mỗi lần thử lại dùng một mã mới; 3 mã liên tiếp đều lỗi thì cả dòng tính là một IP lỗi. Mỗi mã được coi là một IP; chỉ kiểm khi nạp hoặc bấm Kiểm tra, không kiểm từng mã.
- Sai tài khoản (407): báo ở dòng đó trong Cài đặt, không thử lại đến khi dòng đó được sửa.

### Kiểm proxy

- **Khi nào:** khi danh sách thay đổi; lần đầu có nguồn cần proxy sau khi mở app; khi hết 30 phút bị loại; khi bấm Kiểm tra.
- **Cách kiểm:** 20 cái một lúc, mỗi cái tối đa 8 giây, gọi `https://www.cloudflare.com/cdn-cgi/trace`. Đạt khi chứng chỉ đúng, có IP ra và IP đó khác IP nhà. Có IP đầu tiên là bắt đầu tải ngay, không chờ kiểm hết.
- **Nút Kiểm tra:** có ở từng dòng và cho cả danh sách. Dòng đang kiểm hiện "đang kiểm…", xong thì hiện *khả dụng* kèm IP ra, nước, độ trễ, hoặc *không khả dụng* kèm tên lỗi và giờ kiểm. Kiểm đạt thì bỏ dấu "Không kết nối được" ngay, không đợi hết 30 phút.
- Nút này chỉ cho biết proxy còn chạy không. Nó không gọi trang truyện, nên không xoá dấu bị một nguồn chặn (429, 403).
- Kiểm hỏng thì vẫn nằm trong danh sách, ghi tên lỗi, và bị loại 30 phút. n2a không tự xoá dòng nào; người dùng có nút **Xoá proxy hỏng**.
- Kiểm proxy đi thẳng tới trang kiểm tra IP, không gọi trang truyện. Kết quả kiểm nằm trong bộ nhớ, mở lại app thì kiểm lại *(quyết định của Claude)*.

### Chế độ dùng proxy

Một lựa chọn chung cho cả pool. Chỉ áp dụng cho các nguồn đang bật "Dùng proxy".

**Việc nào đi qua proxy** *(người dùng quyết định 2027-01-02, sau lần chạy thử thấy Discover rất chậm)*: ba công tắc chung cho mọi nguồn đang bật "Dùng proxy", lưu ở `proxy.use` của `config.json`.

| Công tắc | Gồm | Mặc định |
|---|---|---|
| Discover (`discover`) | Tìm kiếm, đề xuất, trang truyện, ảnh bìa | Tắt |
| Tải mục lục (`toc`) | Đọc mục lục, kiểm chương mới | Tắt |
| Tải chương (`chapters`) | Nội dung chương, đồng bộ nội dung | Bật |

Việc tắt thì gọi thẳng từ IP nhà, theo cùng giới hạn tải. IP nhà bị chặn khi tải mục lục thì nguồn vẫn dừng như thường, và thông báo ghi "IP nhà bị chặn".

Ở Mỗi lượt gọi, dòng vừa không trả lời (không nối được, quá giờ, sai chứng chỉ) xếp sau các dòng khác trong 10 phút, hoặc tới khi nó trả lời được hay kiểm lại đạt. Quy tắc 3 lần lỗi liền không đổi.

| | **Cố định** | **Lần lượt** | **Mỗi lượt gọi** (mặc định, *quyết định của Claude*) |
|---|---|---|---|
| Dùng IP nào | Một proxy người dùng chọn, cho mọi nguồn | Mỗi nguồn bám một IP | Mỗi lượt gọi lấy IP kế tiếp trong danh sách, mỗi nguồn một con trỏ riêng |
| Đổi IP khi | Không bao giờ | IP lỗi: hỏng hoặc bị nguồn đó chặn | Mỗi lượt |
| Chạm giới hạn | Chờ | Chờ, vì đây không phải lỗi | Bỏ qua IP đó, lấy IP kế; tất cả đều chạm mới chờ |
| IP lỗi, dù hỏng hay bị chặn | Dừng | Nhảy sang IP kế, tải tiếp | Thử IP kế, tải tiếp |
| Dừng khi | IP đó lỗi | Mọi IP đều lỗi | Một yêu cầu thử đủ trên mọi IP mà vẫn lỗi |
| Tốc độ tối đa của nguồn | Giới hạn của 1 IP | Giới hạn của 1 IP | Giới hạn của 1 IP × số IP |
| Hợp với | Một proxy tốt, ổn định | Muốn biết rõ và tự xếp nguồn nào dùng IP nào | Tải truyện dài |

**"Kế tiếp"** là dòng sau trong `proxies.txt`, hết danh sách thì quay lại đầu; bỏ qua dòng hỏng, dòng đang bị nguồn đó chặn, và dòng có cùng IP ra với IP vừa bị chặn. Dòng bị loại vì riêng nó (sai tài khoản 407, kiểm không đạt) thì không kéo theo các dòng cùng IP ra.

**Chế độ Lần lượt**

- Mỗi dòng proxy hiện nhãn các nguồn đang dùng nó. Một nguồn chỉ bám một IP; một IP nhận được nhiều nguồn.
- Nguồn chưa bám IP nào thì bắt đầu ở dòng dùng được đầu tiên.
- Người dùng gán nguồn cho một IP ngay trên dòng đó. Lượt đang gọi chạy nốt, lượt kế tiếp dùng IP mới *(quyết định của Claude: hiểu "lượt chạy tiếp theo" là lượt gọi kế tiếp)*.
- Không gán được vào IP hỏng hay đang bị chính nguồn đó chặn; nguồn chưa bật "Dùng proxy" thì hiện mờ.
- Nguồn nhảy IP thì nhãn chuyển theo ngay trên màn hình. IP hết bị chặn thì nguồn không tự quay lại.

**Chế độ Mỗi lượt gọi:** không hiện nhãn nguồn trên dòng proxy. n2a vẫn ghi mỗi lượt đi qua IP nào vào lịch sử, để đếm, đề xuất và ghi trong thông báo.

**Đổi chế độ** có hiệu lực từ lượt gọi kế tiếp. IP mà mỗi nguồn đang bám được nhớ lại khi quay về Lần lượt; nếu chưa có thì lấy IP nguồn đó vừa gọi gần nhất. Proxy đã chọn cho Cố định cũng được nhớ. Chọn Cố định mà chưa chọn proxy thì các nguồn dùng proxy dừng và báo "Chưa chọn proxy".

Lịch sử (trang, IP ra, thời điểm, mã HTTP) lưu ở `source-history.json` trong thư mục cấu hình, giữ 24 giờ, cùng giờ hết chặn của từng IP và bản ghi bị chặn gần nhất của mỗi nguồn (IP, mã HTTP, `m`, `h`, đề xuất, đã xử lý chưa), và IP mỗi nguồn đang bám. Nhờ vậy tắt mở app không làm n2a quên một IP đã gần chạm giới hạn giờ. File hỏng hay thiếu thì coi như chưa có lịch sử.

### Khi không còn IP

| Tình huống | n2a làm gì |
|---|---|
| Đang kiểm danh sách | Chờ, hiện "Đang kiểm proxy…" |
| Mọi IP đã chạm giới hạn | Chờ, hiện "Đã đạt giới hạn tải, tiếp tục lúc 10:52"; không giữ hàng chờ của trang |
| Mọi IP đều lỗi | Dừng nguồn (xem Khi nào dừng), nêu giờ IP sớm nhất dùng lại được; nhắc nạp thêm proxy |
| Danh sách trống | Dừng nguồn, báo "Chưa có proxy nào" |
| Tìm kiếm, đề xuất, xem truyện mà phải chờ hơn 10 giây | Báo ngay, không để màn hình treo |

Không bao giờ tự quay về IP nhà. Muốn vậy, người dùng tắt proxy của nguồn đó, hoặc tắt công tắc của việc đó.

## Màn hình

Cài đặt, mục **Nguồn truyện** (đã có) thêm giới hạn và proxy cho từng nguồn; mục mới **Proxy** giữ danh sách:

```
truyenhh.com                                      [x] Bật nguồn
  Mỗi IP tối đa  [  5] lượt/giây  [    ] lượt/phút  [    ] lượt/giờ
  ⚠ Đề xuất: 16 lượt/phút. IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt.
    [Áp dụng]  [Áp dụng và tiếp tục]  [Bỏ qua]
  [x] Dùng proxy                                  [Về mặc định]

Cách dùng:  ( ) Cố định một proxy   (•) Lần lượt   ( ) Mỗi lượt gọi

Danh sách proxy                      24 sẵn sàng · 3 bị chặn · 11 hỏng
  1  1.2.3.4:8000   ● khả dụng · VN · 0,4 giây                [Kiểm tra] [Xoá]
     Đang dùng: [webnovel.vn ×] [+ Nguồn]
     ⚠ truyenhh.com: Gọi quá nhanh (429), dùng lại lúc 10:38
  2  5.6.7.8:1080   ● khả dụng · VN · 0,9 giây                [Kiểm tra] [Xoá]
     Đang dùng: [truyenhh.com ×] [+ Nguồn]
  3  9.8.7.6:3128   ○ không khả dụng · Quá giờ · 10:21        [Kiểm tra] [Xoá]
  [ Dán proxy, mỗi dòng một cái ]                            [Thêm]
  [Nạp từ file .txt] [Mở thư mục] [Kiểm tra tất cả] [Xoá proxy hỏng]

Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.
```

- Hình trên là chế độ Lần lượt. **Cố định:** mỗi dòng có nút chọn tròn thay cho nhãn. **Mỗi lượt gọi:** không có dòng "Đang dùng".
- **Dòng lỗi (⚠) hiện ở cả ba chế độ**, cập nhật ngay trong lúc tải: nguồn nào, tên lỗi, giờ dùng lại. Mỗi nguồn đang lỗi trên IP đó một dòng. Hết giờ lỗi thì tự mất.
- Bấm × ở nhãn thì nguồn chuyển sang IP kế tiếp.
- Đầu mục Proxy có ba công tắc "Dùng proxy cho": Discover, Tải mục lục, Tải chương.
- Mặc định: proxy tắt ở mọi nguồn. Mỗi proxy ghi rõ đang bị nguồn nào chặn và đến giờ nào.
- Thông báo IP bị chặn hiện ở màn hình truyện, Thư viện và Cài đặt.
- Màn hình truyện dùng dòng trạng thái của tài liệu kia, thêm "Đang kiểm proxy…" và "Đã đạt giới hạn tải, tiếp tục lúc…".
- Tắt hay bật proxy của một nguồn có hiệu lực từ lượt gọi kế tiếp.

## Dữ liệu

- Danh sách proxy ở `proxies.txt`. `config.json` thêm `sources.<id>.limit` (`perSecond`, `perMinute`, `perHour`; chỉ có khi người dùng đã đặt) và `sources.<id>.proxy`; nhóm `proxy` có `mode` (`fixed`, `sequential`, `perRequest`) `fixed` (dòng đã chọn, không kèm mật khẩu) và `use` (việc nào đi qua proxy). Giá trị sai hay thiếu thì dùng mặc định của nguồn.
- Không đổi schema thư viện: dấu dừng dùng bảng `source_stops` của tài liệu kia; chi tiết IP bị chặn và đề xuất nằm trong `source-history.json`.
- Mật khẩu proxy nằm dạng chữ trong `proxies.txt`, như key của provider trong `config.json` hiện nay. Giao diện chỉ nhận bản đã che. File xuất cài đặt giữ nguyên định dạng, không mang theo giới hạn hay cài đặt proxy.
- Log ghi: IP ra, nước, mã HTTP, lý do đổi IP, kết quả mỗi đợt kiểm. Không ghi tài khoản hay mật khẩu.
- Ảnh bìa theo công tắc Discover: bật thì cũng đi qua proxy, kể cả khi nằm ở tên miền khác. Nút mở trang nguồn dùng trình duyệt nên vẫn là IP nhà.

## Kiểm thử

- Giới hạn với đồng hồ giả: cửa sổ 1 giây, 60 giây và 60 phút, mặc định 5 lượt/giây rải đều 0,2 giây, config không chứa mặc định, đổi giới hạn giữa chừng, lịch sử còn sau khi mở lại, nguồn không proxy, ô trống.
- Đề xuất: từng dòng của bảng, đủ cả ba ô giây, phút, giờ, làm tròn, giới hạn đã ở mức thấp nhất. Đề xuất ở Cài đặt cập nhật khi IP bị chặn, và mất đúng lúc. **Không đường nào ghi giới hạn mà không qua lệnh của người dùng.**
- Chế độ: từng ô của bảng ba chế độ; gán nguồn khi đang tải; nhãn chuyển khi nhảy IP; quay vòng cuối danh sách; đổi chế độ giữa chừng rồi đổi lại; xoá dòng đang được dùng (nguồn nhảy sang dòng kế; Cố định thì báo chưa chọn proxy).
- Đếm theo chế độ: cùng lịch sử của một IP thì ra cùng đề xuất ở mọi chế độ (một IP gọi chậm hơn vì chia lượt với IP khác thì `m` nhỏ hơn, nên đề xuất có thể thấp hơn, đó là đúng); IP khác gọi nhiều hơn vài lượt không làm mất đề xuất; trang giới hạn cả nguồn.
- Pool: hai proxy chung IP ra đếm chung, bị chặn theo từng trang, lỗi sau 3 lần gọi hỏng liền, kể cả thuộc các yêu cầu khác nhau, pool cạn, `{session}`.
- Khi nào dừng: đếm đúng số lần gọi trên từng IP ở mỗi chế độ, với danh sách 1, 2 và 3 IP; vòng lại gặp IP đã lỗi; IP hết giờ lỗi được dùng lại; 3 lần gọi cách nhau đúng nhịp giới hạn giây, không chờ `Retry-After`; mất mạng không làm proxy nào bị đánh dấu; 403 không thử lại; 5xx và `robots.txt` dừng ngay; dừng rồi thì không gọi thêm; áp dụng đề xuất khi đang tải; ba nút; thông báo còn sau khi mở lại app; chương vẫn `chua-tai`.
- Danh sách: các dạng dòng, dòng sai, trùng, ghi chú được giữ, file đổi khi app đang chạy, file không có.
- Client: mỗi dòng của bảng kết quả; **việc bật proxy không bao giờ gọi thẳng**, kể cả khi pool rỗng, ảnh bìa và `robots.txt`.
- Vận chuyển: proxy giả chạy tại máy cho HTTP và SOCKS5, có mật khẩu, 407, đứt giữa chừng, chứng chỉ sai bị từ chối.
- Mật khẩu không có trong API trả về giao diện, log, file xuất.
- E2e: máy chủ giả trả 429 sau 20 lượt theo từng IP ra. Chế độ Cố định với giới hạn mặc định thì bị dừng, thông báo và Cài đặt cùng hiện đề xuất 16 lượt/phút; bấm áp dụng thì tải tiếp được. Năm IP ở chế độ Mỗi lượt gọi thì 60 chương xong, không bị dừng. Chế độ Lần lượt: gán nguồn sang IP khác và nhãn chuyển đúng.
- Không test nào gọi proxy hay trang thật.
- **Tách phần giả và phần thật** (người dùng quyết định 2026-12-31): toàn bộ tính năng, kể cả màn hình proxy, làm và thử bằng trang giả, proxy giả và mô phỏng, chạy trên GitHub runner. Việc cần proxy thật hay trang thật chạy sau, trên máy người dùng, theo [kế hoạch chạy thật](../plans/2026-12-31-proxy-nguon-truyen-chay-that.md): tối đa 60 chương truyenhh.com qua proxy, chế độ Mỗi lượt gọi, 15 lượt/phút, không lưu nội dung, dừng ngay khi gặp 429 hoặc 403, và chỉ khi người dùng đồng ý. Không merge trước khi có kết quả đó.
- `npm test` không nối được ra ngoài máy; trên GitHub Actions, code nguồn truyện và proxy chỉ nối được loopback.

## Thành phần

**Thêm mới**

| Thành phần | Việc |
|---|---|
| `src/core/sources/limits.ts` | Kiểu giới hạn, hằng số mặc định, tính một IP còn được gọi không và đến khi nào |
| `src/core/sources/history.ts` | Lịch sử gọi theo trang và IP, giờ hết chặn, bản ghi bị chặn và đề xuất, đọc ghi `source-history.json` |
| `src/core/sources/suggest.ts` | Tính đề xuất từ lịch sử. Hàm thuần, không ghi gì |
| `src/core/proxy/*` | `parse`, `store`, `check`, `pool`, `transport` (mục Kiến trúc) |
| `src/core/proxy/modes.ts` | Ba chế độ: từ danh sách, trạng thái và lịch sử, trả IP cho lượt gọi kế tiếp. Hàm thuần |
| `src/renderer/src/SourceBlockedNotice.tsx` | Thông báo IP bị chặn, đề xuất và ba nút; dùng ở ba màn hình |
| `src/renderer/src/ProxySettings.tsx` | Chọn chế độ, danh sách proxy, nhãn và gán nguồn trong Cài đặt |
| `scripts/try-proxy-source.mjs` | Script chạy thử tay 60 chương |
| `scripts/e2e/lib/proxy-server.mjs`, `scripts/e2e/flows/source-limit.mjs` | Proxy giả và luồng e2e |

**Sửa** (tên theo kế hoạch của tài liệu kia)

| Thành phần | Sửa gì |
|---|---|
| `src/core/sources/http.ts` | **Bỏ `minGapMs` và khoảng cách 1 giây**; trước mỗi lượt đọc giới hạn của nguồn từ cấu hình; mượn IP; ghi lịch sử; thử lại 2 lần rồi để chế độ quyết định IP kế hoặc dừng |
| `src/core/sources/errors.ts` | `SourceLimited`, `SourceRefused` mang theo IP và đề xuất |
| `src/core/sources/types.ts`, ba file nguồn, `downloads.ts` (ảnh bìa) | Truyền mã nguồn theo mỗi lượt gọi; `SourceWait` thêm loại chờ giới hạn và chờ kiểm proxy |
| `src/core/sources/config.ts` | Đọc, ghi giới hạn và ô dùng proxy |
| `src/core/library/source-stop.ts` | Không tự bỏ dấu dừng khi sang ngày mới nếu IP bị chặn chưa được xử lý |
| `src/main/controller.ts`, `api.ts`, `src/renderer/src/api.ts` | Truyền hàm đọc giới hạn vào `PoliteClient`, bỏ biến `N2A_SOURCE_MIN_GAP_MS`; tạo pool; lệnh đổi chế độ, chọn proxy, gán nguồn cho IP, lưu giới hạn, áp dụng và bỏ qua đề xuất, tiếp tục kèm giới hạn mới, quản lý danh sách proxy |
| `src/main/queue-notify.ts`, `index.ts`, `oplog.ts` | Thông báo hệ thống khi IP bị chặn; log |
| `SettingsScreen.tsx`, `StoryScreen.tsx`, `LibraryScreen.tsx`, `DiscoverScreen.tsx`, `view.ts` | Ô giới hạn và đề xuất trong Cài đặt, chỗ hiện thông báo, câu trạng thái |
| `package.json` | `undici` thành dependency chính |
| `scripts/e2e/` | Bỏ `N2A_SOURCE_MIN_GAP_MS` ở các máy chủ giả và luồng đang dùng |

**Không đụng tới:** TTS, AI, cập nhật app, hàng chờ audio, cách phân tích trang của từng nguồn, định dạng file xuất cài đặt.

**Thứ tự làm:** (1) giới hạn, lịch sử, đề xuất và thông báo, chạy với IP nhà; (2) proxy và pool; (3) mô phỏng; (4) màn hình proxy, e2e; (5) chạy thật trên máy người dùng, rồi mới merge.

## Tài liệu cần sửa kèm

`docs/ROADMAP.md` (§3 và dòng "Tải dồn dập"), `docs/nghiep-vu.md` (BR-11: bỏ "cách nhau tối thiểu 1 giây"), `docs/thiet-ke-he-thong.md`, `AGENTS.md`, và câu "vượt chặn bot, giả mạo để lách giới hạn của nguồn" ở mục Không làm của [spec định hướng](2026-12-13-dinh-huong-moi-design.md): đổi thành "Vượt khoá, giả mạo user-agent hay trình duyệt. Được đổi IP qua proxy khi người dùng bật cho nguồn đó."

## Để người làm tự quyết

Tên hàm và kiểu, cách `PoliteClient` biết lượt gọi thuộc nguồn nào, cách đóng kết nối cũ khi đổi IP, câu chữ chi tiết.

## Rủi ro

- **Trang có thể đã chặn sẵn IP miễn phí.** Khi đó 403 làm hết danh sách rất nhanh rồi dừng nguồn. Lần thử tay cho biết trước điều này.
- Trang có thể tính giới hạn theo cách khác (phạt dài dần, giới hạn cả ngày). Khi đó đề xuất kém chính xác và có thể phải chỉnh vài lần.
- Giới hạn đặt quá cao thì Lần lượt và Mỗi lượt gọi có thể làm cả danh sách bị chặn trước khi dừng. Dòng báo nhỏ và đề xuất cập nhật ngay từ IP đầu tiên để người dùng kịp chỉnh.
- Danh sách dài mà proxy hỏng nhiều thì một yêu cầu có thể mất vài phút mới đi tới kết luận dừng.
- **Mặc định 5 lượt/giây nhanh hơn hiện nay khoảng 4 lần với truyenhh.com**, trang đã từng chặn sau khoảng 20 chương ở nhịp 1 giây.
- **Không chờ nghĩa là dừng sớm hơn.** Nguồn chỉ có một IP (Cố định, hoặc IP nhà) sẽ dừng khoảng 1 giây sau lần 429 đầu tiên và chờ người dùng bấm. Trước đây n2a chờ 1–2 phút rồi tự tải tiếp được thêm một đoạn.
- Thử lại ngay sau 429 có thể khiến trang kéo dài thời gian chặn IP đó.
- Proxy miễn phí có thể thuộc máy của người không biết mình đang cho dùng nhờ; chính ProxyScrape cảnh báo proxy có thể bị nhiễm.
- Proxy miễn phí chết nhanh và app không tự bổ sung, nên danh sách miễn phí phải được nạp lại thường xuyên.
- Với xtruyen.vn, trang có thể nhận ra bot chứ không chỉ IP; proxy có thể không đủ.
