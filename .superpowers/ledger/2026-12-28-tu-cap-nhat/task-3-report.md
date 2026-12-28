# Task 3 report
Status: DONE. Added updateBanner/updateNote/liveDelay("update"=null) in view.ts (TDD), UpdateBanner.tsx (useUpdate + strip), App.tsx (strip on top of .content and above Setup), Settings "Phiên bản" row, CSS, e2e flow update.mjs + run-all.
Notes: "Xem thay đổi" (notes) and "Mở trang tải" both call openUpdatePage (no separate release-notes API). Drawer (fixed, z 8) covered the strip's buttons, so `.app.drawer-open .update-banner` gets margin-right 460px (found by the e2e). A dismissed failed-download strip returns null (dismissed honoured).
Tests: npm run check passes; update flow passes; full test:e2e:flows all 9 flows OK. 960x600 screenshot checked: no overflow.
