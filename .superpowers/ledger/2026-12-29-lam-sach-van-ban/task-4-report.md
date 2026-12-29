# Task 4 report
- view.ts: fixRequest, placesLabel (+ tests in view.test.ts, TDD).
- CleanDialog.tsx: two tabs (Cần xem / Quy tắc), drafts kept across reloads, useCloseGuard, stale-audio footer, rule blocks for 3 levels, ignored list.
- StoryScreen: "Làm sạch (N)" button; speech-merge: `rules` passed to both autoSpeech calls.
- Checks: typecheck, build:app, full npm test (1205 passed).
- Not viewed visually. Human check: layout/CSS of dialog, datalist suggestions, "Xem" masks list, rule forms.
- Decisions: "hong" kind with scope truyen/nguon makes a "thay" rule (pattern = phrase); "che" typed value that fits mask makes a "che" rule else "thay". Provider-level form only offers "thay" (core refuses others). Group title for che/hong shows the phrase.
