// The pieces the redesigned screens share (spec 4.7). Look: the "kit" block of styles.css.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { MenuToggle } from "./menu";
import { useLayer } from "./ui";
import { type DotTone, pageButtons } from "./view";

const vn = (n: number) => n.toLocaleString("vi-VN");

export function PageHead({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-top">
        <MenuToggle />
        <h1>{title}</h1>
        {actions && <div className="page-head-actions">{actions}</div>}
      </div>
      {sub && <p className="page-head-sub">{sub}</p>}
      {children}
    </header>
  );
}

/** A bar of several parts with its numbers underneath; empty parts are left out. */
export function SegmentBar({ parts, total }: { parts: { value: number; tone: DotTone | "stripe"; label: string }[]; total?: string }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="segment-bar">
      <div className="bar" aria-hidden="true">
        {shown.map((p) => <i key={p.label} className={`tone-${p.tone}`} style={{ flexGrow: p.value }} />)}
      </div>
      <div className="legend">
        {shown.map((p) => <span key={p.label} className={`tone-${p.tone}`}>{p.label} <b>{vn(p.value)}</b></span>)}
        {total && <span className="total">{total}</span>}
      </div>
    </div>
  );
}

export function FilterTabs<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string; count?: number }[]; onChange: (id: T) => void }) {
  return (
    <div className="filter-tabs" role="tablist">
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
          {o.count !== undefined && <em>{vn(o.count)}</em>}
        </button>
      ))}
    </div>
  );
}

export function StatusDot({ tone, children, className }: { tone: DotTone; children: ReactNode; className?: string }) {
  return <span className={`status-dot tone-${tone}${className ? ` ${className}` : ""}`}>{children}</span>;
}

export function Pager({ page, pages, total, from, to, size, sizes, onPage, onSize }: {
  page: number;
  pages: number;
  total: number;
  from: number;
  to: number;
  size?: number;
  sizes?: readonly number[];
  onPage: (page: number) => void;
  onSize?: (size: number) => void;
}) {
  return (
    <nav className="pager" aria-label="Trang">
      <span className="info">Hiển thị {vn(from)}–{vn(to)} / {vn(total)}</span>
      <button aria-label="Trang trước" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={14} /></button>
      {pageButtons(page, pages).map((p, i) =>
        p === "…" ? <span key={`gap${i}`} className="dots">…</span> : (
          <button key={p} aria-current={p === page ? "page" : undefined} onClick={() => onPage(p)}>{vn(p)}</button>
        ),
      )}
      <button aria-label="Trang sau" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={14} /></button>
      {sizes && onSize && (
        <select aria-label="Số dòng mỗi trang" value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {sizes.map((n) => <option key={n} value={n}>{n} / trang</option>)}
        </select>
      )}
    </nav>
  );
}

let openDrawers = 0;
/** A panel on the right. The page makes room for it (`.app.drawer-open`); Esc closes it through `guard`. */
export function Drawer({ label, onClose, children, footer, guard }: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  guard?: (close: () => void) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = () => (guard ? guard(onClose) : onClose());
  const isTop = useLayer();
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    openDrawers++;
    document.querySelector(".app")?.classList.add("drawer-open");
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTop()) close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (--openDrawers === 0) document.querySelector(".app")?.classList.remove("drawer-open");
      if (opener?.isConnected && opener !== document.body) opener.focus();
    };
  }, [opener, isTop]);
  return (
    <div ref={box} tabIndex={-1} className="drawer" role="dialog" aria-label={label}>
      <div className="drawer-body">{children}</div>
      {footer && <div className="drawer-foot">{footer}</div>}
    </div>
  );
}

export type MenuItem = { label: ReactNode; icon?: ReactNode; danger?: boolean; disabled?: boolean; title?: string; onClick: () => void };

/** A button that opens a small panel: a list of commands, or any content. Closes on a click outside or Esc. */
export function MenuButton({ label, icon, primary, iconOnly, end, disabled, items }: {
  label: string;
  icon?: ReactNode;
  primary?: boolean;
  iconOnly?: boolean;
  /** Open towards the left (for a button at the right edge). */
  end?: boolean;
  disabled?: boolean;
  items: MenuItem[] | ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const isTop = useLayer(open);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && isTop() && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, isTop]);
  return (
    <div className="menu-button" ref={box}>
      <button
        className={primary ? "primary" : iconOnly ? "ghost icon" : ""}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        aria-label={iconOnly ? label : undefined}
        title={iconOnly ? label : undefined}
        onClick={() => setOpen(!open)}
      >
        {icon}
        {!iconOnly && <>{label}<ChevronDown size={14} /></>}
      </button>
      {open && (
        <div className={`menu-panel${end ? " end" : ""}`}>
          {Array.isArray(items)
            ? items.map((it, i) => (
                <button key={i} className={it.danger ? "danger" : ""} disabled={it.disabled} title={it.title} onClick={() => (setOpen(false), it.onClick())}>
                  {it.icon}
                  {it.label}
                </button>
              ))
            : (items as ReactNode)}
        </div>
      )}
    </div>
  );
}
