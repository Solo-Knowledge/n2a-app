import { describe, expect, it } from "vitest";
import { isAllowedNavigation, WINDOW_OPEN_RESULT } from "./window-policy";

describe("isAllowedNavigation", () => {
  const file = "file:///app/renderer/index.html";
  it("cho trang đang tải, kể cả khác #hash", () => {
    expect(isAllowedNavigation(file, file)).toBe(true);
    expect(isAllowedNavigation(`${file}#/x`, file)).toBe(true);
  });
  it.each(["file:///etc/passwd", "file:///app/renderer/other.html", "https://example.com/", "javascript:alert(1)", "data:text/html,x", "not a url"])(
    "từ chối %s",
    (t) => expect(isAllowedNavigation(t, file)).toBe(false),
  );
  it("dev server: so nguồn gốc, không so tiền tố", () => {
    const dev = "http://localhost:5173/";
    expect(isAllowedNavigation("http://localhost:5173/#x", dev)).toBe(true);
    expect(isAllowedNavigation("http://localhost:5173.evil.com/", dev)).toBe(false);
    expect(isAllowedNavigation("http://localhost:5174/", dev)).toBe(false);
  });
  it("trang đang tải không phải URL thì từ chối hết", () => {
    expect(isAllowedNavigation(file, "")).toBe(false);
  });
  it("không bao giờ mở cửa sổ mới", () => {
    expect(WINDOW_OPEN_RESULT).toEqual({ action: "deny" });
  });
});
