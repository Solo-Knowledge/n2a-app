# SDD ledger — plan: docs/superpowers/plans/2027-01-02-tang-toc-tao-video.md
Task 1: complete (commits 2a5b089..9c6f49f, review clean; minors parked)
Parked: audio-parts.ts imports concatFileLine from video.ts -> circular once video.ts imports audio-parts (Task 3 must move the helper into audio-parts.ts or a shared module). Minor test gaps in loopWindow/partChapters edge cases.
Task 2: complete (commits 9c6f49f..3e0fdad, review clean)
Task 3: complete (commits 3e0fdad..278c7ba, review clean; minors parked)
Ruling: async=1 kept though mutation does not fail on ffmpeg 7 (graph-text test guards it; may matter on ffmpeg 6.1) — cost: none if wrong beyond extra flag.
Parked for Task 4: stale "one ffmpeg run" comment at src/core/library/video.ts:374; broken-chapter test should pass parallel:3 and assert no part-*.aac left.
Task 4: complete (commits 278c7ba..16718c2, final review clean; 2 doc minors parked). Cần người kiểm tra: đo trên Windows thật (20 và 497 chương), nghe thử phút 10/20/30, nhảy mốc chương VLC/MPC-HC.
