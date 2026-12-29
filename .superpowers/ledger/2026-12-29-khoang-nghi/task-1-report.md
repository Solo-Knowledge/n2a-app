# Task 1 report
Done: src/core/media/pauses.ts + pauses.test.ts (15 tests). Typecheck and full vitest pass (82 files, 1224 tests).
Deviation: a head/tail silence is recognised only when it touches the segment's start/end exactly (not "within 50 ms"), so the join strip stays contiguous and no sound is ever cut.
Final partial 10 ms cell counts as a cell. Fades: linear 5 ms to 0 at each junction (jump at junction is 0).

Review fix: layout closures now capture only small numbers (MapState), not the Prepared segment; dead 'let inner' removed; added a GC-based test that the layout does not retain segments.
