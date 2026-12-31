### Task 8: Đọc và ghi danh sách proxy

**Files:**
- Create: `src/core/proxy/{parse,store}.ts`, `src/core/proxy/{parse,store}.test.ts`

**Interfaces:**
- Produces:

```ts
// parse.ts
export type ProxyLine = { id: string; scheme: "http" | "socks5"; host: string; port: number; user: string; pass: string; session: boolean; lineNo: number };
export type BadLine = { lineNo: number; shown: string; why: string }; // shown: no password
export const MAX_PROXIES = 500;
export function parseProxies(text: string): { lines: ProxyLine[]; bad: BadLine[] };
export function withSession(p: ProxyLine, code: string): ProxyLine; // fills {session} in user, pass
export function newSessionCode(): string; // 8 letters and digits
// store.ts
export class ProxyStore {
  constructor(dir: string);
  readonly file: string; // proxies.txt
  read(): { lines: ProxyLine[]; bad: BadLine[] }; // a missing file is an empty list
  add(text: string): Promise<{ added: number; duplicate: number; bad: BadLine[] }>;
  remove(ids: string[]): Promise<void>;
  watch(onChange: () => void): () => void;
}
```

  `id` là `scheme://user@host:port`, không có mật khẩu; cũng là giá trị của `proxy.fixed`.

- [ ] **Step 1: Viết test hỏng.**
  - `1.2.3.4:8080` → `http`; bốn dạng dòng của spec; ký tự mã hoá `%40` trong tài khoản; dòng trống và `#` bỏ qua; CRLF; BOM ở đầu file.
  - Sai, đúng số dòng và lý do: `socks4://…` (`SOCKS4 không được hỗ trợ`), `https://…`, thiếu cổng, cổng 70000, dòng không phải địa chỉ (`xin chào`). Trùng `id` tính một. Dòng 501 vào `bad` (`Quá 500 proxy`).
  - `no password in id, bad lines or error text`, kể cả dòng sai có mật khẩu.
  - `add`, `remove` giữ nguyên ghi chú, dòng sai và thứ tự; file thiếu xuống dòng cuối vẫn đúng. File quyền `0600` trên Linux.
  - `watch` báo khi file bị sửa, bị thay bằng rename, bị xoá, và khi file mới được tạo.
- [ ] **Step 2:** `npx vitest run src/core/proxy`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `watch` theo dõi thư mục (`fs.watch`), gộp 200 ms, chỉ báo khi nội dung file thật sự đổi.
- [ ] **Step 4:** Chạy lại và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(proxy): danh sách proxies.txt`.

