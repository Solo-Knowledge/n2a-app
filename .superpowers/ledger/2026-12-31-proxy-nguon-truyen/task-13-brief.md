### Task 13: Mô phỏng tải hàng nghìn chương

Thay cho việc dò trên trang thật: chạy `PoliteClient`, `ProxyPool`, `SourceHistory` thật với trang giả, proxy giả và đồng hồ giả, không mở socket nào.

**Files:**
- Create: `src/core/proxy/sim/{world,sim-client}.ts`, `src/core/proxy/sim/sim.test.ts`

**Interfaces:**
- Consumes: Task 5, 11.
- Produces:

```ts
export type SiteModel =
  | { kind: "window"; calls: number; windowMs: number; penaltiesMs: number[]; perSource?: boolean } // penalty grows with each block of an IP
  | { kind: "refuse"; status: 403 };
export type SimProxy = { ip: string; ms: number; state: "ok" | "dead" | "slow" | "bad-cert" | "auth"; diesAt?: number };
export type SimResult = { done: number; stopped: Error | null; minutes: number; calls: { at: number; ip: string; status: number | null; retry: boolean }[]; suggestion: Suggestion | null };
export function simulate(o: { site: SiteModel; proxies: SimProxy[]; mode: ProxyMode; limit: SourceLimit; chapters: number; offline?: [from: number, to: number]; seed?: number }): Promise<SimResult>;
```

  Trang giả chuẩn `TRUYENHH`: 20 lượt trong 60 giây, trả lời 300 ms, phạt 60, 120, 240, 480 giây kèm `Retry-After`. Đây là số suy ra từ log của người dùng, chưa phải luật thật của trang. Danh sách giả chuẩn `FREE_LIST`: 40 dòng, 10 sống ra 7 IP khác nhau, 2 sai chứng chỉ, còn lại chết hoặc quá giờ.

- [ ] **Step 1: Viết test hỏng.**

| Kịch bản | Phải thấy |
|---|---|
| 1.000 chương, 15 IP, Mỗi lượt gọi, 15 lượt/phút | Xong, không có 429, không IP nào quá 15 lượt trong 60 giây bất kỳ |
| 300 chương, 1 IP, Cố định, mặc định | Dừng ở lần chặn đầu, đề xuất `perMinute` 16. Áp dụng, hết giờ phạt rồi tiếp tục: xong, không bị chặn thêm |
| 300 chương, 3 IP, Lần lượt, mặc định | Nhảy A, B, C; dùng lại A nếu đã hết phạt, nếu không thì dừng. Không IP nào bị gọi khi còn lỗi |
| Trang chặn theo cả nguồn (`perSource`), 15 IP | Đề xuất có `wholeSource`, dừng, mỗi IP nhận tối đa 3 lượt lỗi |
| `FREE_LIST`, Mỗi lượt gọi, 10 lượt/phút, 300 chương | Xong; mỗi proxy hỏng nhận tối đa 3 lượt gọi trang trong 30 phút |
| Trang trả 403 cho mọi IP, 15 IP | Đúng 15 lượt gọi rồi dừng |
| Mất mạng 30 giây giữa chừng | Dừng "Mất kết nối mạng", không dòng nào bị loại; tiếp tục thì xong |

- [ ] **Step 2: Viết test bất biến**: 200 cấu hình ngẫu nhiên từ `seed` (PRNG nhỏ tự viết, không thêm dependency; lỗi thì in `seed`). Mọi lần chạy đều phải:
  - Không lượt nào qua IP nhà; mỗi trang tối đa một lượt đang chạy.
  - Không gọi IP đang lỗi; không vượt giới hạn, trừ lần thử lại ở phút và giờ.
  - Không có lượt gọi nào sau khi dừng; luôn kết thúc (xong hoặc dừng), không đứng im.
- [ ] **Step 3:** `npx vitest run src/core/proxy/sim`. Expected: FAIL vì chưa có `simulate`.
- [ ] **Step 4: Cài `simulate`.** Hàng sự kiện theo giờ giả, không `setTimeout` thật. Test lộ lỗi của pool hay client thì sửa ở đó, kèm một test nhỏ cạnh file gốc.
- [ ] **Step 5:** Chạy lại và `npm run typecheck`. Expected: PASS, cả file dưới 30 giây.
- [ ] **Step 6: Commit** `test(proxy): mô phỏng tải qua pool với trang và proxy giả`.

