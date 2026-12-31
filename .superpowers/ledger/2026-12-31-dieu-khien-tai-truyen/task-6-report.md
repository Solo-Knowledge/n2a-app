# Task 6 report
- saveFromSource(lib, source, url, ctx, seen?) uses seen.info (no source.story) and seen.cover (no getBytes); without seen, reads the page with priority "background".
- api.ts keeps 50 StoryInfo by `${sourceId} ${url}` (oldest dropped); cover bytes decoded from coverCache. discoverSave ignores extra args.
- Tests added in sourced.test.ts and controller.test.ts; RED seen (3 failures) before the code. library + controller tests: 649 pass; typecheck clean.
- The stopped-source and name tests passed already (existing behaviour), kept as guards.
