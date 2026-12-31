### Task 7: Giao diện phần 1 và e2e với IP nhà

**Files:**
- Create: `src/renderer/src/SourceBlockedNotice.tsx`, `scripts/e2e/flows/source-limit.mjs`
- Modify: `view.ts`, `SettingsScreen.tsx`, `StoryScreen.tsx`, `LibraryScreen.tsx`, `DiscoverScreen.tsx`, `StoryDetail.tsx`, `styles.css`; `scripts/e2e/lib/{harness,fixture-server,truyenhh-server,metruyenchu-server}.mjs`, `flows/{run-all,discover,source-check,source-stop}.mjs`, `packaged.mjs`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: Task 6.
- Produces, trong `view.ts`:

```ts
export function blockedNotice(stop: SourceStopView, o: { limit: SourceLimit; ipCount: number; canPickProxy: boolean }, clock: (ms: number) => string): { title: string; lines: string[]; actions: ("apply" | "edit" | "keep" | "pick-proxy")[] };
export function switchedText(e: { name: string; from: string; to: string; kind: FaultKind }): string;
```

  `SourceStopView` là một phần tử của `sourceStops()`. `canPickProxy` đúng khi nguồn dùng proxy ở chế độ Cố định; tới Task 14 luôn là `false`.

- Produces: `harness.mjs` có `fastSources(cfgDir)`, ghi `perSecond: 100` cho mọi nguồn vào `config.json`, thay `N2A_SOURCE_MIN_GAP_MS`.

- [ ] **Step 1: Viết test hỏng** cho câu chữ:

| Trường hợp | Chữ |
|---|---|
| Chuyển IP | `truyenhh.com chặn IP 1.2.3.4, chuyển sang 5.6.7.8`; lỗi kết nối: `Không kết nối được qua 1.2.3.4, chuyển sang 5.6.7.8` |
| Tiêu đề thông báo dừng | nhiều IP: `Đã dừng tải từ truyenhh.com: cả 15 IP đều bị chặn`; một IP: `Đã dừng tải từ truyenhh.com: IP nhà bị chặn` |
| Các dòng của thông báo | `Gần nhất: IP 1.2.3.4 (HTTP 429), sau 20 lượt trong 1 phút.` · `suggestionText` · `IP sớm nhất dùng lại được lúc 10:38.` |
| Chờ giới hạn / kiểm | `Đã đạt giới hạn tải, tiếp tục lúc 10:52` / `Đang kiểm proxy…` |
| Dừng `broken` / `proxy` | `truyenhh.com đang hỏng (HTTP 503)` / nguyên văn `message` |

  `actions` có `apply` chỉ khi đề xuất là `set`, `pick-proxy` chỉ khi `canPickProxy`. Bỏ các câu "thử lại lần 1/2" của nhánh trước.
- [ ] **Step 2:** `npx vitest run src/renderer`. Expected: FAIL. Cài `view.ts`, chạy lại. Expected: PASS.
- [ ] **Step 3: Cài đặt, thẻ Nguồn truyện.** Mỗi nguồn: ba ô số (trống là không giới hạn), lỗi nhập hiện tại ô, **Về mặc định**, và khối đề xuất với **Áp dụng**, **Áp dụng và tiếp tục** (khi nguồn dừng), **Bỏ qua**. Tải lại khi có `sources-changed`, không ghi đè ô đang gõ.
- [ ] **Step 4: `SourceBlockedNotice`** ở Thư viện, màn hình truyện (chỉ nguồn của truyện) và Cài đặt; `role="alert"`; nút theo `blockedNotice().actions`; "Tự chỉnh…" mở Cài đặt ở đúng nguồn. `source-ip` hiện thành dòng nhỏ `role="status"`, chỉ giữ dòng mới nhất của mỗi nguồn. Discover: nút Thử lại gọi `retrySource` trước khi tải lại.
- [ ] **Step 5: E2e.** Máy chủ giả đếm theo `req.socket.remoteAddress`: `setLimitPerIp({ calls: 20, retryAfter: 300 } | null)`. Luồng `source-limit`, giới hạn mặc định:
  1. Lưu truyện 40 chương → thông báo dừng; Cài đặt và thông báo cùng ghi `16 lượt/phút`. Đợi 3 giây, số lượt gọi không tăng.
  2. Mở lại app: vẫn dừng, thông báo còn.
  3. `setLimitPerIp(null)`, bấm **Áp dụng và tiếp tục**: `config.json` có `perMinute: 16`; hiện `Đã đạt giới hạn tải`.
  4. Trong Cài đặt đặt 6000 lượt/phút: tải tiếp trong vòng 5 giây, không cần mở lại app, và xong 40 chương (Review Focus 2).
- [ ] **Step 6:** `npm run build:app && npm run build:e2e-tools && node scripts/e2e/flows/source-limit.mjs && npm run test:e2e:flows` (không có màn hình thì `xvfb-run -a`). Expected: mọi dòng `ok`. `git grep N2A_SOURCE_MIN_GAP_MS -- scripts` không ra dòng nào.
- [ ] **Step 7: Commit** `feat(ui): giới hạn, đề xuất và thông báo nguồn bị chặn`.

---

## Phần 2: Proxy

