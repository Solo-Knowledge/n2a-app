# Task 7 report
Added src/core/library/video.ts (videoPreview, createVideoJob, listVideos, dropVideo, videoFileName, DEFAULT_MIX), exported from index.ts.
library.ts: videoDir/ensureVideoDir; newJob accepts 'video' (closed=1); jobSummary has `video` info; jobLabels gives story + scope for video jobs; retryJob handles video (xong-co-loi/da-huy -> cho, clears error/progress_ms). job-page.ts jobScope: "Video · chương a–b".
Classification is shared by preview and create (create re-runs it inside the tx) and reuses chapterStatus.
Decisions: a chapter with fetch_state set is skipped; "không còn ở nguồn" wins when gone_at is set. Chapters with state mat-file count as "chưa có audio". Duration = sum + (n-1)*1.5 s over ready chapters. Range validity (from<=to) gives "Khoảng chương không hợp lệ.".
Tests: video.test.ts (9). src/core: 731 passed, typecheck clean.
