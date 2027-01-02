import { Check, Play, Server, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorText, useLive } from "./api";
import { fmtClock, useUi } from "./ui";
import { blockedNotice, canPickProxy, type NoticeAction, switchedText } from "./view";

/**
 * The stopped sources (all of them, or only `source`) with what stopped them, the last block and its suggestion, and the
 * buttons of `blockedNotice`; under it the latest "changed IP" line of each source. Library, story screen and Settings.
 * `inSettings`: without the suggestion and its buttons, which the row of the source shows right below.
 * `onEdit(source)` opens its limits, `onEdit(source, "set-proxy")` the proxy list ("Chọn proxy khác").
 */
export function SourceBlockedNotice({ source, inSettings = false, onEdit }: { source?: string | null; inSettings?: boolean; onEdit: (source: string, section?: "set-sources" | "set-proxy") => void }) {
  const { notify } = useUi();
  const { data: stops } = useLive(() => api.sourceStops(), []);
  // Settings data; when config.json cannot be read the notices still show, without the suggestion.
  const { data: limits } = useLive(() => api.sourceLimits(), []);
  // Only for "Chọn proxy khác" (Cố định); a library where proxies cannot be used just has no such button.
  const { data: proxy } = useLive(() => api.proxyState(), [], { queue: false, every: 500 });
  const [switched, setSwitched] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(
    () =>
      window.n2a.onEvent((e) => {
        if (e.type === "source-ip") setSwitched((m) => ({ ...m, [e.source]: switchedText(e) }));
      }),
    [],
  );
  if (source === null) return null;
  const shown = (stops ?? []).filter((s) => source === undefined || s.source === source);
  const lines = Object.entries(switched).filter(([id]) => (source === undefined || id === source) && !shown.some((s) => s.source === id));
  if (shown.length === 0 && lines.length === 0) return null;
  const act = (fn: () => Promise<unknown>) => {
    setBusy(true);
    fn()
      .catch((e) => notify(errorText(e), "error"))
      .finally(() => setBusy(false));
  };
  return (
    <div className="source-stops">
      {shown.map((stop) => {
        const view = limits?.find((l) => l.source === stop.source);
        // No suggestion without the limit it is compared with.
        const s = view ? stop : { ...stop, block: stop.block && { ...stop.block, suggestion: null } };
        const n = blockedNotice(s, { limit: view?.limit ?? { perSecond: null, perMinute: null, perHour: null }, ipCount: view?.ipCount ?? 1, canPickProxy: canPickProxy(view?.proxy ?? false, proxy?.mode), inSettings }, fmtClock);
        const sug = s.block?.suggestion;
        const blocked = stop.kind === "limited" || stop.kind === "refused";
        const button = (a: NoticeAction) => {
          if (a === "apply" && sug?.kind === "set")
            return <button key={a} className="sm primary" disabled={busy} onClick={() => act(() => api.applySuggestion(stop.source, { field: sug.field, value: sug.value }, true))}><Check size={13} />Áp dụng và tiếp tục</button>;
          if (a === "edit") return <button key={a} className="sm" onClick={() => onEdit(stop.source)}><SlidersHorizontal size={13} />Tự chỉnh…</button>;
          if (a === "keep") return <button key={a} className="sm" disabled={busy} onClick={() => act(() => api.resumeSource(stop.source))}><Play size={13} />{blocked && !inSettings ? "Giữ nguyên, tiếp tục" : "Tiếp tục"}</button>;
          if (a === "pick-proxy") return <button key={a} className="sm" onClick={() => onEdit(stop.source, "set-proxy")}><Server size={13} />Chọn proxy khác</button>;
          return null;
        };
        return (
          <div key={stop.source} className="fetch-state error blocked-notice" role="alert" data-source={stop.source}>
            <div className="grow">
              <p className="source-line notice-title">{n.title}</p>
              {n.lines.map((l) => <p key={l} className="source-line muted">{l}</p>)}
              {stop.waitingChecks > 0 && <p className="source-line muted">Còn {stop.waitingChecks} truyện chưa kiểm.</p>}
              {switched[stop.source] && <p className="source-line muted small" role="status">{switched[stop.source]}</p>}
            </div>
            <div className="notice-actions">{n.actions.map(button)}</div>
          </div>
        );
      })}
      {lines.map(([id, text]) => <p key={id} className="source-line muted small source-ip-line" role="status" data-source={id}>{text}</p>)}
    </div>
  );
}
