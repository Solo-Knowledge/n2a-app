Task 6 done. Added parallelInput, queueView().wait, TtsLimitRow under each TTS provider in Settings (with group note), Sidebar wait line (derived from queueStatus.limitWait only, no timers), e2e flow tts-limit (in run-all), docs (BR-23, step 7, design doc, AGENTS.md).
Verified: vitest renderer, typecheck, npm run check (smoke OK), xvfb e2e tts-limit OK and source-limit OK (really ran under xvfb).
Fix after review: TtsLimitRow drafts reset to defaults on Reset (typed read through a ref, no stale closure); last limit row has no bottom border. Renderer tests + typecheck pass.
