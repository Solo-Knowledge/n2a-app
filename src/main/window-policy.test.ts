import { describe, expect, it } from "vitest";
import { guardNavigation, isAllowedNavigation, WINDOW_OPEN_RESULT, type GuardedContents } from "./window-policy";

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

describe("guardNavigation", () => {
  const page = "file:///app/renderer/index.html";
  function fake() {
    const handlers = new Map<string, (ev: { preventDefault(): void }, url: string) => void>();
    let open: unknown;
    const c: GuardedContents = {
      on: (e, l) => void handlers.set(e, l),
      getURL: () => page,
      setWindowOpenHandler: (h) => void (open = h),
    };
    guardNavigation(c);
    return { handlers, open: () => (open as () => unknown)() };
  }
  const fire = (h: ((ev: { preventDefault(): void }, url: string) => void) | undefined, url: string) => {
    let prevented = false;
    h?.({ preventDefault: () => (prevented = true) }, url);
    return prevented;
  };

  it("huỷ điều hướng ra ngoài ở cả ba sự kiện, giữ điều hướng trong trang", () => {
    const { handlers } = fake();
    expect([...handlers.keys()].sort()).toEqual(["will-frame-navigate", "will-navigate", "will-redirect"]);
    for (const h of handlers.values()) {
      expect(fire(h, "https://example.com/")).toBe(true);
      expect(fire(h, "file:///etc/passwd")).toBe(true);
      expect(fire(h, `${page}#/x`)).toBe(false);
    }
  });

  it("không mở cửa sổ mới", () => {
    expect(fake().open()).toEqual(WINDOW_OPEN_RESULT);
  });
});
