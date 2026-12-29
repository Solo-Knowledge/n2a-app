# Task 3 report

Status: DONE. Commit e61852f `feat(library): cấu hình normalize chung, truyện kế thừa hoặc ghi đè (schema 15)`.

## What changed
- `store.ts`: migration step 6 (14 -> 15), SQL verbatim from the brief (`settings.text_switches`, `stories.text_switches` from `rules_off`, drop `rules_off`, table `text_rules_off`).
- `text-rules.ts`:
  - `RuleScope` adds `chung`; `SwitchId`, `SWITCH_IDS`, `Switches`, `globalSwitches`, `storySwitches`, `setGlobalSwitch` (stores only `false`; on = key removed), `setStorySwitch` (null = key removed), `setRuleOff` (INSERT OR IGNORE / DELETE, kind cat/che/thay, pattern NFC+trim), `InheritedRule`, `inheritedRules`.
  - JSON switches: broken JSON / non-object reads as `{}`; per key only booleans count.
  - Private `storyLevels` reads the four levels once (chung `scope_key=''`, nguon, provider, truyen), applies switches (cat/che off drop those kinds at every shared level, story rules always kept) and `text_rules_off` (matched by kind + NFC-trimmed pattern at all three shared levels). `effectiveRules` builds the RuleSet from it (`reading` from the effective switches; `builtinCuts` still needs `CUT_SOURCES`).
  - `inheritedRules`: shared rows only, deduped by (kind, phrase) keeping the most specific level; a story rule with the same (kind, phrase) hides it; order chung, nguon, provider then id.
  - `scanWith`: `rules_hash` exactly per brief (`merged`, `usual` with `isDefaultReading` short-cut and `sameLines`).
  - `cleanView.story.off` now = effective switch off (keeps CleanDialog working); `setRulesOff` removed.
  - `addTextRule` accepts scope `chung` (key `''`); api.ts still only lets nguon/truyen/provider through (left for Task 4).
- `index.ts` exports the new API. `api.ts`: `setRulesOff` -> `setStorySwitch(slug, id, on)` (`oneOf(id, SWITCH_IDS)`, `on` boolean or null). `CleanDialog.tsx`: the two ticks call `api.setStorySwitch(slug, "cat"|"che", checked)` (sets an explicit story value; Task 6 replaces them).
- `test-helpers.ts`: `makeV14Library` (6 steps). `open.test.ts`, `smoke.mjs`: 14 -> 15.

## Tests (text-rules.test.ts)
Migration rules_off -> switches; upgrade keeps audio (clean chapter with `...` and `:` line, watermark chapter with old rules_hash, hand-edited chapter), second scan 0; chung rule on file/webnovel-vn/later story; cat switch global off / story on / null; setRuleOff across three levels, other story untouched, survives delete+re-add, off:false restores; inheritedRules dedupe/override/off/switch and cascade on story delete; dots off outdates only the chapter with `...`, back on fits; story override dots:true unaffected; hand edit over `Hắn nói:` + `“Đi.”` not outdated by colon off (verified this test fails if the comparison ignores the merge); 8 switch combos: text sent to FakeProvider == chapterReading lines; missing text file does not stop the scan. Two old tests moved from `rules_off`/`setRulesOff` to `setStorySwitch`.

Results: typecheck OK; full vitest 1282 passed, 1 skipped; `N2A_OUT_DIR=<tmp> npm run check` passed (smoke OK).

## Concerns
- The upgrade-keeps-audio test also passed before the migration existed (it guards against regression, not new behavior).
- `inheritedRules` treats a story cat/che rule with the same phrase as replacing the inherited one (by kind+phrase); the brief only specified this for "thay".
- Docs (AGENTS.md schema notes, nghiep-vu, thiet-ke) not updated here; assumed a later task.
