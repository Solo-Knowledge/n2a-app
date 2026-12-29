# Task 2 report
Done: Chunk.paragraphEnds, FakeProvider tone mode (N2A_FAKE_TONE=1 in providers/index.ts via process.env, like the delay var), decodeFile shared in ffmpeg.ts, convert option `pauses` (shapePauses, marks from alignSentences, subtitles mapped with `at`), tests in pipeline.pauses.test.ts and chunker.test.ts.
Note: title "Chương 1: Tên" contains a colon, so the tone fake adds a 300 ms clause gap there; test expects [300,1200,300,450,650,1200].
Typecheck and full vitest pass (1233).
