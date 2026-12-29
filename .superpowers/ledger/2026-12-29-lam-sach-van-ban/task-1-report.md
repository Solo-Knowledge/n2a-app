# Task 1 report
Added src/core/text/rules.ts, builtin-rules.ts, rules.test.ts; autoSpeech(raw, rules = NO_RULES) in speech.ts with 2 new tests.
All brief tests written first-pass and passing, plus 22-phrase sweep and a literal "$&" replacement test.
Full npm test: 80 files, 1176 passed, 1 skipped. Typecheck clean. CHUNKER_VERSION untouched.
Decisions: fitsMask = word count + letters per word only; internal fitsExact (fixed letters must match) is used for restoring and suggestions.
Ambiguous story-level match falls through to the source level. Provider-level "thay" overrides story/source with the same pattern.
Whitespace in patterns matches [^\S\n]+ (never crosses a line). BUILTIN_CUTS is exported with flags gimu.

## Fix round
- escapeRe no longer escapes '-' (invalid under the u flag); RegExp construction in cut/thay is wrapped in try/catch (bad rule skipped).
- Text and patterns are NFC-normalized in applyRules/patternSource. Comment documents provider > story > source for "thay".
- New tests: patterns with - \ [ | ( ] {1}, whitespace-only/empty pattern, empty replacement, ambiguous story mask falling through to source.
