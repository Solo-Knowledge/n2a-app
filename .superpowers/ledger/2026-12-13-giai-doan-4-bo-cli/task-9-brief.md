### Task 9: Kiểm tổng

- [ ] **Step 1:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 2:** Run `export N2A_OUT_DIR=dist-e2e && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows` → OK. Rồi `unset N2A_OUT_DIR && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged` → OK.
- [ ] **Step 3:** Đối chiếu điều kiện hoàn thành 1–6 của spec (mục 5); điều kiện 7 (Windows) ghi vào ROADMAP giai đoạn 3c' nếu chưa có.
