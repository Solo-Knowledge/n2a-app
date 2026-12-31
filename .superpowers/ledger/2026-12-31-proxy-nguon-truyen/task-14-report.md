# Task 14 report: Màn hình proxy

Status: DONE. Commit `775cfdd` feat(ui): quản lý proxy trong Cài đặt.

## What changed
- `src/renderer/src/view.ts` (+tests in `view.test.ts`):
  - `proxyRowText(r, clock, names = {})` → `{ tone: "ok"|"off"|"busy", text, faults }`. Texts: `khả dụng · VN · 0,4 giây`
    (country left out when empty), `không khả dụng · Quá giờ · 10:21`, `đang kiểm…`, `chưa kiểm`,
    `không khả dụng · Không đổi được IP · <giờ>`, `không khả dụng · Trả lời lạ · <giờ>`. Fault lines:
    `truyenhh.com: Gọi quá nhanh (429), dùng lại lúc 10:38` (source name from `names`, id otherwise; no ", dùng lại lúc"
    when `until` is null); 407 → `Sai tài khoản proxy (407), sửa dòng này để dùng lại`, once per row (no source prefix).
  - `proxyCountText`, `proxyBadText` (`Dòng N: shown (why)`), `nextFaultEnd(rows, now)`, `canPickProxy(proxyOn, mode)`.
  - `liveDelay` takes `every` (minimum reload gap); `useLive` passes it through. Test added.
- `src/renderer/src/ProxySettings.tsx` (new): mode radios (Cố định một proxy / Lần lượt / Mỗi lượt gọi) with a one-line
  note, count line, ordered rows (number, masked address, StatusDot, Kiểm tra, Xoá). Lần lượt: "Đang dùng:" chips with an
  X (`moveSource`) and "+ Nguồn" that opens buttons for the other sources (sources without "Dùng proxy" dimmed, still
  clickable, with a title). Cố định: a radio per row (`setFixedProxy`). Fault lines (AlertTriangle icon) in all modes.
  Empty list: guidance with line examples. Bad lines of proxies.txt (`state.bad`) and of the last paste/import listed
  with line numbers. Paste box + Thêm, Nạp từ file .txt, Mở thư mục, Kiểm tra tất cả, Xoá proxy hỏng (confirm with
  "Xoá N dòng proxy hỏng khỏi proxies.txt?"). Offline check → toast `Mất kết nối mạng, chưa kiểm được proxy nào.`
  Final line `Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.` Reloads: `useLive` with
  `{ queue: false, every: 500 }` (debounce for the per-line `sources-changed` events) plus a timer to the first fault end.
- `SettingsScreen.tsx`: section `set-proxy` "Proxy" after `set-sources`; per-source "Dùng proxy" switch
  (`setSourceProxy`, aria-label `<name> dùng proxy`); `sourceLimits` reload throttled to 500 ms.
- `SourceBlockedNotice.tsx`: `canPickProxy` now real (source proxy on + mode fixed, from `proxyState`); button
  "Chọn proxy khác" → `onEdit(source, "set-proxy")`. `App.tsx` `openSourceSettings(source, section)`, prop types of
  Library/StoryScreen updated. Settings' own notice switches to the Proxy section.
- `styles.css`: proxy classes (existing tokens only).
- `scripts/e2e/flows/text-config.mjs`: section list now has `set-proxy` (eight sections).

## Verification
- `npm run typecheck`, `npx vitest run src/renderer` (147 pass), `npm run build:app`: pass.
- `npm test`: 105 files, 1794 passed, 1 skipped.
- e2e flows `text-config` and `source-limit` run under xvfb: OK.
- Screenshots taken with a throw-away script (not committed) of the Proxy section in Lần lượt and Cố định and of the
  sources section: layout looked right (dark tokens, chips, radios, buttons aligned).

## Concerns / notes
- Brief wrote `same-ip` → `không khả dụng · Không đổi được IP` (no time) while the timeout example has a time; I keep
  the check time on every failed check for consistency (tests assert the brief's text as a prefix).
- Mode/fixed radios are controlled: the new choice shows once the call returns and the state reloads (not optimistic).
- Deleting a single row has no confirm (spec only asks it for "Xoá proxy hỏng").
- No e2e for the proxy screen itself yet (Task 15 presumably).
