import { AlertTriangle, FileUp, FolderOpen, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BadLine } from "../../core/proxy/parse";
import type { ProxyMode } from "../../core/sources/config";
import type { SourceLimitView } from "../../shared/ipc";
import { api, errorText, useLive } from "./api";
import { StatusDot } from "./kit";
import { fmtClock, useUi } from "./ui";
import { nextFaultEnd, proxyBadText, proxyCountText, proxyRowText, type ProxyRowView, PROXY_USE_ROWS } from "./view";

const MODES: { id: ProxyMode; label: string; note: string }[] = [
  { id: "fixed", label: "Cố định một proxy", note: "Mọi nguồn bật proxy đi qua dòng bạn chọn." },
  { id: "sequential", label: "Lần lượt", note: "Mỗi nguồn bám một dòng, bị chặn thì sang dòng kế tiếp." },
  { id: "perRequest", label: "Mỗi lượt gọi", note: "Mỗi lượt gọi đi qua dòng kế tiếp trong danh sách." },
];
const OFFLINE = "Mất kết nối mạng, chưa kiểm được proxy nào.";
const TONE = { ok: "ok", off: "none", busy: "run" } as const;
/** A check of the whole list sends one event per line: the list reloads at most this often. */
const RELOAD_EVERY_MS = 500;

/**
 * The proxy list of Settings: what it is used for, the mode, one row per line with its check, the sources it is used by (Lần lượt) or the
 * chosen line (Cố định), and its faults; adding by paste or file. No password ever reaches this screen from main.
 */
