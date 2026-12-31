### Task 3: Lịch sử gọi

**Files:**
- Create: `src/core/sources/history.ts`, `src/core/sources/history.test.ts`

**Interfaces:**
- Consumes: `Suggestion` (kiểu, khai báo trong `suggest.ts` ở task này, hàm ở Task 4).
- Produces:

```ts
// suggest.ts
export type Suggestion =
  | { kind: "set"; field: LimitField; value: number; wholeSource: boolean }
  | { kind: "keep"; reason: "refused" | "few-calls" | "shared-ip" | "lowest" };
// history.ts
export const HOME_IP = "home";
export type FaultKind = "limited" | "refused" | "connect" | "timeout" | "cert" | "auth";
/** host null = every site; until null = until the proxy line is edited. */
export type Fault = { ip: string; host: string | null; source: string; kind: FaultKind; at: number; until: number | null };
export type BlockRecord = { source: string; host: string; ip: string; status: number; at: number; m: number; h: number; suggestion: Suggestion; dismissed: boolean };
export class SourceHistory {
  /** file null = memory only. A missing or broken file is an empty history. */
  static load(file: string | null, o?: { now?: () => number; saveDelayMs?: number }): SourceHistory;
  recordCall(host: string, ip: string, at: number, ok: boolean): void;
  calls(host: string, ip: string): readonly number[]; // start times of the last 60 min, ok or not
  facts(host: string, ip: string, at: number): { m: number; h: number; last10: number; otherBestHour: number }; // ok calls only
  crowd(host: string, at: number): { blockedEarly: number; lastMinute: number };
  addFault(f: Fault): void;
  faultOf(ip: string, host: string): Fault | null; // a running one, for this host or every host
  faults(): Fault[];
  removeFault(f: Fault): void;
  setBlock(b: BlockRecord): void;
  blockOf(source: string): BlockRecord | null;
  dismissBlock(source: string): void;
  bound(source: string): string | null;
  setBound(source: string, proxyId: string | null): void;
  flush(): Promise<void>;
}
```

- [ ] **Step 1: Viết test hỏng.**
  - `calls` chỉ giữ 60 phút, đúng thứ tự, tách theo host và theo IP.
  - `facts`: 20 lượt tốt trong 60 giây và 40 lượt trước đó trong giờ → `m=20, h=60`; lượt lỗi không tính; `last10` đếm 10 giây cuối.
  - `otherBestHour`: IP khác gọi 30 lượt trong một giờ, 20 giờ trước → `30`; giờ có lần bị chặn thì không tính; quá 24 giờ thì mất; không lấy chính IP đang hỏi.
  - `crowd`: ba IP bị chặn trong 10 phút, `h` là 0, 2, 3 → `blockedEarly = 3`; IP có `h = 4` không tính; cùng một IP hai lần tính một.
  - `faultOf`: hết giờ → `null`; `host: null` khớp mọi host; lỗi ở host này không khớp host khác.
  - Ghi, `flush`, `load` lại: `calls`, `faults`, `blockOf`, `bound` giống hệt. File rác → rỗng, không ném lỗi.
  - `a day at 3 calls a second keeps the file under 1 MB`: 259.200 lượt với đồng hồ giả.
- [ ] **Step 2:** `npx vitest run src/core/sources/history.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Lượt gọi giữ từng cái trong 60 phút; phần cũ hơn chỉ giữ số lượt tốt theo từng phút trong 24 giờ, kèm cờ phút đó có bị chặn không. Ghi file tạm rồi rename, tuần tự, gộp trong `saveDelayMs` (mặc định 5000); `addFault`, `setBlock`, `setBound` ghi ngay. Lỗi ghi file không làm hỏng việc tải.
- [ ] **Step 4:** Chạy lại và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sources): lịch sử lượt gọi theo trang và IP`.

