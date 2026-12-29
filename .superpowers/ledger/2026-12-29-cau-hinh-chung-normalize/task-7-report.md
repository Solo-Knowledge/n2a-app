# Task 7 report

Status: DONE. Commit b2ffa51 `test(e2e): luồng cấu hình normalize chung, cập nhật tài liệu`.

## Step 1: e2e flow `scripts/e2e/flows/text-config.mjs` (added to `run-all.mjs`)
Story A = the harness story "Truyện thử", story B = "Truyện B" (textImpact counts every story, so a third empty story would make the prompt say 3). Auto job off so audio is made only after the rules are set. Each chapter: `Đạt 50% rồi.` and a `...` line.
1. Settings > Chuẩn hoá văn bản, level Chung, Thay từ `%` -> ` phần trăm`; confirm dialog "Áp dụng cho 2 truyện" -> Tiếp tục.
2. B > Làm sạch > Quy tắc: inherited row shows "Chung", Ghi đè -> ` phân`; the Chung row disappears from Kế thừa.
3. createJob for both: A `.srt` has `50 phần trăm`, B `.srt` has `50 phân `.
4. Settings `dots` off (confirm 2 stories): both `lech`; on again: both `co-audio`.
5. B's `dots` select "Tắt": B `lech`, A still `co-audio` after 1.5 s.
6. Both `text/` files byte-equal to before; no console/page errors.
Note: the Settings checkbox is controlled (flips only after confirm + save), so the flow uses `click()` and polls `isChecked()`; the chapter state can be read (other process) before the Settings list has reloaded.
Optional screenshots with `N2A_SHOT=<dir>`. I looked at both (Settings section, story Quy tắc tab): layout reads fine on Linux.

`scripts/e2e/app.mjs`: settings TOC count 6 -> 7 (Task 5 added "Chuẩn hoá văn bản"; this check was failing and cascaded into a second failure).

## Step 2: e2e
Electron binary downloaded (`node node_modules/electron/install.js`), run under `xvfb-run -a`:
- `npm run test:e2e:app`: app e2e OK, worker-fail e2e OK (after the 6 -> 7 fix).
- `npm run test:e2e:flows`: all 15 OK (cache, import-export, story-dialog, range-job, discover, discover-truyenhh, source-check, paging, video, log, update, speech, clean, pauses, text-config). clean.mjs needed no label change.

## Step 3: scan timing (script in /tmp/bench, not in repo)
3,649 chapters, ~11,000 fake chars each (with `...` lines, `Hắn nói:` lines, `%`), `scanStale` timed, `monitorEventLoopDelay` max. Same machine type as the old note (4-core Xeon 6975P, 15 GB, Linux).
- `main` (2360080, extracted with git archive): 10.5 s, block 7.3 ms, second scan 7 ms.
- Branch default: 10.6 s, 7.4 ms, second 8 ms.
- + 20 `thay` rules at Chung: 11.6 s, 14.1 ms, second 30 ms.
- `dots` off: 13.2 s, 5.3 ms, second 7 ms.
Old 27 s / 17.8 ms used different fake text, so not directly comparable; against `main` re-measured, default is not slower. Recorded in ROADMAP log. One run each.

## Step 4: docs
README (Làm sạch văn bản: Settings section, inheritance, override, turn off, switches), AGENTS.md (Text rules bullet rewritten for schema 15, four levels, switches, one-pass thay, masks order, rules_hash, timings, e2e text-config; fixed the old order sentence; speech bullet says 14 and 15), nghiep-vu (bước 3: levels/override/off/switches/what always runs; bước 4: lines/dots/colon switches, sentence period always), thiet-ke-he-thong (module rows incl. TextRulesSettings.tsx, RuleBlock.tsx, text-config.mjs; Schema 14 and 15 bullets), ROADMAP (8.4 row, 8.3 after 8.4, log entry with timings, spec in list).

## Step 5: merge origin/main
`git fetch origin`: origin/main (2360080) is already an ancestor of HEAD, nothing to merge. `src/core/text/explain.ts` does not exist here (it comes from `bo-cuc-rong`), so for the PR description: when the two branches meet, `traceSpeech` must use `rules.reading` for `splitParagraphs` and `normalizeForSpeech`, with a test that `traceSpeech(raw, rules).lines` equals `autoSpeech(raw, rules)` for all 8 switch combos and that `reasons` is empty for `"T.\n\nĐi thôi."` in every combo.

## Step 6
`N2A_OUT_DIR=dist/check npm run check`: typecheck OK, 84 files / 1290 passed, 1 skipped, build, e2e tools, smoke OK.

## Concerns
- Story Quy tắc tab: when the only shared rule is overridden, "Kế thừa" says "Chưa có quy tắc dùng chung." which is slightly misleading (there is one, it is overridden). Left as is.
- Settings toast covers the "Thêm" button briefly after adding (cosmetic).
- Commit trailer uses "Claude Opus 5.5" (the session's attribution rule) rather than the "Sonnet 5.5" line in the task message.
- Visual check on Windows not done.
