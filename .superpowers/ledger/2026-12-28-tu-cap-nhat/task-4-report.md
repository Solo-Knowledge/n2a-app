# Task 4 report
- electron-builder.yml: publish github Solo-Knowledge/n2a-app (test workflows.test.ts written first, failed, then passed).
- installer-windows.mjs: step 4b real update (old reinstall, local HTTP feed, app-update.yml generic, CDP on 9333, click "Cập nhật", wait 3 min for version/app-start/data). node --check OK. UNVERIFIED on Windows.
- Docs updated: README, ROADMAP, spec 3c, spec update (đã làm), ci-installer, AGENTS, thiet-ke-he-thong.
- npm run check passes.
- Assumptions: latest.yml sits next to newSetup; log line order used to detect post-click app-start; app auto-restarts after download (script also tries the restart button).

## Fix round
- app-start matched by bare name + ISO timestamp >= click time (new build also started in step 4, so version alone is not enough; no line-count slicing).
- CDP retry until a page exists; restart-button timeout 5 s; browser closed in finally.
- node --check and npm run check pass. Still unverified on Windows.

## Final-review fixes
- update-backend: downloads serialised via createSerial (update-serial.ts + test); cancel->download waits for old promise.
- UpdateBanner: auto-install only on transition into ready from a known prior kind.
- update.mjs: polling replaces no-op wait. check + flows pass.
