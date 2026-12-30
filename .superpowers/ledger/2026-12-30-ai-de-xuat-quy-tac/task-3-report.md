# Task 3 report: Quét, lưu và thêm quy tắc (schema 16)

Status: DONE_WITH_CONCERNS (minor; see Concerns)
Commit: 46e1a7f feat(library): đề xuất quy tắc, lưu sau mỗi lượt gọi (schema 16)

## Done
- `store.ts`: migration step 7 (15 -> 16) creates `text_proposals` exactly as in the brief (ON DELETE CASCADE on story). `Db.isOpen` getter added; `Db.close()` is now idempotent (needed so a library closed mid-call can still be cleaned up; also used for "library still open" check).
- `test-helpers.ts`: `makeV15Library` (7 steps).
- `library.ts`: public `completeText(prompt, {signal})` = `aiCall` + `withSafeRetry`; `summarizeStory` now uses it.
- `text-rules.ts`: `insertRule` split into exported `checkRule(p)` (all validation, returns normalized pattern/replacement, no DB) and exported `insertRule`. `NewRule` and `MAX_RULE_CHARS` exported. Behaviour of existing callers unchanged.
- `rule-proposals.ts` (new): `RUN_MAX`, `BATCH`, `findCandidates`, `reviewCandidates`, `Proposal`, `proposalsView`, `addProposals`, `dismissProposals`, `resetProposals`; exported via `core/library/index.ts`.
- `open.test.ts` and `scripts/smoke.mjs` hard-coded schema 15 -> 16.

## TDD evidence
- Wrote `src/core/library/rule-proposals.test.ts` first; `npx vitest run src/core/library/rule-proposals.test.ts` failed (module `./rule-proposals` not found).
- After implementation: 24 tests pass (all 14 from the brief + extras: thay-rule output not collected (focus 2), cancelled scan, bad-format reply writes nothing, >BATCH refused without calling, story removed during call, library closed during 2nd call with 1st batch intact after reopening (focus 3), known readings passed to later calls, unknown key, no-effect refusal, existing identical story rule = done).
- `npx vitest run src/core src/boundaries`: 73 files, 1093 passed, 1 skipped. `npx vitest run src/main src/renderer`: 321 passed. `npm run typecheck`: clean. Smoke not run (needs build); only its expected version number changed.

## Decisions where the brief was ambiguous
- `findCandidates` uses the automatic text (`cleanText(raw)`), never hand edits (spec: rules only act on the automatic reading). Skips `fetch_state` not NULL, read errors, and files whose sha256 (after `normalizeStoredText`) differs from `text_hash`. Yields with `setImmediate` after every chapter; cancel or a closed library -> `ProcessingError("Đã huỷ.")`.
- `reviewCandidates` with more than BATCH items throws `InputError` (no call made) rather than silently truncating. Bad JSON -> the `ProviderError` from `parseProposals` is rethrown as `ProcessingError` with the same fixed message (no answer text). After the call: abort check, then library open + story (by id, so a new story with the same slug does not count) exists, re-checked inside the write transaction. Validity is judged against the rules as they are after the call. Rows written with `INSERT OR IGNORE` so a concurrent run never overwrites a user's decision.
- Answers usable but rejected -> stored `giu` with action `giu`, value "". Also `giu` when the story already has the same (kind, pattern) rule.
- `preselect`: `sure` and not (`sua` and some word of the phrase starts with an uppercase letter and the phrase has no `*`/U+FFFD).
- `known`: story `thay` rules + pending `doc` proposals, newest first by `created_at` (tie: id/rowid), max 100.
- `proposalsView` hides a pending row when the story has a rule whose pattern equals the phrase, or a rule of the kind/pattern it would become (che pattern = value for masked phrases that fit). Order = insertion (rowid), i.e. candidate ranking.
- `addProposals`: messages (no phrase): "Đề xuất này không còn.", "Chữ thay không được để trống.", "Chữ thay giống hệt cụm từ.", "Quy tắc này không đổi được chỗ nào.", or a `checkRule` message. Everything is validated against the rules before any item is added; then one transaction inserts (dedup by kind+pattern, including within the call) and deletes the proposal rows. A no-effect item whose exact rule the story already has is treated as done (row removed, not counted in `added`). `added` = rules actually inserted (two masks -> 1). Duplicate keys in the input are ignored. For `cat`, the value is ignored.
- Effect check uses `snippets[0]` with `applyRules` (effective rules vs. + the new story rule).

## Concerns
- `Db.close()` changed to be idempotent and `Db.isOpen` added; small change to a shared class (low risk, all tests pass).
- Docs (AGENTS.md, thiet-ke-he-thong.md, ROADMAP) still say schema 15; left for Task 6 per plan.
- Smoke script edited but not executed here.

## Fix after review (Important: provider error text could echo the prompt)
Commit: see `fix(library): lỗi AI của đề xuất quy tắc không mang cụm từ` (after 46e1a7f).
- `Library.completeText(prompt, { signal, hideDetail })`: with `hideDetail`, any failure other than a cancel ("Đã huỷ.") or an `InputError` (incl. `AiNotConfigured`) is rethrown as a fixed `ProcessingError`: "AI báo lỗi khi xử lý lượt này." or, for a `TransientProviderError`, "AI tạm thời không trả lời được lượt này. Hãy thử lại sau."; " (HTTP <status>)" is added when the cause is an `HttpStatusError`. `aiCall` gained an option to keep the original provider error as `cause` (only used for this). `summarizeStory` is unchanged (no `hideDetail`).
- `reviewCandidates` calls `completeText` with `hideDetail: true`. The bad-format error from `parseProposals` already uses a fixed message.
- Test added: `PermanentProviderError` whose message contains "Arthur", an `HttpStatusError("Arthur", 400)` and a plain `Error("Arthur")` -> no thrown message contains "Arthur" (400 gives "AI báo lỗi khi xử lý lượt này (HTTP 400)."), nothing written. Saw it fail first. The two-batches test now expects the fixed message.
- `npx vitest run src/core src/boundaries`: 1094 passed, 1 skipped; `npm run typecheck` clean.
- The error thrown to callers is a new `ProcessingError` with no `cause`, so the provider text does not travel with it.
