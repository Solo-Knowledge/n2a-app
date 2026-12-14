// Which navigations the main window may do (spec dot4 D3): only its own page. Free of Electron so it can be tested.

/** `window.open` and target=_blank are always refused: a source page opens through `openSourcePage` in the system browser. */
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

/** The few members of Electron's WebContents the guard touches. */
export interface GuardedContents {
  on(event: string, listener: (ev: { preventDefault(): void }, url: string) => void): unknown;
  getURL(): string;
  setWindowOpenHandler(handler: () => typeof WINDOW_OPEN_RESULT): unknown;
}

/** Every way a page can leave itself (a link, a dropped file, a redirect, a frame) is cancelled unless it stays on the page. */
export function guardNavigation(contents: GuardedContents): void {
  for (const event of ["will-navigate", "will-redirect", "will-frame-navigate"]) {
    contents.on(event, (ev, url) => {
      if (!isAllowedNavigation(url, contents.getURL())) ev.preventDefault();
    });
  }
  contents.setWindowOpenHandler(() => WINDOW_OPEN_RESULT);
}
