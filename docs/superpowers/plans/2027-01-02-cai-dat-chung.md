# Cài đặt chung: kế hoạch

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hai công tắc trong mục "Cài đặt chung", rồi phát hành v0.3.1.

**Architecture:** `src/main/general.ts` (không phụ thuộc Electron) đọc/ghi `closeToTray` trong `config.json` và định nghĩa `LoginItem`; `index.ts` nối `app.get/setLoginItemSettings`. Gỡ cài đặt dọn registry trong `installer.nsh`.

**Spec:** `docs/superpowers/specs/2027-01-02-cai-dat-chung-design.md`

## Global Constraints

- Chữ trên giao diện đúng nguyên văn mục 2 của spec.
- Mục Run tên `n2a`, tham số `--hidden`. Đọc bằng `executableWillLaunchAtLogin`: với `name` riêng, Electron không tính được `openAtLogin`.

## Review Focus

- `config.json` hỏng: nút X vẫn ẩn xuống khay, lưu thì báo lỗi, không ghi đè file (`general.test.ts`).
- Windows từ chối ghi registry: báo lỗi, công tắc không hiện sai (`controller.test.ts`).
- Mở ẩn rồi bấm khay hoặc mở lần hai: cửa sổ hiện ra (e2e `general`).
- Cập nhật không làm mất mục khởi động, gỡ thì xoá (`installer-windows.mjs`).

### Task 1: Lõi và lệnh

- [x] `general.ts`: `HIDDEN_ARG`, `type LoginItem = { get(): boolean; set(on: boolean): void }`, `readCloseToTray(env): boolean`, `saveCloseToTray(on, env): Promise<void>`; test trước.
- [x] Lệnh `generalSettings() → { openAtLogin: boolean | null; closeToTray: boolean }` (null = không hỗ trợ), `setOpenAtLogin(on)`, `setCloseToTray(on)`; không cần thư viện; giá trị không phải boolean bị từ chối.

### Task 2: Cửa sổ, giao diện, e2e

- [x] `index.ts`: `--hidden` tạo cửa sổ ẩn (vẫn cần cửa sổ để nhận `session-end`), đóng cửa sổ theo `closeToTray`.
- [x] Mục `set-general` đứng đầu `SettingsScreen.tsx`; luồng e2e `general.mjs`; `text-config.mjs` đếm chín mục.

### Task 3: Bộ cài, tài liệu, phát hành

- [x] `installer.nsh` xoá mục Run khi gỡ thật (`isUpdated` sai) và mục đó trỏ vào `$INSTDIR`; `installer-windows.mjs` kiểm.
- [x] README, AGENTS, thiết kế hệ thống, roadmap. `npm run check`, e2e, review, PR, CI xanh, merge, tag `v0.3.1`.
