import { ChevronsLeft, Clapperboard, Compass, Library, ListChecks, Pause, Play, Settings } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { api, errorText, useLive, useProviderLabels } from "./api";
import { useMenu } from "./menu";
import { fmtClock, Progress, useLayer, useUi } from "./ui";
import { nameLookup, queueView } from "./view";

type Tab = "library" | "discover" | "jobs" | "assets" | "settings";

export function Sidebar({ tab, go, openJob }: { tab: Tab; go: (t: Tab) => void; openJob: (id: number) => void }) {
  const { notify } = useUi();
  const { mode, close, hide } = useMenu();
  const box = useRef<HTMLElement>(null);
  const isTop = useLayer(mode === "over");
  useEffect(() => {
    if (mode !== "over") return;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && isTop() && close(true);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, isTop, close]);
  const { data: q } = useLive(() => api.queueStatus(), []);
  const { data: overview } = useLive(() => api.overview(), []);
  const labels = useProviderLabels();
  const act = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));
  const item = (t: Tab, icon: ReactNode, label: string, badge?: number) => (
    <button className="nav-item" aria-current={tab === t} onClick={() => (close(), go(t))}>
      {icon}
      <span>{label}</span>
      {badge ? <span className="nav-badge">{badge}</span> : null}
    </button>
  );
  const v = q ? queueView(q, nameLookup(overview?.stories), fmtClock, labels) : null;
  const text = v && (
    <>
      <strong>{v.title}</strong>
      {v.detail && <span className="muted">{v.detail}</span>}
    </>
  );
  return (
    <>
    {mode === "over" && <div className="menu-shade" onClick={() => close(true)} aria-hidden="true" />}
    <aside className="sidebar" ref={box} tabIndex={-1} aria-label="Menu">
      <div className="logo">
        <span className="logo-mark">n2a</span>
        <span>n2a</span>
        <button className="ghost icon menu-hide" aria-label="Ẩn menu" title="Ẩn menu" onClick={hide}><ChevronsLeft size={16} /></button>
      </div>
      <nav aria-label="Điều hướng">
        {item("library", <Library size={16} />, "Thư viện")}
        {item("discover", <Compass size={16} />, "Discover")}
        {item("jobs", <ListChecks size={16} />, "Job", q?.pendingJobs)}
        {item("assets", <Clapperboard size={16} />, "Tài nguyên")}
        {item("settings", <Settings size={16} />, "Cài đặt")}
      </nav>
      {q && v && (
        <div className="queue">
          <div className="queue-head">
            <span className={`dot ${v.tone}`} aria-hidden="true" />
            {v.jobId !== null ? (
              <button className="link queue-text" onClick={() => (close(), openJob(v.jobId!))}>{text}</button>
            ) : (
              <div className="queue-text">{text}</div>
            )}
          </div>
          {v.ratio !== null && <Progress ratio={v.ratio} />}
          {v.progress && <span className="muted queue-progress">{v.progress}</span>}
          {v.wait && <span className="muted queue-progress">{v.wait}</span>}
          {q.paused ? (
            <button className="sm" onClick={() => act(() => api.resumeQueue())}><Play size={13} />Tiếp tục</button>
          ) : (
            <button className="sm" onClick={() => act(() => api.pauseQueue())}><Pause size={13} />Tạm dừng</button>
          )}
        </div>
      )}
    </aside>
    </>
  );
}
