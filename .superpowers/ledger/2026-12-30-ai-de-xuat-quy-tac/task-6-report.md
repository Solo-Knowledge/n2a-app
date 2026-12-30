# Task 6 report: E2e, đo, tài liệu

Status: DONE_WITH_CONCERNS (minor)
Commit: 6c4d768 test(e2e): luồng AI đề xuất quy tắc, cập nhật tài liệu (not pushed)

## Step 1: flow `scripts/e2e/flows/proposals.mjs` (added to `run-all.mjs`)
Story "Truyện thử", 5 chapters of dummy text; each has "Arthur" and "Merlin" in different sentences, "HP", and the
line "Mời bạn ghé đọc truyện mỗi ngày." (the other lines carry the chapter number so only that line repeats; a first
version where every line repeated gave 7 phrases, not 4). Checks, all passing:
1. "Tìm đề xuất" → "Gửi 4 cụm kèm câu trích tới Giả trong 1 lượt gọi?"; "Gửi".
2. Four items (Arthur, Merlin, HP, the line); "HP" unticked with "AI không chắc"; Arthur ticked; tab shows 4.
3. Arthur → "Ác-thơ", Merlin unticked, "Thêm 2 quy tắc" → toast "Đã thêm 2 quy tắc."; Merlin and HP remain.
4. Tab "Quy tắc", section "Riêng truyện này" has Arthur → Ác-thơ and the cut line.
5. Audio of chapter 1: `.srt` has "Ác-thơ" (no "Arthur"), has "Merlin", no "Mời bạn ghé đọc".
6. Close/reopen: Merlin and HP wait. "Tìm đề xuất" → toast "Không tìm thấy cụm nào cần xét.", no send question.
7. Skip HP → leaves the list; next "Tìm đề xuất" → again "Không tìm thấy…", HP not back, no question.
8. Extra (Task 5's unchecked paths): story "Truyện nhiều cụm" with 61 made-up words → "Gửi 61 cụm … trong 2 lượt gọi?";
   the `proposeNext` IPC handler is wrapped in main (same `ipcMain._invokeHandlers` trick as `clean.mjs`) so call 1
   is held after it finished; "Đang hỏi AI, lượt 1/2…" seen, "Huỷ" clicked → "Đang huỷ…"; then released: 60 items kept,
   call 2 never made; next "Tìm đề xuất" → "Gửi 1 cụm … 1 lượt gọi?", 61 items after.
9. `text/` files byte-identical (both stories); no console/page errors.
Overflow: `.modal` scrollWidth − clientWidth ≤ 0 at the default size and at the minimum window (960×600), asserted in
the flow. Screenshots with `N2A_SHOT` (`proposals-default.png`, `proposals-small.png`) looked at: no horizontal overflow,
the small size scrolls vertically; nothing to fix.
Ran the flow alone 4 times plus once in run-all: all OK (~7 s).

Not covered: abort reaching a call in flight (the fake answers instantly; the wrapper holds the reply after the call
finished, so this exercises the renderer cancel path, not `AbortSignal` mid-HTTP), an error on call 2/3, the `failed`
marking path, 300-item scrolling.

## Step 2: measurement (script in /tmp/bench, not committed)
Library with 1 story, 3,649 chapters, avg 11,379 chars of dummy Vietnamese (random sentences from a syllable list,
~1/4 sentences with a foreign name from 7, "HP" 1/10, "N%" 1/12, random `zx??` words 1/30, "..." and "Hắn nói:"
lines, one repeated watermark line in every chapter) → 273 candidates. Machine: Linux, 4 cores Intel Xeon Platinum
8370C @ 2.80GHz, 15 GB RAM, Node 24.24.0. Event-loop block = largest gap of a 1 ms `setInterval`; memory = peak
`process.memoryUsage()` minus the start (after `gc()`).

Before optimizing (Task 1–5 code):
- findCandidates: 34.37 s / 34.09 s / 33.97 s (3 runs), longest block 28.5 ms (first) / 11.0 ms, heap peak +52 MB, rss +42 MB.
  → over the 30 s limit, so optimized first. CPU profile (300 chapters): `isVietnameseSyllable` was the top self time
  (~2.1 s of ~3 s), then `wordSpans`, `isDigit` (Unicode regex per character).

Fix (`src/core/text/candidates.ts`): memoise `isVietnameseSyllable` per word (module Map, cleared at 100,000 entries);
ASCII fast path in `isDigit`/`isLetter` before the Unicode regex. Behaviour unchanged (all 184 `src/core/text` tests
pass, full suite passes).

After:
- findCandidates: 18.07 s / 17.74 s / 17.55 s, longest block 22.2 ms (first run) / 7.5 ms / 5.6 ms, heap peak +54 MB /
  +51 MB, rss peak +37 MB (first) / +2 MB.
- Same machine, rule scan `scanStale` first run: 15.98 s, longest block 11.9 ms (second run 0.02 s). The 8.4 number
  (10.6 s / 7.4 ms) was on a Xeon 6975P, so this box is ~1.5× slower; findCandidates ≈ 1.13× scanStale here.
Within limits (block < 50 ms, time < 30 s). Not measured on Windows.

## Step 3: docs
- ROADMAP: 8.3 row "Xong phần code (2026-12-30); còn mở: thử với model thật trên truyện thật, xem giao diện tab AI đề
  xuất trên Windows"; log row 2026-12-30 with the numbers above; spec link; "đợt 2 và 3 còn mở" text fixed.
- AGENTS.md: new "AI rule proposals" bullet (schema 16 table, `findCandidates` → `reviewCandidates` → `addProposals`,
  why answers are by number, `openText`, never log phrases/snippets/prompt/answer, fake provider and `PROPOSAL_MARK`,
  IPC names, measurement, e2e). Text rules bullet now says "schema 15, lifted to 16 by AI rule proposals below".
  Other "schema 15" mentions are historical (which step added what), left as they are.
- README: "AI đề xuất quy tắc" bullet (how to use, what is sent, `.srt` follows).
- nghiep-vu.md: paragraph in Bước 3 (what is collected, data sent, answers, saving, add/skip/reset, subtitles); text
  provider group renamed "Provider văn bản", used also for proposals.
- thiet-ke-he-thong.md: module rows (candidates, syllable, ai/proposals, rule-proposals, ProposalsTab, e2e flow),
  CleanDialog row, a "Đề xuất quy tắc bằng AI" paragraph, "Schema 16" bullet.

## Step 4: merge
`git fetch origin main` → origin/main is already an ancestor of HEAD; nothing to merge.

## Step 5: checks (all on this branch, after the commit's changes)
- `N2A_OUT_DIR=dist/check npm run check` → exit 0: typecheck OK; vitest 90 files, 1427 passed, 1 skipped; build app;
  build e2e tools; `smoke OK`. (`dist/check` removed afterwards.)
- `npm run build:app && npm run build:e2e-tools` → exit 0.
- `xvfb-run -a npm run test:e2e:app` → exit 0: "app e2e OK", "worker-fail e2e OK".
- `xvfb-run -a npm run test:e2e:flows` → exit 0: d1-file-tam, d2-import-export, d3-story-dialog, d4-khoang-chuong,
  d6-discover, discover-truyenhh, d6b-source-check, d7-phan-trang, layout, d8-video, d9-log, update, speech, clean,
  pauses, text-config, proposals: all OK.

## Concerns
- The commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (the session's attribution rule),
  not the Sonnet line in the dispatch prompt; amend if the Sonnet line is wanted.
- The cancel e2e holds the reply after call 1 finished (renderer cancel path); a real abort of an in-flight HTTP call
  and an error on call 2 are still covered only by unit tests.
- First-run event-loop block 22 ms (JIT warm-up / first chapter); later runs 6–8 ms.
