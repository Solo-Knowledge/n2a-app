# SDD ledger — plan: /home/runner/work/n2a-app/n2a-app/docs/superpowers/plans/2026-12-29-lam-sach-van-ban.md
Preflight: tasks 1→2→3→4→5 chain linearly (each consumes the prior's exports); no contradictions found. Spec exists.
Task 1: complete (commits 42dd441..40f4b89, 1 fix round, scoped check by controller)
Ruling: applyRules NFC-normalizes text (impl choice in fix round) — if wrong, Task 2 rules_hash may differ for NFD texts; watch in Task 2 review
Task 2: complete (commits 40f4b89..2f02c83, review clean; minors: text-rules.ts runtime import cycle with library.ts, rules_hash hashes applyRules output not merged reading — safe side)
Ruling: accept runtime import cycle text-rules↔library.ts — works, only function-time use; cost: brittle if top-level use added.
Task 3: complete (commits 2f02c83..3278892, review clean; minors: builtinCuts is 1/0 not a count, stray indent in controller shutdown)
Task 4: complete (commits 3278892..807b859, review clean; minors: NUL in datalist id, stale drafts keep dirty)
## Cần người kiểm tra
- Hộp thoại "Làm sạch" (CleanDialog, .clean-* trong styles.css): bố cục, datalist gợi ý, danh sách từ ẩn chưa được xem trên app thật.
Task 5: complete (commits 807b859..ce70f80; reviewed within final whole-branch review)
