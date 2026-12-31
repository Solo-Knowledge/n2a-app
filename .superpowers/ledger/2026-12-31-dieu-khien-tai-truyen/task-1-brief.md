### Task 1: Client thử lại 2 lần và nói rõ loại lỗi

**Files:**
- Modify: `src/core/sources/http.ts`, `src/core/sources/errors.ts`, `src/core/sources/types.ts`, ba file nguồn (truyền `onWait`)
- Test: `src/core/sources/http.test.ts`

**Interfaces:**
- Produces, trong `errors.ts`:
  - `class SourceTransient` thêm `readonly status: number | null` (tham số thứ ba, mặc định `null`).
  - `class SourceLimited extends SourceTransient`, `code = "SourceLimited"`, `status = 429`, `readonly retryAt: number | null` (epoch ms). Constructor `(sourceName: string, retryAt: number | null)`. Message: `` `${sourceName} đang giới hạn lượt tải (HTTP 429)` `` + (`, nên thử lại sau HH:MM.` theo giờ máy, hoặc `.` khi `null`).
- Produces, trong `types.ts`: `type SourceWait = { attempt: 1 | 2; until: number; status: number | null }`; `SourceCtx` thêm `onWait?: (w: SourceWait) => void`.
- Produces: `PoliteClientOptions` bỏ `backoffMs`, thêm `networkBackoffMs?: number[]` (`[5000, 15000]`) và `limitBackoffMs?: number[]` (`[30000, 60000]`). `getText`/`getBytes` nhận thêm `onWait` trong `ReqOpts`.

- [ ] **Step 1: Viết test hỏng.** Sửa các test cũ đang chờ dãy 5/15/45/120 và thêm:

```ts
const limited = (after?: string) => new Response("", { status: 429, headers: after ? { "retry-after": after } : {} });
const bg = { priority: "background" as const };

test("429: three requests in all, waiting what the site asks", async () => {
  const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("60")));
  const waits: SourceWait[] = [];
  const e = await r.client.getText(A, { ...bg, onWait: (w) => waits.push(w) }).catch((x) => x);
  expect(e).toBeInstanceOf(SourceLimited);
  expect(r.calls.filter((c) => c.url === A)).toHaveLength(3);
  expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([60_000, 60_000]);
  expect(waits.map((w) => [w.attempt, w.status])).toEqual([[1, 429], [2, 429]]);
});
test("429 without Retry-After waits 30 then 60 s and names no time", async () => {
  const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited()));
  const e = await r.client.getText(A, bg).catch((x) => x);
  expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([30_000, 60_000]);
  expect(e.retryAt).toBeNull();
});
test("Retry-After over 120 s: one request, no sleep, retryAt set", async () => {
  const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("240")));
  const e = await r.client.getText(A, bg).catch((x) => x);
  expect(r.calls.filter((c) => c.url === A)).toHaveLength(1);
  expect(e.retryAt).toBeGreaterThanOrEqual(240_000);
});
```

  Thêm các test, mỗi test một khẳng định chính:
  - `5xx and network errors wait 5 then 15 s, then SourceTransient with the status`: 3 lượt gọi; `status` là 503, hoặc `null` khi lỗi mạng.
  - `Retry-After as an HTTP date is honoured; garbage or a negative number counts as absent`: chờ đúng khoảng tới ngày đó; `"abc"` và `"-5"` cho dãy `[30_000, 60_000]`.
  - `robots.txt follows the same two retries`: 429 ở `robots.txt`, 3 lượt gọi `robots.txt`, 0 lượt gọi trang.
  - `an interactive request asked to wait over 10 s fails at once; 10 s or less is waited`: header `"11"` cho 1 lượt gọi và `SourceLimited`; `"10"` thì chờ rồi thành công.
  - `a waiting background request does not hold the lane`: lượt nền gặp 503 và đang chờ, lượt `interactive` khác trang chạy xong trước khi lượt nền gọi lần 2. Khoảng cách 1000 ms vẫn giữ.
  - `while the site's Retry-After is running, an interactive request fails without a request`: sau 429 với `"60"`, lượt `interactive` nhận `SourceLimited` và không thêm vào `calls`. Lượt nền không bị luật này chặn.
  - `abort while waiting rejects at once with AbortError`.
- [ ] **Step 2:** `npx vitest run src/core/sources/http.test.ts`. Expected: các test mới FAIL.
- [ ] **Step 3: Sửa client.** Vòng lặp thử lại nằm ngoài lane: lấy lane, gọi một lần (gồm `robots.txt` khi cần và các bước chuyển hướng), trả lane, rồi mới ngủ và xếp hàng lại. `robots.txt` và trang đếm số lần riêng. `Lane` thêm `restUntil`, đặt khi 429 có `Retry-After`. Bỏ `MAX_RETRY_AFTER_MS` kiểu cắt ngắn.
- [ ] **Step 4:** Ba nguồn truyền `onWait: ctx.onWait` trong lời gọi `getText`.
- [ ] **Step 5:** `npx vitest run src/core/sources src/core/library && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(sources): thử lại 2 lần, chờ đúng thời gian trang yêu cầu`.

