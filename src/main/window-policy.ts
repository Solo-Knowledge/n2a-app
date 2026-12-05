// Which navigations the main window may do (spec dot4 D3): only its own page. Free of Electron so it can be tested.

/** `window.open` and target=_blank are always refused: the app has no external links. */
export const WINDOW_OPEN_RESULT = { action: "deny" } as const;

/** `target` is allowed only when it is the page that is loaded now (a different `#hash` is fine). */
export function isAllowedNavigation(target: string, loaded: string): boolean {
  let t: URL;
  let l: URL;
  try {
    t = new URL(target);
    l = new URL(loaded);
  } catch {
    return false;
  }
  if (l.protocol === "file:") {
    if (t.protocol !== "file:") return false;
    const strip = (u: URL) => u.href.slice(0, u.href.length - u.hash.length);
    return strip(t) === strip(l);
  }
  return t.origin === l.origin && t.origin !== "null";
}
