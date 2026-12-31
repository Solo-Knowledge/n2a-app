Task 2 done: Source.toc replaced by openToc/TocReader in 3 sources, Fake, downloads.ts, source-check.ts, SKILL.md.
Old toc tests run through a local `walk` helper (openToc + read loop); new tests added per brief. truyenhh empty chapter now ok/"" .
Out-of-range page -> RangeError (not in brief). Tests: src/core + controller.test.ts pass, typecheck clean.
