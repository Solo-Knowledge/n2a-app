# Task 7 report: story screen UI (chapter range, shift+click, labels)

Status: DONE_WITH_CONCERNS (UI was not run; see the eyeball list below)
Commit: de72162 `feat(ui): tạo audio theo khoảng chương, shift+click chọn dải, nhãn audio`

## TDD

RED: added `rangeToggle` / `rangeJobPreview` tests to `src/renderer/src/view.test.ts`, ran
`npx vitest run src/renderer/src/view.test.ts` → 8 failures, all `TypeError: rangeToggle is not a function` /
`rangeJobPreview is not a function`.

GREEN: implemented both in `src/renderer/src/view.ts` → `Tests 44 passed (44)` for that file.

Tests cover the brief's cases verbatim (anchor 2 → 5 selects {2,3,4,5}; {1,2,3,4} anchor 1 click 4 → empty;
upward anchor 4 → 2 both selecting and clearing; vanished anchor 9 = plain click; `("2","5")` → todo 3 done 1;
`""`, `"0"`, reversed, `"6"` on 5 chapters, `"1.5"` → not ok) plus: order shown (not id order) decides the run,
null anchor, input set not mutated, `"-1"`, `"1e0"`, empty `to`, empty chapter list, todo 0 when every chapter
in range already has audio.

Final: `npm run typecheck` clean; `npx vitest run` → Test Files 51 passed, Tests 688 passed.

## Changes

- `view.ts`: `rangeToggle(selected, order, anchor, clicked)` (target state = state of `clicked` after the click;
  anchor not in `order` or null → toggle only `clicked`; returns a new Set). `rangeJobPreview(chapters, from, to)`
  (only `^\d+$` strings; `1 <= from <= to <= chapters.length`; counts `co-audio` as done, everything else todo).
- `StoryScreen.tsx`:
  - state `anchor` (chapter id), `rangeFrom`, `rangeTo` (strings, never auto-filled, kept after creating a job).
  - checkbox: shift held and anchor still in the list → `rangeToggle` over the shown order, anchor unchanged;
    otherwise a plain toggle that sets the anchor (so a shift+click without anchor behaves as a plain click and
    becomes the anchor). Shift is read from `e.nativeEvent.shiftKey` inside `onChange` (React fires a checkbox's
    `onChange` from the click event) instead of a separate `onClick`, to keep a single handler on the controlled
    checkbox. Space still toggles one chapter.
  - toolbar per spec 3.5: "Tạo audio chương chưa có", `Từ chương [n]` `đến [n]` (`type="number" min=1 max=n`),
    button `Tạo audio (N chương)` + ` (bỏ qua M đã có)` when M > 0, disabled when `!ok || todo === 0`;
    then the existing "Tạo job từ chương đã chọn (k)" and "Thêm chương .txt".
  - after `api.createRangeJob`: notification "Đã tạo job #id với X chương (chương a–b). Bỏ qua M chương đã có
    audio. <skippedText>" (parts only when non-zero; "warn" tone when chapters were in another job), then opens
    the job. Selection is not cleared (range job does not use it).
  - labels: "Mở thư mục audio", "x/y có audio"; delete chapter: "Audio và phụ đề của chương cũng bị xoá.";
    delete story: "Sẽ xoá N chương và M file audio, cùng thư mục của truyện."
- `styles.css`: `.range-box` (inline flex group, muted labels, number inputs 76px). No colours added.
- `LibraryScreen.tsx` ("Tạo audio chương chưa có", "x/y chương có audio"), `JobsScreen.tsx` empty text,
  `StoryDialog.tsx` save confirmation ("chương đã có audio sẽ bị đánh dấu cũ"), `ProviderDialog.tsx` EDIT_NOTE
  ("audio đã có không bị đánh dấu làm lại"), `src/main/index.ts` credits → "Chuyển truyện chữ tiếng Việt thành audio."
- `src/main/tray-model.ts`: had no "video" wording; unchanged (no test change needed).
- `rg -n -i video src/renderer src/main src/shared --glob '!*.test.ts'` → no matches. Two test titles in
  `controller.test.ts` reworded to "audio" too.
- Outside the brief's file list: `scripts/e2e/app.mjs` selector "Mở thư mục video" → "Mở thư mục audio" (plus
  comments), otherwise the app e2e would break on the renamed button. Other e2e/smoke updates are left to the
  e2e task (e.g. `flows/story-dialog.mjs` "Nền video" check is a negative assertion and still passes).

## Needs a human to eyeball (Electron not run here)

1. Toolbar layout: range group wraps sensibly at narrow widths; number inputs 76px look right next to buttons.
2. Range button label updates live while typing; disabled for empty/reversed/out-of-range/decimal input and when
   every chapter in range already has audio; "(bỏ qua N đã có)" appears only when N > 0.
3. Creating a range job shows the notification with the right counts and opens the job; inputs keep their values.
4. Shift+click on a chapter checkbox selects/clears the run from the anchor in the shown order (also after a
   drag reorder); shift+click with no anchor (first click, or anchor chapter deleted) toggles one chapter.
   Confirm `e.nativeEvent.shiftKey` is true for a shift+click in Electron's Chromium (expected; React fires
   checkbox onChange from the click event).
5. Space on a focused checkbox toggles one chapter only.
6. New labels visible: "Mở thư mục audio", "x/y có audio", library card "x/y chương có audio", delete
   confirmations, story-dialog save confirmation, About panel credits.

## Concerns

- No UI run; items above unverified.
- Shift is read in `onChange` rather than `onClick` as the brief worded it (same event, single handler).
- Edited `scripts/e2e/app.mjs` (one selector) beyond the brief's file list to keep e2e consistent with the label.
