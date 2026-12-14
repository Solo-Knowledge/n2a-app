import { createContext, type DragEvent, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, CircleX, Clock, LoaderCircle, TriangleAlert } from "lucide-react";
import { api } from "./api";
import type { Badge, Tone } from "./view";

// ---- status pills ----
export function ToneIcon({ tone }: { tone: Tone }) {
  const p = { size: 13 };
  if (tone === "ok") return <Check {...p} />;
  if (tone === "warn") return <TriangleAlert {...p} />;
  if (tone === "err") return <CircleX {...p} />;
  if (tone === "run") return <LoaderCircle {...p} className="spin" />;
  return <Clock {...p} />;
}
export function Pill({ badge, className }: { badge: Badge; className?: string }) {
  return (
    <span className={`pill ${badge.tone}${className ? ` ${className}` : ""}`}>
      <ToneIcon tone={badge.tone} />
      {badge.text}
    </span>
  );
}
export function Progress({ ratio, ok }: { ratio: number; ok?: boolean }) {
  const pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  return (
    <div className={`progress${ok ? " ok" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---- toasts and confirmations ----
type Toast = { id: number; text: string; kind: "ok" | "error" | "warn" };
type Ctx = {
  notify(text: string, kind?: Toast["kind"]): void;
  confirm(text: string, okLabel?: string): Promise<boolean>;
};
const UiContext = createContext<Ctx>({ notify: () => {}, confirm: async () => false });
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<{ text: string; ok: string; done: (v: boolean) => void } | null>(null);
  const next = useRef(1);
  const notify = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = next.current++;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "ok" ? 4000 : 9000);
  }, []);
  const confirm = useCallback((text: string, ok = "Đồng ý") => new Promise<boolean>((done) => setAsk({ text, ok, done })), []);
  return (
    <UiContext.Provider value={{ notify, confirm }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <ToneIcon tone={t.kind === "error" ? "err" : t.kind} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {ask && (
        <Modal title="Xác nhận" onClose={() => (ask.done(false), setAsk(null))}>
          <p className="pre">{ask.text}</p>
          <div className="actions">
            <button className="ghost" onClick={() => (ask.done(false), setAsk(null))}>Huỷ</button>
            <button className="primary danger" autoFocus onClick={() => (ask.done(true), setAsk(null))}>
              {ask.ok}
            </button>
          </div>
        </Modal>
      )}
    </UiContext.Provider>
  );
}

/**
 * Closing a dialog that holds changes: `guard(close)` runs `close` at once when there is nothing to lose, else asks first
 * (Esc, a click on the backdrop and the Huỷ button all go through it). Never two questions at once.
 */
export function useCloseGuard(dirty: boolean, message: string): (close: () => void) => void {
  const { confirm } = useUi();
  const asking = useRef(false);
  return useCallback(
    (close: () => void) => {
      if (!dirty) return close();
      if (asking.current) return;
      asking.current = true;
      void confirm(message, "Bỏ thay đổi").then((ok) => {
        asking.current = false;
        if (ok) close();
      });
    },
    [dirty, message, confirm],
  );
}

// ---- leaving a screen that holds unsaved text ----
let leaveGuard: ((go: () => void) => void) | null = null;
/** Navigation goes through here: whatever holds unsaved text (the chapter drawer) asks first. */
export const leave = (go: () => void): void => (leaveGuard ? leaveGuard(go) : go());
export function useLeaveGuard(guard: (go: () => void) => void): void {
  const latest = useRef(guard);
  latest.current = guard;
  useEffect(() => {
    leaveGuard = (go) => latest.current(go);
    return () => void (leaveGuard = null);
  }, []);
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
/** Open dialogs, drawers and menus, topmost last: only the topmost one reacts to the keyboard (Esc in a confirm must not close the form behind it). */
const layers: symbol[] = [];

/** Puts a layer on the keyboard stack while `open`; returns whether it is the topmost one. */
export function useLayer(open = true): () => boolean {
  const [me] = useState(() => Symbol());
  useEffect(() => {
    if (!open) return;
    layers.push(me);
    return () => void layers.splice(layers.indexOf(me), 1);
  }, [me, open]);
  return useCallback(() => layers[layers.length - 1] === me, [me]);
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Read while rendering, before React's autoFocus moves focus into the dialog: where focus goes back to on close.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const isTop = useLayer();
  useEffect(() => {
    const el = box.current!;
    const focusables = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
    if (!el.contains(document.activeElement)) (focusables()[0] ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      if (!isTop()) return;
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab") return;
      // Keep Tab inside the dialog: the page behind it is covered, so focus there would be invisible.
      const f = focusables();
      if (f.length === 0) return e.preventDefault();
      const active = document.activeElement;
      if (!el.contains(active) || (e.shiftKey && (active === f[0] || active === el))) (e.preventDefault(), f[e.shiftKey ? f.length - 1 : 0].focus());
      else if (!e.shiftKey && active === f[f.length - 1]) (e.preventDefault(), f[0].focus());
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected && opener !== document.body) opener.focus();
    };
  }, [opener, isTop]);
  return (
    // Files dropped on a dialog belong to the dialog: nothing underneath it (the story screen adds chapters) may see them.
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onDragEnter={swallow} onDragOver={swallow} onDrop={swallow}>
      <div ref={box} tabIndex={-1} className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

const swallow = (e: DragEvent) => (e.preventDefault(), e.stopPropagation());

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

// ---- thumbnails ----
const thumbs = new Map<string, Promise<string | null>>();
export function Thumb({ slug, rev, className }: { slug: string; rev: number; className?: string }) {
  const key = `${slug}|${rev}`;
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!thumbs.has(key)) thumbs.set(key, api.thumbnail(slug).catch(() => null));
    void thumbs.get(key)!.then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [key, slug]);
  return src ? <img className={`thumb ${className ?? ""}`} src={src} alt="" /> : <div className={`thumb ${className ?? ""}`} aria-hidden="true" />;
}

// ---- labels ----
export { ITEM_STATUS, JOB_STATUS, REASON } from "./view";
export const fmtTime = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString("vi-VN") : "—");
export const fmtClock = (ms: number) => new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
export const fmtBytes = (n: number) => (n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** "Chương 7 đã nằm trong job #3" lines for the chapters a job request skipped. */
export const skippedText = (skipped: { chapterId: number; jobId: number }[]) =>
  skipped.length ? `Bỏ qua ${skipped.length} chương đã nằm trong job khác: ${skipped.map((s) => `chương #${s.chapterId} (job #${s.jobId})`).join(", ")}.` : "";
