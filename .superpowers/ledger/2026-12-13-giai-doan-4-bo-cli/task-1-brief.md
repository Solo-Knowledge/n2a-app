### Task 1: Chuyển `font.ts` và `version.ts` sang `src/main`

**Files:**
- Create: `src/main/font.ts` (chép từ `src/cli/font.ts`)
- Create: `src/main/version.ts` (chép từ `src/cli/version.ts`)
- Modify: `src/main/index.ts:3,11`, `src/main/worker-process.ts:3`

`src/boundaries/scan.ts` cấm `cli` import `main`, nên **chép** chứ không chuyển: `src/cli` giữ bản của nó cho tới khi Task 4 xoá cả thư mục. Hai bản trùng nhau chỉ tồn tại giữa Task 1 và Task 4.

**Interfaces:**
- Produces: `findFont(env?: Record<string, string | undefined>): string | undefined` trong `src/main/font.ts`; `VERSION`, `COMMIT`, `VERSION_LABEL` trong `src/main/version.ts` (giữ nguyên chữ ký và hành vi).

- [ ] **Step 1:** Chép hai file sang `src/main/`; trong `src/main/font.ts` bỏ cụm "(also next to cli.js)" ở chú thích. `version.ts` import `../../package.json` (cùng độ sâu, giữ nguyên).
- [ ] **Step 2:** Đổi import trong `src/main/index.ts` (`../cli/font` → `./font`, `../cli/version` → `./version`) và `src/main/worker-process.ts` (`../cli/font` → `./font`).
- [ ] **Step 3:** Run `rg -n "\.\./cli/" src/main src/preload src/renderer` → không kết quả.
- [ ] **Step 4:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 5:** Commit `refactor(main): app có font.ts và version.ts riêng, không còn import từ src/cli`.

