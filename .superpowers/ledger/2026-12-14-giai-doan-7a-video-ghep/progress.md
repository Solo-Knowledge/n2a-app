# SDD ledger — plan: docs/superpowers/plans/2026-12-14-giai-doan-7a-video-ghep.md
Spec: docs/superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md (đọc được)
Deadline task mới: 1797289870
## Pre-flight (bảng)
| Cặp/Task | Kết quả |
|---|---|
| T1→T3,T7 (schema → assets/video_jobs) | khớp |
| T2→T3,T6 (video.ts: normalize → render) | khớp; T2 export runTool từ ffmpeg.ts |
| T3→T7 (assetsInUse) | khớp |
| T5→T6,T8 (chapterSpans/ffmetadata) | khớp |
| T7→T8,T9 | khớp |
| T4/T9 cùng sửa api.ts/ipc.ts | tuần tự, không xung đột |
| mỗi task tự nhất quán | không thấy mâu thuẫn |
Ruling: scan sạch, chạy tuần tự — plan nhất quán — nếu sai thì sửa ở review.
- Task 1: complete (commits c8cd4ff..66dff4a, review clean; minor: stale comment smoke.mjs:36)
- Task 2: complete (commits 66dff4a..dbbf2e1, review clean; minor: verify() không kiểm kích thước; runTool có thêm onStdout; makeMedia có video:false; dùng resolveFfmpeg() thay getTools())
- Task 3: complete (commits dbbf2e1..3af3637, 1 fix round; fix không re-review riêng)
  Ruling: openLibrary chỉ đặt lại tài nguyên khi LibraryOptions.resetAssets=true, chỉ controller.ts truyền — worker cũng gọi openLibrary và sẽ phá dòng đang xử lý — nếu sai: tài nguyên kẹt dang-xu-ly sau crash nếu controller quên truyền cờ.
  Note cho Task 4: runAssetPrep phải được controller tuần tự hoá (không chạy hai lần song song).
- Task 4: complete (commits 3af3637..353972d, 1 fix round)
  Cần người kiểm tra: tab "Tài nguyên" (AssetsScreen) chưa xem bằng mắt.
- Task 5: complete (commits 353972d..e052e73, review clean; minor để lại: escapeMeta không xử lý \r; test ffprobe chưa kiểm start/end)
- Task 6: complete (commits e052e73..c3a50c3, review clean; minor: output tương đối, abort test yếu, perf 1h chưa chạy; runTool có thêm tham số cwd)
- Task 7: complete (commits c3a50c3..d0b8de8, review clean). Cho Task 8: worker hiện đánh dấu job không có job_items là 'xong' ngay — phải thêm nhánh kind 'video' TRƯỚC nhánh !item. Minor: mix.videos không khử trùng, savedMix không clamp, videoFileName không atomic.
- Task 8: complete (commits d0b8de8..43d82ab, review clean, 5 minor parked)
  Parked minors T8: (1) runVideoJob finally xoá .work/video-<id> kể cả khi 'lost' (có thể xoá thư mục của chủ mới); (2) xoá truyện giữa lúc publish có thể để lại thư mục video/ rỗng; (3) chương bị xoá báo theo số lượng không theo số chương; (4) .part mồ côi sau crash giữa các lần rename không ai dọn; (5) video-progress không throttle.
  Cho Task 9: ghi chú "truyện đã bị xoá" nằm ở video_jobs.error của job 'xong' — UI hiện như ghi chú, không như lỗi. deleteStory/addChapter rollback nay bỏ qua job video.
- Task 9: complete (commits 43d82ab..ec8edfc, review clean, minors parked: hint sai cho tài nguyên đã xoá; tên file hiện không đồng nhất .mp4; "Tạo audio" không chặn bấm đôi; thẻ hàng chờ ở sidebar chưa hiện tiến độ video)
  Cần người kiểm tra: hộp "Tạo video", mục "Video đã tạo", dòng job video (chưa xem bằng mắt).
- Task 10: complete (commits ec8edfc..6b14e42; implementer đã chạy e2e flows + npm run check xanh; sửa bug READS thiếu trong controller.ts; review riêng gộp vào final review)
- Final review: xong; fix wave b230a26 (3 important + 1 minor), re-review clean
