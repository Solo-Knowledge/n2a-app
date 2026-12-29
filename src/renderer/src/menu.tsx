// The side menu's state: docked, hidden by the user, or popped over the page in a narrow window (spec bố cục rộng).
import { Menu } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, useLive } from "./api";
import { fmtClock } from "./ui";
import { type MenuMode, menuMode, queueView } from "./view";

const KEY = "n2a.menu-hidden";
const DEFAULT_LIMIT = 1000;

type Ctx = { mode: MenuMode; toggle(): void; close(restoreFocus?: boolean): void; hide(): void; setLimit(px: number): void };
const MenuCtx = createContext<Ctx | null>(null);

function readHidden(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function writeHidden(hidden: boolean) {
  try {
    localStorage.setItem(KEY, hidden ? "1" : "0");
  } catch {
    // the choice then only lasts until the app closes
  }
}

const query = (limit: number) => `(max-width: ${limit - 1}px)`;

/** Renders `.app` and keeps its mode class (`menu-hidden` / `menu-over`) in step. */
export function MenuProvider({ children }: { children: ReactNode }) {
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  // `seen` remembers which limit the last answer was for, so a new limit never shows the old answer for a render.
  const [seen, setSeen] = useState(() => ({ limit: DEFAULT_LIMIT, matches: window.matchMedia(query(DEFAULT_LIMIT)).matches }));
  const narrow = seen.limit === limit ? seen.matches : window.matchMedia(query(limit)).matches;
  const [userHidden, setUserHidden] = useState(readHidden);
  const [popped, setPopped] = useState(false);
  const app = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia(query(limit));
    setSeen({ limit, matches: mq.matches });
    const on = (e: MediaQueryListEvent) => setSeen({ limit, matches: e.matches });
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [limit]);
  // Leaving the narrow state drops the popped menu; the user's own choice is never touched here.
  useEffect(() => {
    if (!narrow) setPopped(false);
  }, [narrow]);

  const mode = menuMode({ narrow, userHidden, popped });
  // classList, not the className prop: the chapter drawer adds `drawer-open` to the same element.
  useLayoutEffect(() => {
    const el = app.current;
    if (!el) return;
    el.classList.toggle("menu-hidden", mode === "hidden");
    el.classList.toggle("menu-over", mode === "over");
  }, [mode]);
  // After the menu goes away by Esc, the shade or its own hide button, focus goes to "Hiện menu".
  useEffect(() => {
    if (mode !== "docked" && refocus.current) {
      refocus.current = false;
      // Pages kept in the DOM but hidden also hold a toggle: take the visible one.
      const all = [...document.querySelectorAll<HTMLElement>("[data-menu-toggle]")];
      (all.find((b) => !b.closest("[hidden]")) ?? all[0])?.focus();
    }
  }, [mode]);

  const toggle = useCallback(() => {
    if (narrow) return setPopped((p) => !p);
    setUserHidden((h) => {
      writeHidden(!h);
      return !h;
    });
  }, [narrow]);
  const close = useCallback((restoreFocus = false) => {
    refocus.current = restoreFocus;
    setPopped(false);
  }, []);
  // The sidebar's own hide button: focus moves to "Hiện menu" once the menu is gone.
  const hide = useCallback(() => {
    refocus.current = true;
    toggle();
  }, [toggle]);
  const ctx = useMemo<Ctx>(() => ({ mode, toggle, close, hide, setLimit }), [mode, toggle, close, hide]);
  return (
    <MenuCtx.Provider value={ctx}>
      <div className="app" ref={app}>{children}</div>
    </MenuCtx.Provider>
  );
}

export function useMenu(): { mode: MenuMode; toggle(): void; close(restoreFocus?: boolean): void; hide(): void } {
  const c = useContext(MenuCtx);
  if (!c) throw new Error("useMenu outside MenuProvider");
  return c;
}

/** While mounted, the menu hides below `px` instead of the default 1000. */
export function useNarrowLimit(px: number): void {
  const c = useContext(MenuCtx);
  const set = c?.setLimit;
  useEffect(() => {
    set?.(px);
    return () => set?.(DEFAULT_LIMIT);
  }, [set, px]);
}

/** "Hiện menu": null while the menu is docked. A dot says the queue is running or stopped. */
export function MenuToggle(): ReactNode {
  const c = useContext(MenuCtx);
  if (!c || c.mode === "docked") return null;
  return <Toggle toggle={c.toggle} />;
}

function Toggle({ toggle }: { toggle(): void }) {
  const { data: q } = useLive(() => api.queueStatus(), []);
  const tone = q ? queueView(q, (s) => s, fmtClock).tone : "idle";
  const note = tone === "run" ? ", hàng chờ đang chạy" : tone === "warn" ? ", hàng chờ bị dừng" : "";
  return (
    <button className="ghost icon menu-toggle" data-menu-toggle="" aria-label={`Hiện menu${note}`} title="Hiện menu" onClick={toggle}>
      <Menu size={18} />
      {note && <span className={`dot ${tone}`} aria-hidden="true" />}
    </button>
  );
}
