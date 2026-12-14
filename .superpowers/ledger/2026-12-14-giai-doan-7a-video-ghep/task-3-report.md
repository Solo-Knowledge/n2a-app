# Task 3 report
RED: `npx vitest run src/core/library/assets.test.ts` failed with "Cannot find module './assets'".
GREEN: 12/12 in assets.test.ts (after fixing one test expectation: pending_deletes only holds the final file). Full `npx vitest run src/core`: 50 files, 709 tests pass. `npm run typecheck` clean.
Files: src/core/library/assets.ts (new), assets.test.ts, library.ts (assetDir, sweepWork calls sweepAssetParts, pendingState knows _assets paths, openLibrary calls resetInterruptedAssets), index.ts (exports).
Concerns:
- openLibrary resets `dang-xu-ly` rows: any other process opening the library (e.g. the worker utilityProcess) while main is prepping would put the running row back to `cho`. Task 5/main wiring should consider this (open with a flag or avoid opening in the worker while prep runs).
- sweepAssetParts is skipped while runAssetPrep runs in the same process (in-process guard only).
- initLibrary does not call reset (only openLibrary, per brief).

## Fix round
- `LibraryOptions.resetAssets` (default false); `openLibrary` resets only when true; `src/main/controller.ts` passes it.
- `sweepAssetParts` skips `.part` of rows currently `dang-xu-ly`.
- `addAssets` truncates by code points; doc comments on `retryAsset` and `runAssetPrep`.
- Test updated: flag off leaves row and .part (also after sweep); flag on resets and removes. typecheck clean; `npx vitest run src/core src/main`: 58 files, 842 tests pass.
