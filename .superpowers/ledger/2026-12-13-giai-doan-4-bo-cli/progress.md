# SDD ledger — plan: docs/superpowers/plans/2026-12-13-giai-doan-4-bo-cli.md

## Preflight
Sequential plan (1 font/version -> main; 2 lib-tools; 3 e2e; 4 delete CLI; 5 core cleanup; 6 installer; 7-9 docs/check). Each task depends on the previous; no contradictions found on a light scan. Spec: docs/superpowers/specs/2026-12-13-giai-doan-4-bo-cli-design.md
## Cần người kiểm tra
(none yet)
## Tasks
- Task 1: complete (commits 9027690..c72e389, review clean)
- Task 2: complete (commits c72e389..ace3db6, review clean)
- Task 3: complete (commits ace3db6..1ff139d, review clean; nits on stale CLI comments in e2e left)
- 2026-12-13T09:22:14Z: vòng 1 kết thúc (claude: failure); thay đổi chưa commit đã bị bỏ
- Task 4: complete (commits ba6ecf0..809f82e, review clean; minor: comment at src/core/providers/index.ts:18 mentions deleted e2e-interrupt -> fold into Task 5; package-installer.mjs dist/cli -> Task 6)
- Task 5: complete (commits 809f82e..57318d6, review clean; docs still mention n2a voices -> Tasks 7-8)
- Task 6: complete (commits 57318d6..4e09307, review clean)
  - Ruling: packaged.yml (e2e only) keeps enableNodeCliInspectArguments: true — Playwright electron.launch needs --inspect (timed out 180s otherwise); production electron-builder.yml has both fuses off; runAsNode false in both. Cost if wrong: e2e config less strict than prod on one fuse.
  - Step 2 baseline (fuse on) was skipped; new e2e steps passed only after change.
  - Cần người kiểm tra: build bộ cài NSIS thật trên Windows (3c'), gỡ cài đặt giữ hộp hỏi xoá cấu hình, PATH không còn bị sửa.
- Task 7: complete (commits 4e09307..a5832bf, review clean; minor: n2a.exe path in ci-installer.md layout check unverified on Windows)
- Task 8: complete (commits a5832bf..11cc60b, review clean; minor: config.ts line 1 comment mentions --library -> fix in Task 9)
  - Cần người kiểm tra: áp dụng mục D của docs/ci-workflow-changes.md vào .github/workflows/ci.yml (bot không sửa được workflow); tên n2a.exe trong win-unpacked.
- Task 9: complete (check PASS, e2e app+flows+packaged OK; config.ts comment fixed)
