### Task 10: Ba chế độ, hàm thuần

**Files:**
- Create: `src/core/proxy/modes.ts`, `src/core/proxy/modes.test.ts`
- Modify: `src/core/sources/config.ts` (nhóm `proxy`), `config.test.ts`

**Interfaces:**
- Produces:

```ts
// config.ts
export type ProxyMode = "fixed" | "sequential" | "perRequest"; // default perRequest
export function proxySettings(env?: Env): { mode: ProxyMode; fixed: string | null };
export function setProxySettings(patch: Partial<{ mode: ProxyMode; fixed: string | null }>, env?: Env): Promise<void>;
// modes.ts; lines in file order
export type ModeLine = { id: string; ip: string; state: "ok" | "unchecked" | "fault"; freeAt: number }; // freeAt: from nextCallAt
export type ModeInput = { mode: ProxyMode; lines: ModeLine[]; fixed: string | null; bound: string | null; last: string | null; now: number };
export type Pick =
  | { kind: "use"; id: string }
  | { kind: "wait"; until: number }
  | { kind: "check" } // nothing usable yet, some lines unchecked
  | { kind: "none"; reason: "empty" | "not-chosen" | "all-fault" };
export function pickLine(i: ModeInput): Pick;
/** The next line after `from` in a circle that is ok and has another exit IP; null when there is none. */
export function nextLine(lines: ModeLine[], from: string | null): string | null;
```

  `last`: dòng nguồn này gọi gần nhất, là con trỏ của Mỗi lượt gọi.

- [ ] **Step 1: Viết test hỏng**, danh sách A, B, C:
  - Cố định: dùng dòng đã chọn; chạm giới hạn → `wait`; lỗi → `none/all-fault`, không sang dòng khác; chưa chọn hoặc dòng đã bị xoá → `not-chosen`.
  - Lần lượt: chưa bám → dòng `ok` đầu tiên; bám B → B; B chạm giới hạn → `wait`, không nhảy; B lỗi → C; C lỗi → A; tất cả lỗi → `all-fault`.
  - Mỗi lượt gọi: `last` A → B → C → A; bỏ qua dòng lỗi và dòng chạm giới hạn; tất cả chạm giới hạn → `wait` tới giờ sớm nhất; tất cả lỗi → `all-fault`.
  - `nextLine` bỏ qua dòng cùng IP ra với dòng vừa lỗi. Danh sách trống → `empty`. Có dòng `unchecked` mà không có dòng dùng được → `check`, kể cả khi các dòng khác đều lỗi.
  - Mỗi chế độ với danh sách 1 dòng.
  - Cấu hình: thiếu hoặc sai `mode` → `perRequest`; `fixed` không bao giờ chứa mật khẩu.
- [ ] **Step 2:** `npx vitest run src/core/proxy/modes.test.ts src/core/sources/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Chạy lại. Expected: PASS.
- [ ] **Step 4: Commit** `feat(proxy): ba chế độ chọn IP`.

