# Task 4 report: API đề xuất quy tắc

Status: DONE_WITH_CONCERNS (minor)
Commit: ebdff8b feat(app): API đề xuất quy tắc

## Done
- `src/main/api.ts`:
  - `textProposals(slug)` = `proposalsView` + `provider` (label of the text provider: `"Giả"` when `c.env.N2A_PROVIDER === "fake"`; else `pickAiProvider("summaryText", c.env)` → `readCustomProvider(id).label`; null when none, or several and none chosen).
  - `prepareProposals(slug, requestId)` in `withAbort`: `findCandidates`, stores the items in `prepared: WeakMap<Library, Map<slug, Candidate[]>>` (empty result removes the entry); returns `{ phrases, calls: ceil(n/BATCH), remaining }`.
  - `proposeNext(slug, requestId)` in `withAbort`: no list for this library object + slug → InputError "Hãy tìm đề xuất lại."; takes `BATCH` items off the list **before** `reviewCandidates`; returns `{ proposed, kept, callsLeft }`.
  - `addProposals(slug, items)` (array of `{ key: string, value: string }`, checked), `dismissProposals(slug, keys)` (string array) → null, `resetProposals(slug)` → null.
  - `cancelAi` doc comment mentions the new calls.
- `src/main/controller.ts`: `textProposals`, `prepareProposals` in `READS` (no `changed`); `prepareProposals` in `LOGGED_READS` (name + ms only). `proposeNext`, `addProposals`, `dismissProposals`, `resetProposals` are writes (emit `changed`).
- `src/shared/ipc.ts` / preload: nothing to add. The contract is the generic `invoke(name, args)`; the renderer's `api` type is derived from `makeApi` (`src/renderer/src/api.ts` `Remote`), so the new calls are typed for Task 5 automatically.

## TDD evidence
- 6 new tests appended to `src/main/controller.test.ts` (section "spec 2026-12-30-ai-de-xuat-quy-tac"); first run: all 6 failed with "Lệnh không hợp lệ: textProposals/prepareProposals".
- Tests: no `changed` from view/prepare, one per proposeNext; 61 phrases → `calls: 2`, `callsLeft` 1 then 0, then "Hãy tìm đề xuất lại."; add/dismiss/reset + argument checks; `cancelAi` mid-call → `{ code: "ProcessingError", message: "Đã huỷ." }` and no rows; prepared in library A, open B with same slug → proposeNext refused, B has no `text_proposals` rows, back to A (new object) also refused; provider label null / "Gateway chat" / null with two unchosen / chosen / "Giả"; full round (bad-format first batch whose answer contains "Arthur", second batch, re-prepare finds the 60 failed ones again, add, dismiss, reset) → log contains `proposeNext`/`prepareProposals` but no "Arthur" and no "A-thơ".
- After: `npx vitest run src/main src/boundaries` 16 files, 231 passed; `npm run typecheck` clean.

## Concerns / notes
- Parked note "story removed mid-run": not remapped. A story removed before/while scanning gives the usual storyRow InputError (names the slug, which the log may hold); removed during a call already gives "Đã huỷ." via `stillThere`. Judged sensible as is.
- `addProposals.added` still does not count already-done items (core behaviour, unchanged).
- If the renderer calls `prepareProposals` again while a `proposeNext` for the same story is in flight, the in-flight batch is not yet saved and could be found again (list replaced). Task 5 should not re-prepare during a run (its double-click guard covers it).
- No new events, so `eventLogEntry` needed no change.
