### Task 4: Đăng ký nguồn, e2e và tài liệu

**Files:**
- Modify: `src/core/sources/index.ts`, `scripts/e2e/flows/run-all.mjs`, `README.md`, `AGENTS.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`
- Create: `src/core/sources/index.test.ts`, `src/core/sources/truyenhh-com.network.test.ts`, `scripts/e2e/flows/discover-truyenhh.mjs`

**Interfaces:**
- Consumes: `makeTruyenhhCom` (Task 3).
- Produces: `builtinSources(env)` trả `[webnovel-vn, truyenhh-com]`. Với `N2A_E2E=1`, nguồn không có biến địa chỉ gốc (`N2A_SOURCE_BASE_WEBNOVEL_VN`, `N2A_SOURCE_BASE_TRUYENHH_COM`) bị bỏ khỏi danh sách. Nhờ vậy e2e không bao giờ gọi trang thật và các flow webnovel cũ không phải sửa.

- [ ] **Step 1: Viết test hỏng**

```ts
const ids = (env: Record<string, string>) => builtinSources(env).map((s) => s.id);
const T = "http://127.0.0.1:5000/";
expect(ids({})).toEqual(["webnovel-vn", "truyenhh-com"]);
expect(ids({ N2A_SOURCE_BASE_TRUYENHH_COM: T })).toEqual(["webnovel-vn", "truyenhh-com"]);
expect(builtinSources({ N2A_SOURCE_BASE_TRUYENHH_COM: T })[1]!.owns(`${T}a/`)).toBe(false);
expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_WEBNOVEL_VN: T })).toEqual(["webnovel-vn"]);
expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_TRUYENHH_COM: T })).toEqual(["truyenhh-com"]);
expect(ids({ N2A_E2E: "1" })).toEqual([]);
```

Run: `npx vitest run src/core/sources/index.test.ts`
Expected: FAIL.

- [ ] **Step 2: Sửa `index.ts`**, rồi chạy `npx vitest run src/core/sources src/main src/core/library`

Expected: PASS.

- [ ] **Step 3: Viết network test** (cùng khuôn `webnovel-vn.network.test.ts`): đề xuất có hàng không rỗng; tìm "tiền nhiệm đều là alpha" có đúng địa chỉ truyện; truyện có 10 chương; chương 1 là `ok` và dài ít nhất 1.000 ký tự.

Run: `npm run test:network -- truyenhh`
Expected: PASS với trang thật.

- [ ] **Step 4: Viết flow `discover-truyenhh.mjs`**

Server nhỏ ngay trong file phục vụ fixture trên 127.0.0.1 (`/`, `/?s=`, trang truyện ngắn, `chuong-1` đến `chuong-10` đều trả `chapter-open.html`, ảnh trả webp nhỏ như `fixture-server.mjs`) và đổi `https://truyenhh.com/` thành địa chỉ của nó. Đặt `N2A_E2E=1`, `N2A_SOURCE_BASE_TRUYENHH_COM`, `N2A_SOURCE_MIN_GAP_MS=20`. Kiểm:
1. Discover hiện "Đề cử hôm nay" và "Truyện hot".
2. Tìm "ngôn triều mộ", mở "Tiền Nhiệm Đều Là Alpha", bấm "Lưu vào thư viện".
3. Trong 60 giây, `library.db` có 10 chương `fetch_state IS NULL`, văn bản bắt đầu bằng "Đoạn giả số 1", và không có job nào.

Thêm `"discover-truyenhh"` ngay sau `"discover"` trong `run-all.mjs`.

- [ ] **Step 5: Build rồi chạy ba flow liên quan**

Run (từng nhóm; ba flow dùng thư mục tạm riêng nên chạy song song được):

```bash
export N2A_OUT_DIR=dist
npm run build:app & npm run build:e2e-tools & wait
for f in discover discover-truyenhh source-check; do N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/$f.mjs > /tmp/n2a-$f.log 2>&1 & done; wait
tail -n 3 /tmp/n2a-discover.log /tmp/n2a-discover-truyenhh.log /tmp/n2a-source-check.log
```

Expected: mỗi log kết thúc bằng `… OK (… ms)`.

- [ ] **Step 6: Cập nhật tài liệu**

- `README.md`: Discover hiện có webnovel.vn và truyenhh.com.
- `AGENTS.md`, mục "Story sources": module, fixture, script lấy fixture và biến môi trường mới; `ignoreRobots` chỉ dành cho tìm kiếm của truyenhh.com; luật bỏ nguồn thiếu địa chỉ gốc khi `N2A_E2E=1`.
- `docs/ROADMAP.md`: §3 "Nguồn truyện" thêm "Ngoại lệ: tìm kiếm truyenhh.com (`/?s=`) bỏ qua `robots.txt`, chỉ khi người dùng bấm Tìm; người dùng chấp nhận rủi ro vì dùng cá nhân (2026-12-28)"; "Sau này" ghi đã có truyenhh.com; thêm một dòng nhật ký 2026-12-28.
- `docs/thiet-ke-he-thong.md`: thêm dòng cho `truyenhh-com.ts` và `html.ts`, sửa dòng `http.ts` và `index.ts`.
- Spec: phần Kiểm thử ghi theo luật bỏ nguồn thiếu địa chỉ gốc.

- [ ] **Step 7: Kiểm toàn bộ**

Run: `N2A_OUT_DIR=dist npm run check`, sau đó `xvfb-run -a npm run test:e2e:app` và `xvfb-run -a npm run test:e2e:flows`
Expected: tất cả thoát với mã 0.

- [ ] **Step 8: Commit** `feat(discover): thêm nguồn truyenhh.com`
