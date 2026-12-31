### Task 11: Pool

**Files:**
- Create: `src/core/proxy/pool.ts`, `src/core/proxy/pool.test.ts`

**Interfaces:**
- Consumes: Task 5 (`SourceGate`, `FaultRules`, `GateEvent`), Task 8, 9, 10.
- Produces:

```ts
export type ProxyRow = {
  id: string; shown: string; session: boolean; // shown: "http://user:•••@1.2.3.4:8000"
  check: "unchecked" | "checking" | CheckResult;
  faults: { source: string; kind: FaultKind; until: number | null }[];
  sources: string[]; // bound here; [] outside sequential
};
export class ProxyPool implements SourceGate {
  constructor(o: {
    history: SourceHistory; rules: FaultRules; now?: () => number;
    limitOf: (source: string) => SourceLimit; nameOf: (source: string) => string;
    settings: () => { mode: ProxyMode; fixed: string | null }; onEvent: (e: GateEvent) => void;
    openTunnel?: typeof openTunnel; checkProxies?: typeof checkProxies; homeIp?: typeof homeIp; // injected in tests
  });
  setLines(lines: ProxyLine[]): void;
  rows(): ProxyRow[];
  check(ids?: string[]): Promise<{ offline: boolean }>; // no ids: every line
  assign(source: string, id: string): void; // InputError for a dead line or one blocked for this source
  moveOn(source: string): void;
  close(): Promise<void>;
}
```

- [ ] **Step 1: Viết test hỏng**, chạy `PoliteClient` thật với pool, đường hầm và đồng hồ giả:
  - `calls per IP until the stop`, `test.each` với danh sách 1, 2, 3 IP luôn trả 429. Cố định: `A×3`. Lần lượt: `A×3 B×3 C×3`. Mỗi lượt gọi: `A B C A B C A B C`. Sau đó là `SourceLimited`, `retryAt` là giờ sớm nhất, và yêu cầu kế không gọi gì.
  - `perRequest: an IP blocked while the others answer is dropped after 3 calls in all`, qua nhiều yêu cầu.
  - 403 ở vòng đầu thì không có mặt ở vòng sau; 5xx dừng sau 3 lượt, không IP nào lỗi.
  - Lỗi cuối là 403 → `SourceRefused`; mọi dòng không nối được → `SourceNoExit("dead")`; danh sách trống → `"empty"`; Cố định chưa chọn → `"not-chosen"`. Không trường hợp nào gọi `fetch` thẳng.
  - `sequential`: nhảy IP phát `switched` và đổi `rows().sources`; IP hết lỗi thì nguồn không tự quay lại; quay vòng dùng lại A khi A đã hết giờ lỗi; `assign` có hiệu lực từ lượt kế, lượt đang chạy vẫn xong; `moveOn` sang dòng kế.
  - `mode changes`: sang Mỗi lượt gọi rồi về Lần lượt → vẫn bám IP cũ; chưa từng bám → IP vừa gọi gần nhất. Xoá dòng đang bám → dòng kế; xoá dòng Cố định → `not-chosen`.
  - Hai dòng cùng IP ra: đếm chung một giới hạn, cùng lỗi. IP bị nguồn này chặn vẫn dùng được cho nguồn kia; `connect` thì lỗi ở mọi nguồn.
  - 407: không gọi lại dù quá 30 phút; sửa mật khẩu dòng đó thì dùng lại.
  - `{session}`: Lần lượt giữ một mã khi chưa lỗi; mỗi lần thử lại một mã mới; Mỗi lượt gọi đổi mã mỗi lượt; 3 mã lỗi liền → cả dòng lỗi.
  - Mất mạng: `two proxies in a row fail to connect, home is offline → SourceTransient "Mất kết nối mạng", no fault left`; mạng còn thì lỗi giữ nguyên. `the only proxy fails and home is offline → no fault` (Review Focus 5).
  - Kiểm: lần đầu cần proxy thì tự kiểm, bắt đầu gọi ngay khi có dòng đầu tiên đạt; `check` đạt thì bỏ dấu `connect`/`timeout`/`cert`, giữ `limited`/`refused`; hết 30 phút thì kiểm lại trước khi dùng; `offline` không đánh dấu dòng nào.
  - `resumeEarly` khi mọi IP lỗi: dùng IP hết lỗi sớm nhất; khi còn IP dùng được: không đổi gì.
  - `rows() has no password`.
  - `same history, same suggestion in every mode`.
- [ ] **Step 2:** `npx vitest run src/core/proxy/pool.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `usableIps` là số IP ra khác nhau không lỗi ở trang đó. `Exit.ip` của dòng `{session}` là `phiên <mã>`, `faultKey` là `id`. Thử mạng khi 2 proxy khác nhau liên tiếp không nối được, hoặc khi dòng dùng được cuối cùng sắp bị đánh dấu; nhớ kết quả "có mạng" 30 giây; mất mạng thì gỡ các dấu `connect`/`timeout` vừa tạo trong chuỗi đó. Giữ một đường hầm cho mỗi dòng, đóng khi dòng bị xoá, đổi mã hoặc `close()`.
- [ ] **Step 4:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(proxy): pool đổi IP, đếm lỗi theo IP`.

