# Task 4 report: bỏ nền video của truyện

Status: DONE_WITH_CONCERNS (minor, see Concerns)
Commit: b347886 `feat: bỏ nền video của truyện khỏi lõi, IPC và popup sửa truyện`

## What changed
- `src/core/library/store.ts`: schema v9 `stories` no longer has `bg_file`, `bg_hash`, `bg_from_thumbnail`.
- `src/core/library/library.ts`: `addStory` drops `background` (no `background.*` copy, INSERT without bg columns; result has no `background`/`backgroundFromThumbnail`); `storyInfo` drops both fields; `setStory` drops `background`/`backgroundFromThumbnail`, the "cannot use both" check, the bg image check, the whole follow/copy block including the stale `!hasAudio` guard (and the now-unused `hasAudio`, `thumbChanged`, `ext`); `previewStory(slug, { provider?, voice?, rate? })`.
- `src/main/api.ts`: `storyBackground` removed; `addStory`/`setStory`/`previewStory` no longer pass background fields. `src/main/controller.ts`: `storyBackground` removed from READS. (`src/shared/ipc.ts` / `src/renderer/src/api.ts` derive from the API type and had no background references; unchanged.)
- `src/renderer/src/view.ts`: removed `backgroundPreview`, `backgroundShown`, `bgFromThumbSend`, `bgHint`, and `thumbWillChange` (only used for the background logic, now dead); `storyPatch` takes `{ name, url, desc, thumb, pair, rate }`; `previewArgs(patch, saved)` returns `{}` or the voice triple; `lagReasons({ voice })`; `StoryFormState`/`storyFormDirty` without `bg`/`bgFromThumb`.
- `src/renderer/src/StoryDialog.tsx`: "Nền video" picker, preview, "Dùng thumbnail làm nền video" box, hint and `storyBackground` load removed; `StoryForEdit` loses `backgroundFromThumbnail` and `audioCount`. `StoryScreen.tsx` passes `story={s}`.
- Tests: `library.test.ts` (new tests; background tests removed; `setStory({ background })` "touch" lines removed since `createJob` alone re-renders), `ai.test.ts`, `data-safety.test.ts` (CB-03 test now: broken thumbnail + rename changes nothing), `controller.test.ts` (storyBackground test replaced by "no longer a call / no fields / no background.png"; two backgroundFromThumbnail tests removed), `view.test.ts`.
- `scripts/e2e/flows/story-dialog.mjs`: background steps dropped; checks no background fields in the dialog, drag-drop tests now on the Thumbnail field, final step picks a new thumbnail and checks no confirm, no lech, no `background.*` in `<lib>/truyen-thu`. `node --check` OK; not run (needs Electron/display).
- `AGENTS.md`: removed the `setStory({ backgroundFromThumbnail })` sentence (After-review round 2) and "the background and" in the AI covers note.
- Spec `2026-12-04-sua-truyen-preview-va-nen-design.md`: one header line saying the background part was dropped in phase 5.

## TDD evidence
RED (`npx vitest run src/core/library/library.test.ts` after writing the new tests):
```
FAIL  ... > a new story folder has a thumbnail and no background file
AssertionError: expected [ 'background.png' ] to deeply equal []
Tests  1 failed | 66 passed (67)
```
(`previewStory counts only voice/rate changes` passed already at RED: Task 3 had already made the background irrelevant to staleness; the test pins the new contract.)

RED (`npx vitest run src/renderer/src/view.test.ts` after updating view tests):
```
× no background field is sent any more
× previewArgs: the voice triple only when different
Tests  2 failed | 34 passed (36)
```
GREEN: library.test.ts 67/67, view.test.ts 36/36.

Final: `npm run typecheck` clean; `npx vitest run` → 51 files, 667 tests passed.

Step 4 grep (`rg -n "bg_|background|Background|bgHint|bgFromThumb" src`, excluding styles.css): only the new negative tests, "background process/sweep" comments, `backgroundColor` in `main/index.ts`, and unrelated "nền" words (cover prompt, "Tiến trình nền").

## Concerns
- `thumbWillChange` (and its test) was removed as dead code; the brief did not list it.
- The save confirmation in StoryDialog still says "chương đã có video" (not in this task's scope; likely for the UI-text task).
- The e2e flow was only syntax-checked.
