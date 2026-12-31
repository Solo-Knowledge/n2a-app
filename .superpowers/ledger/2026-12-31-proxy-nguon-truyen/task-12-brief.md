### Task 12: Nối pool vào app

**Files:**
- Modify: `src/core/sources/gate.ts` (`RoutingGate`), `src/main/{controller,api,index,oplog}.ts`, `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Test: `gate.test.ts`, `controller.test.ts`, `oplog.test.ts`

**Interfaces:**
- Consumes: Task 6, 8, 11.
- Produces:

```ts
/** Asks `usesProxy` before every call: the pool for a proxied source, home for the rest. */
export class RoutingGate implements SourceGate { constructor(o: { home: SourceGate; pool: SourceGate; usesProxy: (source: string) => boolean }) }
// commands
proxyState(): { mode: ProxyMode; fixed: string | null; rows: ProxyRow[]; bad: BadLine[]; counts: { ready: number; blocked: number; dead: number } }
setSourceProxy(source: string, on: boolean): void
setProxyMode(mode: ProxyMode): void
setFixedProxy(id: string): void
assignSource(source: string, id: string): void
moveSource(source: string): void
addProxies(text: string): { added: number; duplicate: number; bad: BadLine[] }
importProxyFile(): { added: number; duplicate: number; bad: BadLine[] } | null // null: dialog cancelled
openProxyFolder(): void
removeProxies(ids: string[]): void
removeDeadProxies(): number
checkProxies(ids?: string[]): { offline: boolean }
```

- [ ] **Step 1: Viết test hỏng.**
  - `a proxied source never uses the home fetch`: tải truyện có ảnh bìa ở tên miền khác, `robots.txt`, tìm kiếm, `discoverCover`; với danh sách có proxy, trống, và toàn proxy hỏng. `fetch` nhà được gọi 0 lần.
  - Bật hay tắt proxy của nguồn có hiệu lực từ lượt kế. `proxies.txt` đổi khi app đang chạy → `proxyState` đổi.
  - `adding proxies, changing mode or assigning does not restart a stopped source`.
  - `the password is in no command result, event, log line or export`: chạy mọi lệnh trên với mật khẩu `s3cret-pw`, tìm chuỗi đó trong toàn bộ kết quả.
  - Tham số lạ (`mode` sai, `id` không có, nguồn không có) → `InputError`.
  - Log một dòng cho mỗi đợt kiểm: `["info", "proxy.check", { total, ok, offline }]`.
- [ ] **Step 2:** `npx vitest run src/main src/core/sources/gate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Một `SourceHistory` và một `FaultRules` dùng chung cho hai gate. `N2A_PROXY_CHECK_URL` chỉ có tác dụng khi `N2A_E2E=1`. Thêm mật khẩu proxy vào `secrets` của `OpLog` trong `index.ts`. Đóng pool khi thoát.
- [ ] **Step 4:** `npx vitest run src && npm run typecheck && npm run build:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): nguồn bật proxy tải qua pool`.

