# Task 5 report
Added core/media/timeline.ts (chapterSpans, ffmetadata), parseSrt/concatSrt in core/subtitles/srt.ts. Tests in media/timeline.test.ts (incl. real ffmpeg lavfi + ffprobe -show_chapters roundtrip) and subtitles/subtitles.test.ts. typecheck clean; 44 tests pass.
Note: srt tests were added to existing subtitles.test.ts (the repo's srt test file) rather than a new srt.test.ts.
