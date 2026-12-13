# SDD ledger — plan: docs/superpowers/plans/2026-12-13-giai-doan-5-audio-theo-chuong.md

## Pre-flight table
| Pair/Task | Finding |
|---|---|
| T1 own | consistent |
| T2 own | consistent; multiprocess test adjusted to empty DB |
| T2↔T3 | T2 keeps video_*, T3 edits MIGRATIONS[0] (allowed pre-merge) |
| T3↔T4 | T3 leaves bg_*; T4 removes. ok |
| T3↔T5 | T3 renames ChapterStatus.audio? plan says audioFile; T5 renames .audio -> voiceCache. Potential name clash in T3 renderer mechanical rename; ruling: T3 keeps `audio` (voice cache) field untouched, T5 renames |
| T3↔T6,T7 | state names consumed. ok |
| T5↔T7 | chapterBadge produced T5, consumed T7. ok |
Ruling: Task 8 step 4 packaged e2e / installer need display/Windows; run what is possible, else record under "Cần người kiểm tra". Cost if wrong: unverified e2e.
Ruling: spec condition 1 (CI Windows) is post-push, human-checked.
Task 1: complete (commits 3adbca3..93bb610, review clean)
Task 2: complete (commits 93bb610..02643f8, review clean)
Ruling: T2 added enableWal retry in store.ts (BUSY on journal_mode switch under two-process first open) — needed for CB-04 test — cost if wrong: extra up-to-5s wait on contention.
Ruling: docs/thiet-ke-he-thong.md stale about migrations/takeNotice — fix in Task 8 docs.
Task 3: complete (commits 02643f8..4c8f6a2, review clean; 5 minors unfixed: test names videoOf/mp4 in data-safety.test.ts, odd Promise.all in jobs.test.ts:434, no .tmp srt test, stale !hasAudio bg rule -> T4 removes, UI "video" labels -> T7)
Ruling: syncNames step 0 widened to all chapters with audio (needed by test) — cost if wrong: one readdir per story.
Ruling: scripts/e2e/app.mjs cover-change no longer expects confirm popup (bg no longer outdates) — unrun until T8.
Task 4: complete (commits 4c8f6a2..b347886, review clean; minors unfixed; story-dialog.mjs e2e unrun until T8)
Task 5: complete (commits b347886..59418a8, review clean)
Task 6: complete (commits 59418a8..f6295bc, review clean; positions contiguous verified)
Task 7: complete (commits f6295bc..de72162, review clean; minors: deleted chapter id stays in `selected` (pre-existing), shift+click text selection cosmetic)
Ruling: shift read from onChange nativeEvent.shiftKey instead of onClick — single handler, avoids double toggle — cost if wrong: shift+click range not working in Electron; needs human check.
## Cần người kiểm tra
- UI màn hình truyện: bố cục thanh công cụ khoảng chương, nhãn nút, shift+click, Space, thông báo sau khi tạo job (chưa xem bằng mắt).
Task 8: complete (commits de72162..c080650, review clean)
Ruling: docs/ROADMAP says old libraries are refused (LibraryTooOld), not "treated as no audio" — code is binding.
## Cần người kiểm tra (thêm)
- Điều kiện 1 của spec: CI Windows + workflow Installer chạy trên PR (kiểm .mp3 + .srt trong out\) — chưa chạy.
