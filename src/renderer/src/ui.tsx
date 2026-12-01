import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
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

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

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
