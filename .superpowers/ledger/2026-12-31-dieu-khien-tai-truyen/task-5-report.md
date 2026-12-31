# Task 5 report
- source-sync.ts: TAIL_MAX_PAGES, planTailApply.
- library.ts: applyTail (async, one tx; calls syncNames when new chapters land before old ones, so it returns a Promise).
- source-check.ts: checkStory split into fullCheck + afterApply (wallProbe 1|5); new checkTail (page 1, last, back up to 5; fallback to full with pages cached, check_wanted=1).
- downloads.ts: "tail" work runs checkTail.
- Tests: 6 planTailApply, 9 checkTail. src/core 1181 pass, typecheck clean.
- Concern: tests were written after the code (no observed red step); applyTail async vs sync in brief; auto_audio cap test calls applyTail directly (fake toc is 4/page, 60 new chapters cannot fit in 5 pages).
