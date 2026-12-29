### Task 7: E2e, đo thời gian và tài liệu

**Files:**
- Create: `scripts/e2e/flows/text-config.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs`, `scripts/e2e/flows/clean.mjs` (nếu bước cũ đổi nhãn), `README.md`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`

- [ ] **Step 1: Viết luồng e2e `text-config`** (mẫu: `clean.mjs`, `speech.mjs`), hai truyện từ file, mỗi truyện một chương có `Đạt 50% rồi.` và một dòng `...`:
  1. Cài đặt > Chuẩn hoá văn bản, cấp Chung, thêm "Thay từ" `%` → ` phần trăm`; hộp xác nhận ghi "Áp dụng cho 2 truyện".
  2. Truyện B > Làm sạch > Quy tắc: thấy quy tắc ở "Kế thừa" với cấp "Chung", bấm "Ghi đè", đổi thành ` phân`.
  3. Tạo audio cả hai: `.srt` của A có `50 phần trăm`, của B có `50 phân`.
  4. Tắt công tắc `dots` ở Cài đặt: cả hai chương thành "lệch". Bật lại: cả hai về "có audio".
  5. B đặt công tắc `dots` là "Tắt": chỉ B lệch.
  6. File trong `text/` của hai chương không đổi byte nào, không có lỗi console.
- [ ] **Step 2: Chạy** `npm run build:e2e-tools && npm run build:app && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows` → mọi luồng PASS.
- [ ] **Step 3: Đo quét** bằng script tạm ngoài repo: truyện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả, ba trường hợp: mặc định; mặc định cộng 20 quy tắc "thay" ở Chung; tắt `dots`. Ghi thời gian và khoảng chặn vòng lặp sự kiện dài nhất vào nhật ký `docs/ROADMAP.md`, kèm cấu hình máy và mốc cũ 27 s / 17,8 ms. Trường hợp mặc định chậm hơn gấp đôi mốc cũ trên cùng máy (đo lại `main` để so) thì tìm nguyên nhân và sửa trước khi đi tiếp.
- [ ] **Step 4: Cập nhật tài liệu.**
  - `README.md`: mục "Làm sạch văn bản" thêm cấu hình chung trong Cài đặt, kế thừa, ghi đè, tắt.
  - `AGENTS.md`: mục "Text rules" theo schema 15, bốn cấp, công tắc, cách tính `rules_hash`, luồng e2e `text-config`; sửa câu nói về thứ tự thay từ cũ.
  - `docs/nghiep-vu.md`: bước 3 và 4, ghi rõ bước nào tắt được.
  - `docs/thiet-ke-he-thong.md`: schema 15, file mới.
  - `docs/ROADMAP.md`: thêm dòng 8.4 "Cấu hình chung cho normalize"; dòng 8.3 (AI đề xuất) ghi là làm sau 8.4; thêm spec này vào danh sách.
- [ ] **Step 5: Gộp `origin/main`.** `git fetch origin && git merge origin/main`, giữ ý định của cả hai bên khi có xung đột. Nếu sau khi gộp có `src/core/text/explain.ts` (từ `bo-cuc-rong`): `traceSpeech` phải dùng `rules.reading` cho `splitParagraphs` và `normalizeForSpeech`; thêm test `traceSpeech(raw, rules).lines` có chữ trùng `autoSpeech(raw, rules)` ở cả 8 tổ hợp công tắc, và với `raw` `"T.\n\nĐi thôi."` thì `reasons` rỗng ở mọi tổ hợp (không rơi vào nhánh dự phòng `khac`). Nếu chưa có file đó thì ghi việc này vào mô tả PR như việc phải làm khi gộp hai nhánh.
- [ ] **Step 6: Chạy** `npm run check` → PASS; nếu Step 5 có gộp commit mới thì chạy lại cả lệnh e2e của Step 2.
- [ ] **Step 7: Commit** `test(e2e): luồng cấu hình normalize chung, cập nhật tài liệu`
