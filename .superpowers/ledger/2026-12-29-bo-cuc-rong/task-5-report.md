# Task 5 report

Done: speech-notes.ts (+6 tests), notes/colors/in-place conflicts/fold in speech-merge.ts and SpeechEditor.tsx, styles, e2e speech.mjs, docs.

Findings while measuring:
- MergeView only levels the two columns at the end of each diff block. A block note under a line that no block ends on pushed the rows below it down by the note height (e.g. a hand edit equal to the original text). Fix: a `PadWidget` of the same height on the left (`padsField`), only where no chunk reaches that line edge. Fixed-height notes (20px); the conflict box is measured from the page (`fitPads`, run inside `settle`).
- Inside a changed block rows may differ (as the brief allows), so the e2e `aligned()` now compares only lines that are the same text on both sides and are not `cm-changedLine`, and also checks that no note rect overlaps a text line by more than 3px.
- A hand edit that changes nothing visible still counts as a note; a "not read" note whose diff block is not empty on the right is a block note (not floating), as the brief says.

Tests: tsc, `npm run check` (vitest, build, smoke) OK; e2e flows speech, clean, layout OK; `test:e2e:app` (app + worker-fail) OK. The full `test:e2e:flows` run was not run as a whole (only speech, clean, layout).
Review focus: single-newline chapter (middle and last "..." notes, straight, no overlap) and cutting the first line (title edited to "...") are in speech.mjs; no throw (no page errors).
Concern: the first and last-line cases are checked in the e2e only; notes beside a chunk whose end sits mid-line (word-level diff) rely on MergeView's own leveling.
