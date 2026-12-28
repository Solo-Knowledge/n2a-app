// The application menu in Vietnamese (spec dot4 D1), as plain data so it can be tested without Electron.
// Every item has an explicit label: a role only gives the shortcut, its own label follows the OS language.
export type MenuSpec =
  | { type: "separator" }
  | { label: string; role?: string; accelerator?: string; action?: "about" | "hide" | "quit" | "logs"; submenu?: MenuSpec[] };

const SEP: MenuSpec = { type: "separator" };

export function appMenu(o: { packaged: boolean }): MenuSpec[] {
  const view: MenuSpec[] = [
    { label: "Phóng to", role: "zoomIn" },
    { label: "Thu nhỏ", role: "zoomOut" },
    { label: "Cỡ chữ gốc", role: "resetZoom" },
    SEP,
    { label: "Toàn màn hình", role: "togglefullscreen" },
  ];
  // The author needs these in dev; a packaged build has no way to open them (webPreferences.devTools is off too).
  if (!o.packaged) view.push(SEP, { label: "Tải lại", role: "reload" }, { label: "Tải lại hẳn", role: "forceReload" }, { label: "Công cụ nhà phát triển", role: "toggleDevTools" });
  return [
    { label: "Tệp", submenu: [{ label: "Thu về khay", action: "hide" }, SEP, { label: "Thoát", action: "quit" }] },
    {
      label: "Chỉnh sửa",
      submenu: [
        { label: "Hoàn tác", role: "undo" },
        { label: "Làm lại", role: "redo" },
        SEP,
        { label: "Cắt", role: "cut" },
        { label: "Sao chép", role: "copy" },
        { label: "Dán", role: "paste" },
        { label: "Chọn tất cả", role: "selectAll" },
      ],
    },
    { label: "Xem", submenu: view },
    { label: "Cửa sổ", submenu: [{ label: "Thu nhỏ", role: "minimize" }, { label: "Đóng", role: "close" }] },
    { label: "Trợ giúp", submenu: [{ label: "Mở thư mục log", action: "logs" }, SEP, { label: "Giới thiệu n2a", action: "about" }] },
  ];
}
