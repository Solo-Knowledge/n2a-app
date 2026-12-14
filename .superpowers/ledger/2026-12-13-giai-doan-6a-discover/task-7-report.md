# Task 7 report
- view.ts: discoverQuery, storyDetailLine, searchState (+3 tests, written first).
- New: Cover.tsx (discoverCover, placeholder frame, 200-entry cache), StoryDetail.tsx (modal; Lưu vào thư viện / Đã lưu + Mở truyện / Thử lại), DiscoverScreen.tsx (suggestion rows per source with refresh, Enter search per source, per-source error blocks).
- Sidebar "Discover" between Thư viện and Job (existing label is "Job", not "Hàng chờ"); App Screen "discover"; save navigates to story screen; Settings "Nguồn truyện" checkboxes via setSourceEnabled.
- typecheck, vitest (775), build:app green. UI not visually checked.
