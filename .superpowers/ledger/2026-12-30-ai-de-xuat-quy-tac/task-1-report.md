# Task 1 report: Gom cụm đáng ngờ

Status: DONE_WITH_CONCERNS (concerns are minor, see below)

Commit: `d297fe5 feat(text): gom cụm đáng ngờ để đề xuất quy tắc`

## What was done

- `src/core/text/syllable.ts`: `isVietnameseSyllable(word)`. NFC + lowercase, then NFD to split the tone mark (one at most, only on a vowel) from the quality marks; the toneless word is split into initial (list, longest first) + rhyme (closed list). Special cases: `gi` + rhyme starting with `i` (via initial `g` before `i`), `qu` (rhyme may not start with o/u), `k`/`gh`/`ngh` only before e ê i (y for k), `c`/`g`/`ng` not before them, `ngh` also before `uê` (nghuệch). Rhymes ending in c/ch/p/t need sắc or nặng. Tone position is checked (`đựơc` fails): on ơ for ươ, else on the marked vowel, else the last vowel when there is a final, else first vowel (both positions for oa/oe/uy: hòa/hoà, thúy/thuý, khỏe/khoẻ, ủy/uỷ), middle of three.
- `src/core/text/rules.ts`: `applyRules` split into `beforeThay` (cuts + masks) and `thayHits` (the one-pass thay matching); `applyRules` builds its output from them (same behavior, all old tests pass), and the new `openText(cleaned, rules)` returns `{ text, free }` from the same two functions (no regex copied). `free` replaces every character a thay hit takes with ``, except `\n`. `snippetOf` is now exported.
- `src/core/text/candidates.ts`: `CandidateCollector` / `Candidate` / `CandidateKind` exactly as in the brief.
  - che/hong/rac: `findIssues` on the lines of `free` (ignored keys drop out); the issue's position is found again with `indexOf` on the free line (TextIssue shape not changed); `phrase` and snippet come from `text`, `key` = issue key.
  - ky-hieu: per whitespace chunk with edge punctuation stripped; chunk with `` skipped; web addresses/emails skipped (`://`, `www.`, common TLDs, `@…​.`). Symbol beside a letter (no digit neighbour) -> whole word (a word starting with a digit is skipped, like "5kg"); beside a digit -> symbol run + letters right after.
  - la / viet-tat: tokens `[\p{L}\p{M}\p{N}]+` on `free`, skipping ky-hieu/web ranges, words touching `*`, ``, `�`, and words starting with a digit. viet-tat = `^[A-Z]{2,}[0-9]*$` unless its letters are a syllable of 3+ letters. la = letters only, >= 2 chars, not a syllable; capitalised la words one space apart join.
  - lap: whole line, >= 3 words, <= 200 chars, not `Chương N`, no `` in free; counted by a 53-bit cyrb53 hash (`{last, chapters, count}`), text kept only once a line reaches 5 chapters.
  - Snippets: up to 3, identical snippet strings dropped, a 3rd snippet from an already-represented chapter is replaced by one from a new chapter.
  - `result()`: one candidate per key, the earlier kind wins (a `lap` whose lowercase text is a che/hong/rac key is also dropped); sorted flagged first, count desc, phrase (code-unit order).

## TDD evidence

- Tests written first: `syllable.test.ts` (brief's YES/NO + NFD/empty), `candidates.test.ts` (all 7 brief tests + 2 extra: snippet spread, web/digit/cut lines), `rules.test.ts` (openText after cuts+masks, `free` marks, applyRules unchanged).
- First run: FAIL (`Cannot find module './syllable'`, `'./candidates'`, `openText is not a function`).
- After implementation: `npx vitest run src/core/text src/boundaries` -> 14 files, 204 tests passed; `npm run typecheck` clean.
- One of my own extra test expectations was wrong (a `www.` line is correctly a `rac` issue); fixed the test to expect that rac candidate only.

## Step 6 measurements (not committed)

`src/core/text/fixtures/*.txt` are the 6 golden files (`fixtures/golden/`), all synthetic:

| file | words | candidates |
|---|---|---|
| bom-crlf.txt | 64 | none |
| breaks-headings.txt | 67 | none |
| emoji.txt | 21 | la: 6 (filler runs "aaaa…", "bbbb…", "xxxx…", "yyyy…" etc.) |
| empty.txt | 0 | none |
| hidden-nfd.txt | 39 | none |
| long-unpunctuated.txt | 347 | la: 1 ("aBcDeFgHiJ…" filler) |

Total 538 words; same numbers with and without the built-in cuts/masks. Real Vietnamese words put in `la`: **none**.

Because those fixtures are tiny, I also checked:
- `BUILTIN_MASKS`: 42 words, all accepted as syllables.
- Every word with a Vietnamese-only letter or tone mark in `docs/**/*.md`: 73,071 words, 15 distinct rejected, all non-words: `\n` artifacts from escaped strings ("nđi", "nrồi", "nmột", "ntiếng", …), "đk", "đ", and the brief's deliberate NO examples (đựơc, sêc, khôngg, kách, cánǵ). So no rhyme-table fix was needed and nothing was added to `YES`.
- Plain a–z words in the docs: rejected ones are English/code (ts, test, file, …); accepted ones include the Vietnamese unaccented-looking ones plus a few English words that happen to spell a syllable (the, run, in, on, to, try, com, …), which is expected.

## Concerns

- Unaccented Vietnamese text ("duoc", "thiet") will be collected as `la` (no horn on ươ; stop final without tone). Correct by the definition, but a story typed without diacritics would flood the list.
- `ky-hieu` symbols `< > _ ~` beside letters take the whole whitespace chunk, so system-novel markup like "<Hệ thống>" gives clusters "<Hệ" and "thống>". The brief's list includes those symbols, so I kept it.
- 2-letter all-caps syllables ("AI", "EM") count as `viet-tat`, per the brief ("from 3 letters" exemption only).
- `rac` phrases that overlap an existing thay hit use the text version as `phrase` but the issue key from `free` (contains ``); rare edge case.
- lap counting assumes each chapter is `add`ed once (chapter counted when id differs from the last one seen for that line).

## Files

- /home/runner/work/n2a-app/n2a-app/src/core/text/syllable.ts
- /home/runner/work/n2a-app/n2a-app/src/core/text/syllable.test.ts
- /home/runner/work/n2a-app/n2a-app/src/core/text/candidates.ts
- /home/runner/work/n2a-app/n2a-app/src/core/text/candidates.test.ts
- /home/runner/work/n2a-app/n2a-app/src/core/text/rules.ts
- /home/runner/work/n2a-app/n2a-app/src/core/text/rules.test.ts
