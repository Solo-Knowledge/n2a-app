### Task 2: Giới hạn và cấu hình

**Files:**
- Create: `src/core/sources/limits.ts`, `src/core/sources/limits.test.ts`
- Modify: `src/core/sources/config.ts`
- Test: `src/core/sources/config.test.ts`, test của `src/core/providers/transfer.ts`

**Interfaces:**
- Produces:

```ts
// limits.ts
export type SourceLimit = { perSecond: number | null; perMinute: number | null; perHour: number | null };
export type LimitField = keyof SourceLimit;
export const DEFAULT_LIMIT: SourceLimit; // 5, null, null
export const LIMIT_MAX: Record<LimitField, number>; // 100, 6000, 360000; the minimum is 1
/** Earliest time the next call may start (<= now: at once). `calls`: start times, ascending. `retry`: only perSecond holds it. */
export function nextCallAt(limit: SourceLimit, calls: readonly number[], now: number, retry?: boolean): number;
// config.ts
export function sourceLimit(id: string, env?: Env): SourceLimit; // the user's fields over DEFAULT_LIMIT
export function sourceLimitIsDefault(id: string, env?: Env): boolean;
export function setSourceLimit(id: string, patch: Partial<SourceLimit> | null, env?: Env): Promise<void>; // null removes `limit`
export function sourceUsesProxy(id: string, env?: Env): boolean; // default false
export function setSourceUsesProxy(id: string, on: boolean, env?: Env): Promise<void>;
```

- [ ] **Step 1: Viết test hỏng.**
  - `nextCallAt`: `(5,–,–)`, `calls=[1000]`, `now=1050` → `1200`; `calls=[]` → `<= now`. `perSecond: 3` cách `334` ms.
  - `perMinute: 2`, `calls=[0, 10_000]`, `now=20_000` → `60_000`; `now=60_000` → được gọi. `perHour` tương tự với `3_600_000`. Ba ô cùng đặt thì lấy giờ muộn nhất.
  - `retry: true` bỏ qua phút và giờ, vẫn giữ giây. Cả ba ô `null` → luôn được gọi.
  - `calls after now are ignored` (Review Focus 3): `calls=[now + 7_200_000]` → `<= now`.
  - Cấu hình: chưa đặt gì → `DEFAULT_LIMIT` và file không có khoá `limit`. Đặt `{ perMinute: 16 }` → file chỉ có `perMinute`, `sourceLimit` trả `{5,16,null}`. Đặt `{ perSecond: null }` → không giới hạn giây, không quay về 5. `null` xoá `limit`, giữ `enabled` và `proxy`.
  - Giá trị sai trong file (`0`, `1.5`, `"16"`, quá mức) → ô đó dùng mặc định. `setSourceLimit` với các giá trị đó → `InputError`, file không đổi.
  - `transfer`: xuất cài đặt khi có `limit`, `proxy` và nhóm `proxy` → file xuất không chứa ba thứ đó.
- [ ] **Step 2:** `npx vitest run src/core/sources src/core/providers`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces; ghi qua `updateUserConfig` như `setSourceEnabled`.
- [ ] **Step 4:** Chạy lại lệnh Step 2 và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sources): giới hạn tải theo giây, phút, giờ cho từng nguồn`.

