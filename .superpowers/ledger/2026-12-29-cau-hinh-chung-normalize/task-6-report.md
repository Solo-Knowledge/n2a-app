# Task 6 report
Status: DONE. CleanDialog tab "Quy tắc": five switch selects (switchOptions), "Riêng truyện này" RuleBlock, "Kế thừa" (Ghi đè inline for thay, Tắt, Mở Cài đặt, empty text), "Đã tắt cho truyện này" (Bật lại), "Đã bỏ qua". Tab "Cần xem": scope "Mọi truyện"; nguon/chung ask impactQuestion via textImpact first. view.ts: FixScope + chung, switchOptions. StoryScreen prop openTextSettings; App screen settings {section}; SettingsScreen `section` prop scrolls once.
Not checked visually (no display). Full vitest and typecheck pass; npm run check/e2e not run.
