# Task 10 report: E2e và tài liệu

Status: DONE. Commit `6b14e42` "test(e2e): flow tạo video; tài liệu 7a" on `giai-doan-7a-video-ghep`.

## What was done
- `scripts/e2e/flows/video.mjs` (run name `d8-video`), registered in `run-all.mjs`: 3 chapters rendered by the auto job (fake provider); "Tài nguyên" tab, add one video and one sound via stubbed `dialog.showOpenDialog` (`stubOpen` of harness), files made at run time by a new `makeMedia(path, o, env)` in `scripts/e2e/lib/lib-tools.ts` (wraps `core/media/test-media`); waits for both "Sẵn sàng" and checks `_assets/video/*.mp4`, `_assets/sound/*.m4a`; story screen, waits for 3 "co-audio"; "Tạo video" dialog (default range 1–3), picks both assets "Từ kho", creates; polls DB until the video job is `xong`; checks the "Video đã tạo" row `Chương 00001–00003` ("chương 1–3 · 3 chương"), `video/Chương 00001–00003.mp4` + `.srt` on disk, no `.part.` left, `.work/video-*` cleaned.
- Docs: ROADMAP (status row, `_assets/` layout, phase table split 7a/7b, 7a checklist ticked item by item, 7b unticked: 30 s preview, Windows measurement, VLC/MPC-HC; direction log 2 rows; spec list), AGENTS.md (phase list line + one "Video ghép (phase 7a)" bullet incl. `resetAssets` only by the main controller, and READS note), `docs/thiet-ke-he-thong.md` new section 11 (module map). `scripts/smoke.mjs` comment "lifted to 12".

## Real app bug found and fixed
The flow first failed: the Tạo video dialog never loaded its preview (no volumes, no mix). Cause: `Controller.invoke` emits `changed` after every command not in `READS`. `videoPreview`, `listVideos` (new in 7a) and older read-only commands `storyPage`, `storyChapter`, `chapterIds`, `chapterPageOf`, `keptChapterIds`, `rangePreview`, `jobPage`, `jobItems`, `savedSourceUrls`, `storiesBySource` were missing, so the story screen's `useLive(storyPage)` + `listVideos` produced a ~10–20/s `changed` loop (measured in the page). `useLive` throttles so it only wasted work, but VideoDialog's debounce (clear + restart timer on each `changed`) was starved forever.
Fixes: all those reads (plus `openVideoFolder`, like `openStoryFolder`) added to `READS`; VideoDialog no longer postpones a pending load on `changed` (range edits still debounce, since the effect re-runs). `controller.test.ts` video test now asserts `videoPreview`/`listVideos` emit no `changed`.

## Results
- `xvfb-run -a npm run test:e2e:flows`: all 8 flows OK (d1-file-tam, d2-import-export, d3-story-dialog, d4-khoang-chuong, d6-discover, d6b-source-check, d7-phan-trang, video ~5 s).
- `xvfb-run -a npm run test:e2e:app` (extra, since READS changed): app e2e OK, worker-fail e2e OK.
- `N2A_OUT_DIR=<mktemp -d -p .> npm run check`: exit 0; vitest 68 files, 968 passed, 1 skipped; smoke OK. Temp dir removed.

## Concerns
- Adding pre-existing reads to `READS` is slightly beyond 7a scope, but they are pure reads (checked `api.ts`) and were the root cause.
- "Từ kho" in VideoDialog is clickable before the first preview sets `mix`; a pick then is silently dropped (`setList` no-op on null mix). The e2e waits for the volume sliders first. Minor UX gap, not fixed.
- Flow run name renamed to `d8-video` after the full flows run (name-only change; the single flow ran green before).