export function ProxySettings({ sources, limits }: { sources: { id: string; name: string }[]; limits: SourceLimitView[] | undefined }) {
  const { notify, confirm } = useUi();
  const { data: st, error, reload } = useLive(() => api.proxyState(), [], { queue: false, every: RELOAD_EVERY_MS });
  const [paste, setPaste] = useState("");
  const [pasteBad, setPasteBad] = useState<BadLine[]>([]);
  const [busy, setBusy] = useState(false);
  // The row whose "+ Nguồn" list is open.
  const [picking, setPicking] = useState<string | null>(null);
  const busyRef = useRef(false);

  // A fault that ends goes away by itself: reload when the first one shown ends.
  useEffect(() => {
    if (!st) return;
    const next = nextFaultEnd(st.rows, Date.now());
    if (next === null) return;
    const t = setTimeout(reload, Math.min(next - Date.now() + 200, 2_000_000_000));
    return () => clearTimeout(t);
  }, [st, reload]);

  const names = Object.fromEntries(sources.map((s) => [s.id, s.name]));
  const proxyOn = (id: string) => limits?.find((l) => l.source === id)?.proxy ?? false;
  const guard = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error")).finally(reload);
  // Adding and removing lines write proxies.txt: one at a time.
  const write = async (fn: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await guard(fn);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const check = (ids?: string[]) =>
    guard(async () => {
      const r = await api.checkProxies(ids);
      if (r.offline) notify(OFFLINE, "warn");
    });
  const added = (r: { added: number; duplicate: number; bad: BadLine[] } | null) => {
    if (!r) return;
    setPasteBad(r.bad);
    const parts = [`Đã thêm ${r.added} proxy`];
    if (r.duplicate > 0) parts.push(`bỏ qua ${r.duplicate} dòng trùng`);
    if (r.bad.length > 0) parts.push(`${r.bad.length} dòng sai`);
    notify(`${parts.join(", ")}.`, r.bad.length > 0 ? "warn" : undefined);
  };
  const add = () =>
    write(async () => {
      const r = await api.addProxies(paste);
      setPaste("");
      added(r);
    });
  const removeDead = () =>
    write(async () => {
      const n = st?.counts.dead ?? 0;
      if (!(await confirm(`Xoá ${n} dòng proxy hỏng khỏi proxies.txt? Proxy hỏng là dòng kiểm không qua hoặc đang lỗi kết nối.`, "Xoá"))) return;
      const removed = await api.removeDeadProxies();
      notify(`Đã xoá ${removed} proxy hỏng.`);
    });

  if (error && !st) return <p className="error">{error}</p>;
  if (!st) return <p className="muted">Đang tải…</p>;
  const mode = st.mode;
  const row = (r: ProxyRowView, i: number) => {
    const t = proxyRowText(r, fmtClock, names);
    const free = sources.filter((s) => !r.sources.includes(s.id));
    return (
      <li key={r.id} className="proxy-row" data-proxy={r.id}>
        <div className="proxy-main">
          {mode === "fixed" && (
            <input type="radio" name="proxy-fixed" aria-label={`Dùng ${r.shown}`} checked={st.fixed === r.id} onChange={() => guard(() => api.setFixedProxy(r.id))} />
          )}
          <span className="proxy-no muted">{i + 1}</span>
          <span className="proxy-addr">{r.shown}</span>
          <StatusDot tone={TONE[t.tone]} className="proxy-check">{t.text}</StatusDot>
          <span className="proxy-actions">
            <button className="sm" disabled={r.check === "checking"} onClick={() => check([r.id])}>Kiểm tra</button>
            <button className="sm danger" aria-label={`Xoá ${r.shown}`} disabled={busy} onClick={() => write(() => api.removeProxies([r.id]))}><Trash2 size={13} />Xoá</button>
          </span>
        </div>
        {mode === "sequential" && (
          <div className="proxy-sources">
            <span className="muted">Đang dùng:</span>
            {r.sources.map((id) => (
              <span key={id} className="chip" data-bound={id}>
                {names[id] ?? id}
                <button className="ghost chip-x" aria-label={`Chuyển ${names[id] ?? id} sang proxy kế tiếp`} onClick={() => guard(() => api.moveSource(id))}><X size={12} /></button>
              </span>
            ))}
            {free.length > 0 && (
              <button className="sm" aria-expanded={picking === r.id} onClick={() => setPicking((p) => (p === r.id ? null : r.id))}><Plus size={13} />Nguồn</button>
            )}
            {picking === r.id &&
              free.map((s) => (
                <button
                  key={s.id}
                  className={`sm${proxyOn(s.id) ? "" : " dim"}`}
                  title={proxyOn(s.id) ? undefined : "Nguồn này chưa bật Dùng proxy"}
                  onClick={() => (setPicking(null), guard(() => api.assignSource(s.id, r.id)))}
                >
                  {s.name}
                </button>
              ))}
          </div>
        )}
        {t.faults.map((f) => (
          <p key={f} className="source-line small warn-text proxy-fault"><AlertTriangle size={12} />{f}</p>
        ))}
      </li>
    );
  };

  return (
    <div className="proxy-settings">
      <div className="proxy-uses" role="group" aria-label="Dùng proxy cho">
        <span className="set-name">Dùng proxy cho</span>
        {PROXY_USE_ROWS.map((u) => (
          <label key={u.id} className="check">
            <input
              type="checkbox"
              role="switch"
              className="switch"
              aria-label={`Dùng proxy cho ${u.label}`}
              checked={st.use[u.id]}
              onChange={(e) => guard(() => api.setProxyUse(u.id, e.target.checked))}
            />
            <span>{u.label}</span>
            <small className="muted">{u.note}</small>
          </label>
        ))}
        <p className="muted small-note">Việc tắt ở đây gọi thẳng từ IP của bạn. Việc bật thì không bao giờ gọi thẳng, kể cả khi hết proxy.</p>
      </div>
      <div className="proxy-modes" role="radiogroup" aria-label="Cách dùng proxy">
        <span className="set-name">Cách dùng</span>
        {MODES.map((m) => (
          <label key={m.id} className="voice-pick" title={m.note}>
            <input type="radio" name="proxy-mode" checked={mode === m.id} onChange={() => guard(() => api.setProxyMode(m.id))} />
            <span>{m.label}</span>
          </label>
        ))}
      </div>
      <p className="muted small-note">{MODES.find((m) => m.id === mode)?.note}</p>
      <div className="section-head proxy-head">
        <h3>Danh sách proxy</h3>
        {st.rows.length > 0 && <span className="muted" data-proxy-counts>{proxyCountText(st.counts)}</span>}
      </div>
      {st.rows.length > 0 ? (
        <ol className="proxy-list">{st.rows.map(row)}</ol>
      ) : (
        <div className="proxy-empty muted">
          <p>Chưa có proxy nào. Dán vào ô dưới, mỗi dòng một proxy, ví dụ:</p>
          <pre className="code">{"1.2.3.4:8000\nhttp://ten:matkhau@1.2.3.4:8000\nsocks5://1.2.3.4:1080\nsocks5://ten-{session}:matkhau@gw.vidu.com:7000"}</pre>
          <p>Dòng bắt đầu bằng # là ghi chú. Danh sách nằm trong file proxies.txt ở thư mục cấu hình.</p>
        </div>
      )}
      {st.bad.length > 0 && (
        <div className="callout proxy-bad">
          <p className="source-line">Dòng sai trong proxies.txt, chưa dùng:</p>
          <ul>{st.bad.map((b) => <li key={`${b.lineNo}`}>{proxyBadText(b)}</li>)}</ul>
        </div>
      )}
      <div className="proxy-add">
        <textarea
          className="code"
          rows={3}
          aria-label="Dán proxy"
          placeholder="Dán proxy, mỗi dòng một cái"
          spellCheck={false}
          value={paste}
          disabled={busy}
          onChange={(e) => setPaste(e.target.value)}
        />
        <button className="primary sm" disabled={busy || paste.trim() === ""} onClick={add}><Plus size={13} />Thêm</button>
      </div>
      {pasteBad.length > 0 && (
        <div className="callout proxy-bad" role="alert">
          <p className="source-line">Dòng sai trong phần vừa thêm, chưa lưu:</p>
          <ul>{pasteBad.map((b) => <li key={`${b.lineNo}`}>{proxyBadText(b)}</li>)}</ul>
        </div>
      )}
      <div className="proxy-tools">
        <button className="sm" disabled={busy} onClick={() => write(async () => added(await api.importProxyFile()))}><FileUp size={13} />Nạp từ file .txt</button>
        <button className="sm" onClick={() => guard(() => api.openProxyFolder())}><FolderOpen size={13} />Mở thư mục</button>
        <button className="sm" disabled={st.rows.length === 0} onClick={() => check()}><RefreshCw size={13} />Kiểm tra tất cả</button>
        <button className="sm danger" disabled={busy || st.counts.dead === 0} onClick={removeDead}><Trash2 size={13} />Xoá proxy hỏng</button>
      </div>
      <p className="muted">Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.</p>
    </div>
  );
}
