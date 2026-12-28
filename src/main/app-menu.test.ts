import { describe, expect, it } from "vitest";
import { appMenu, type MenuSpec } from "./app-menu";

type Item = Exclude<MenuSpec, { type: "separator" }>;
const walk = (m: MenuSpec[]): MenuSpec[] => m.flatMap((i) => ("submenu" in i && i.submenu ? [i, ...walk(i.submenu)] : [i]));
const roles = (m: MenuSpec[]) => walk(m).flatMap((i) => ("role" in i && i.role ? [i.role] : []));
const top = (m: MenuSpec[], label: string) => m.find((i): i is Item => "label" in i && i.label === label)!;

describe("appMenu", () => {
  it("năm menu cấp một đúng thứ tự", () => {
    expect(appMenu({ packaged: true }).map((i) => ("label" in i ? i.label : ""))).toEqual(["Tệp", "Chỉnh sửa", "Xem", "Cửa sổ", "Trợ giúp"]);
  });
  it("mọi mục đều có nhãn tường minh", () => {
    for (const packaged of [true, false])
      for (const i of walk(appMenu({ packaged }))) if (!("type" in i)) expect(i.label.trim()).not.toBe("");
  });
  it("bản đóng gói không có Tải lại và DevTools, bản dev có đủ", () => {
    const r = roles(appMenu({ packaged: true }));
    for (const x of ["reload", "forceReload", "toggleDevTools"]) expect(r).not.toContain(x);
    const d = roles(appMenu({ packaged: false }));
    for (const x of ["reload", "forceReload", "toggleDevTools"]) expect(d).toContain(x);
  });
  it("Trợ giúp có Giới thiệu n2a", () => {
    const about = top(appMenu({ packaged: true }), "Trợ giúp").submenu!.find((i) => "label" in i && i.label === "Giới thiệu n2a") as Item;
    expect(about.action).toBe("about");
  });
  it("Trợ giúp có Mở thư mục log", () => {
    const logs = top(appMenu({ packaged: true }), "Trợ giúp").submenu!.find((i) => "label" in i && i.label === "Mở thư mục log") as Item | undefined;
    expect(logs?.action).toBe("logs");
  });
  it("Tệp có Thu về khay và Thoát", () => {
    const sub = top(appMenu({ packaged: true }), "Tệp").submenu!;
    expect(sub.some((i) => "action" in i && i.action === "hide")).toBe(true);
    expect(sub.some((i) => "action" in i && i.action === "quit")).toBe(true);
  });
  it("Chỉnh sửa giữ đủ Ctrl+C/V", () => {
    const r = roles(top(appMenu({ packaged: true }), "Chỉnh sửa").submenu!);
    for (const x of ["undo", "redo", "cut", "copy", "paste", "selectAll"]) expect(r).toContain(x);
  });
});
