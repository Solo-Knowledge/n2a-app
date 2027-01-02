import { Check, Download, FolderOpen, Plus, RefreshCw, RotateCcw, Star, Trash2, Upload, X } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import type { LimitField } from "../../core/sources/limits";
import type { AppState, SourceLimitView } from "../../shared/ipc";
import { limitText, suggestionText } from "../../shared/source-text";
import { api, errorText, useLive } from "./api";
import { ImageProviderDialog } from "./ImageProviderDialog";
import { ImportSettingsDialog } from "./ImportSettingsDialog";
import { FilterTabs, PageHead, StatusDot } from "./kit";
import { PauseDialog } from "./PauseDialog";
import { ProxySettings } from "./ProxySettings";
import { ProviderDialog, type ProviderInfo } from "./ProviderDialog";
import { RemoveProviderDialog } from "./RemoveProviderDialog";
import { SourceBlockedNotice } from "./SourceBlockedNotice";
import { TextRulesSettings } from "./TextRulesSettings";
import { TtsLimitRow } from "./TtsLimitRow";
import { fmtBytes, fmtClock, useUi } from "./ui";
import { useUpdate } from "./UpdateBanner";
import { aiGroupNote, updateNote, aiUse, chapterRuns, limitInput, providerStatus, sourceProxyText, voiceLabel } from "./view";

type Kind = "tts" | "image" | "text";
const vn = (n: number) => n.toLocaleString("vi-VN");
/** The first entry of the list on the left: every section, one under the other. */
const ALL = "all";
const SECTIONS = [
  { id: "set-general", label: "Cài đặt chung" },
  { id: "set-read", label: "Đọc mặc định" },
  { id: "set-providers", label: "Provider" },
  { id: "set-sources", label: "Nguồn truyện" },
  { id: "set-proxy", label: "Proxy" },
  { id: "set-text", label: "Chuẩn hoá văn bản" },
  { id: "set-library", label: "Thư viện & bộ nhớ" },
  { id: "set-backup", label: "Sao lưu & chuyển máy" },
  { id: "set-support", label: "Hỗ trợ" },
];
const KINDS: { id: Kind; label: string; add: string; empty: string }[] = [
  { id: "tts", label: "Đọc (TTS)", add: "Thêm provider TTS", empty: "Chưa có provider đọc nào." },
  { id: "image", label: "Tạo ảnh", add: "Thêm provider ảnh", empty: "Chưa có provider tạo ảnh nào." },
  { id: "text", label: "Văn bản", add: "Thêm provider văn bản", empty: "Chưa có provider văn bản nào." },
];

/** One section. Left out by the choice on the left it is hidden, not removed: what is typed in it stays. */
function Card({ id, chosen, title, head, children }: { id: string; chosen: string; title: string; head?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} hidden={chosen !== ALL && chosen !== id} className="surface settings-section">
      <div className="section-head">
        <h2>{title}</h2>
        {head}
      </div>
      {children}
    </section>
  );
}

/** One setting: its name and explanation on the left, the control on the right. */
function Row({ name, note, children, source }: { name: ReactNode; note?: ReactNode; children?: ReactNode; source?: string }) {
  return (
    <div className="set-row" data-source={source}>
      <div className="set-name">
        {name}
        {note && <small>{note}</small>}
      </div>
      {children && <div className="set-control">{children}</div>}
    </div>
  );
}

/** The stories a change of speed touches, each with its chapters as ranges. Focusable, so the keyboard can scroll it. */
function AffectedStories({ stories }: { stories: { slug: string; name: string; positions: number[] }[] }) {
  return (
    <ul className="pick-list affected" tabIndex={0} aria-label="Truyện bị ảnh hưởng">
      {stories.map((s) => (
        <li key={s.slug}>
          <span className="pick-name">{s.name}</span>
          <span className="muted">{vn(s.positions.length)} chương</span>
          <small className="muted">Chương {chapterRuns(s.positions)}</small>
        </li>
      ))}
    </ul>
  );
}

const LIMIT_BOXES: { field: LimitField; label: string }[] = [
  { field: "perSecond", label: "lượt/giây" },
  { field: "perMinute", label: "lượt/phút" },
  { field: "perHour", label: "lượt/giờ" },
];
type Drafts = Record<LimitField, string>;
const draftsOf = (v: SourceLimitView): Drafts => ({
  perSecond: v.limit.perSecond === null ? "" : String(v.limit.perSecond),
  perMinute: v.limit.perMinute === null ? "" : String(v.limit.perMinute),
  perHour: v.limit.perHour === null ? "" : String(v.limit.perHour),
});

/**
 * The limit of one source per IP (three boxes, empty = no limit) and the suggestion of its last block. A reload (any
 * app event) refreshes only the boxes the user has not typed in since the last save.
 */
function SourceLimitRow({ view, focus }: { view: SourceLimitView; focus: boolean }) {
  const { notify } = useUi();
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(view));
  const [typed, setTyped] = useState<Set<LimitField>>(new Set());
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const key = JSON.stringify(view.limit);
  useEffect(() => {
    const saved = draftsOf(view);
    setDrafts((d) => ({ ...saved, ...Object.fromEntries([...typed].map((f) => [f, d[f]])) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!focus) return;
    first.current?.scrollIntoView({ block: "center" });
    first.current?.focus();
  }, [focus]);
  const parsed = LIMIT_BOXES.map((b) => ({ ...b, r: limitInput(b.field, drafts[b.field]) }));
  const bad = parsed.some((p) => typed.has(p.field) && "error" in p.r);
  const run = (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    fn()
      .then(() => (setTyped(new Set()), notify(done)))
      .catch((e) => notify(errorText(e), "error"))
      .finally(() => setBusy(false));
  };
  const save = () => {
    const patch: Partial<Record<LimitField, number | null>> = {};
    for (const p of parsed) if (typed.has(p.field) && "value" in p.r) patch[p.field] = p.r.value;
    run(() => api.setSourceLimit(view.source, patch), `Đã lưu giới hạn của ${view.name}.`);
  };
  const b = view.block;
  const sug = b?.suggestion ?? null;
  return (
    <div className="source-limit" data-source-limit={view.source}>
      <div className="limit-boxes">
        {parsed.map((p, i) => (
          <label key={p.field} className="limit-box">
            <input
              ref={i === 0 ? first : undefined}
              className="set-number"
              aria-label={`${view.name} ${p.label}`}
              aria-invalid={typed.has(p.field) && "error" in p.r ? true : undefined}
              placeholder="Không giới hạn"
              inputMode="numeric"
              value={drafts[p.field]}
              disabled={busy}
              onChange={(e) => {
                const v = e.target.value;
                setDrafts((d) => ({ ...d, [p.field]: v }));
                setTyped((t) => new Set(t).add(p.field));
              }}
            />
            <span className="muted">{p.label}</span>
            {typed.has(p.field) && "error" in p.r && <small className="error-text" role="alert">{p.r.error}</small>}
          </label>
        ))}
        <button className="primary sm" disabled={busy || bad || typed.size === 0} onClick={save}>Lưu</button>
        <button className="sm" disabled={busy || view.isDefault} onClick={() => run(() => api.resetSourceLimit(view.source), `Đã đưa ${view.name} về giới hạn mặc định.`)}><RotateCcw size={13} />Về mặc định</button>
      </div>
      {b && sug && (
        <div className="callout limit-suggestion">
          <p className="source-line">{suggestionText(b, view.limit, view.ipCount, fmtClock)}</p>
          <div className="notice-actions">
            {sug.kind === "set" && (
              <>
                <button className="sm" disabled={busy} onClick={() => run(() => api.applySuggestion(view.source, { field: sug.field, value: sug.value }, false), `Đã đặt ${limitText(sug.field, sug.value)} cho ${view.name}.`)}><Check size={13} />Áp dụng</button>
                {view.stopped && (
                  <button className="sm primary" disabled={busy} onClick={() => run(() => api.applySuggestion(view.source, { field: sug.field, value: sug.value }, true), `Đã đặt ${limitText(sug.field, sug.value)} cho ${view.name}, tải tiếp.`)}><Check size={13} />Áp dụng và tiếp tục</button>
                )}
              </>
            )}
            <button className="sm" disabled={busy} onClick={() => run(() => api.dismissSuggestion(view.source), "Đã bỏ qua đề xuất.")}><X size={13} />Bỏ qua</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function SettingsScreen({ state, onLibraryChange, section, source }: { state: AppState; onLibraryChange: () => void; section?: string; source?: string }) {
  const { notify, confirm } = useUi();
  const update = useUpdate();
  const { data: d, reload } = useLive(() => api.settings(), []);
  const { data: general, reload: reloadGeneral } = useLive(() => api.generalSettings(), [], { queue: false });
  const { data: providers, reload: reloadProviders } = useLive(() => api.providers(), []);
  const { data: sources, reload: reloadSources } = useLive(() => api.discoverSources(), []);
  const { data: perSource } = useLive(() => api.storiesBySource(), []);
  // Limits per source; config.json that cannot be read shows its error here and nothing else breaks.
  // A proxy check sends one event per line: reload at most twice a second.
  const { data: ttsLimits } = useLive(() => api.ttsLimits(), [], { every: 500 });
  const { data: limits, error: limitsError } = useLive(() => api.sourceLimits(), [], { every: 500 });
  // The source whose boxes get the focus: opened from a notice's "Tự chỉnh…" on another screen.
  const [focusSource] = useState(source ?? null);
  const { data: cache, reload: reloadCache } = useLive(() => api.cacheInfo(), [], { queue: false });
  // Both number boxes stay disabled until `d` is here: the effects below would overwrite what was typed earlier.
  const [rate, setRate] = useState("");
  const [keepHours, setKeepHours] = useState("");
  // The latest connection test of each provider in this session: shown on its row, never saved.
  const [tests, setTests] = useState<Record<string, "ok" | "fail">>({});
  // The open provider box: `id` null = adding a new one of that kind.
  const [editing, setEditing] = useState<{ kind: Kind; id: string | null } | null>(null);
  const [kind, setKind] = useState<Kind>("tts");
  // The section shown; opened from elsewhere, it is the one asked for.
  const [chosen, setChosen] = useState(section ?? ALL);
  const layout = useRef<HTMLDivElement>(null);
  const choose = (id: string) => {
    setChosen(id);
    layout.current?.closest(".content")?.scrollTo(0, 0);
  };
  const [pausing, setPausing] = useState<{ id: string; label: string; builtin: boolean } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [importing, setImporting] = useState<Awaited<ReturnType<typeof api.previewImportSettings>>>(null);
  useEffect(() => {
    if (d) setRate(String(d.rate));
  }, [d?.rate]);
  useEffect(() => {
    if (d) setKeepHours(String(d.workKeepHours));
  }, [d?.workKeepHours]);
  const guard = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));

  // The voice is changed from a provider (below); here only the speed, which is the same for every voice.
  const save = () =>
    guard(async () => {
      const r = Number(rate);
      if (!Number.isFinite(r)) throw new Error("Tốc độ phải là số.");
      const p = { rate: r };
      const pre = await api.previewDefaults(p);
      if (pre.affectedChapters > 0) {
        const text = `Đổi tốc độ mặc định${d ? ` từ ${d.rate}` : ""} thành ${pre.rate}: ${vn(pre.affectedChapters)} chương ở ${vn(pre.affectedStories)} truyện sẽ bị đánh dấu cũ (lệch). Tiếp tục?`;
        if (!(await confirm(text, "Lưu", <AffectedStories stories={pre.stories} />))) return;
      }
      const res = await api.setDefaults(p);
      res.warnings.forEach((w) => notify(w, "warn"));
      notify("Đã lưu thiết lập mặc định.");
      reload();
    });
  const change = () =>
    guard(async () => {
      const path = await api.pickLibraryFolder();
      if (!path) return;
      await api.chooseLibrary(path);
      notify("Đã đổi thư viện.");
      onLibraryChange();
    });
  const saveKeepHours = () =>
    guard(async () => {
      const h = Number(keepHours);
      if (keepHours.trim() === "" || !Number.isFinite(h)) throw new Error("Số giờ giữ file tạm phải là số.");
      await api.setWorkKeepHours(h);
      notify("Đã lưu thời gian giữ file tạm.");
      reload();
    });
  const clean = () =>
    guard(async () => {
      if (!cache) return;
      const kept = cache.active > 0 ? ` Giữ lại ${cache.active} chương đang xử lý.` : "";
      if (!(await confirm(`Dọn cache sẽ giải phóng ${fmtBytes(cache.freedBytes)} (${cache.removable} chương). Các chương sẽ phải tạo lại giọng khi render.${kept} Tiếp tục?`, "Dọn cache"))) return;
      const r = await api.cleanCache();
      notify(`Đã dọn ${r.removed} chương, giải phóng ${fmtBytes(r.freedBytes)}.${r.active > 0 ? ` Giữ lại ${r.active} chương đang xử lý.` : ""}${r.skipped > 0 ? ` Bỏ qua ${r.skipped} chương không xoá được.` : ""}`);
      reloadCache();
    });

  // One native file dialog at a time: a double click must not queue a second one behind the first.
  const [fileBusy, setFileBusy] = useState(false);
  const fileBusyRef = useRef(false);
  const withFile = async (fn: () => Promise<unknown>) => {
    if (fileBusyRef.current) return;
    fileBusyRef.current = true;
    setFileBusy(true);
    try {
      await fn();
    } finally {
      fileBusyRef.current = false;
      setFileBusy(false);
    }
  };
  const exportFile = () =>
    withFile(() => guard(async () => {
      const r = await api.exportSettings();
      if (!r) return;
      notify(`Đã xuất ${r.providers} provider ra ${r.file} (không kèm key).`);
      if (r.redacted.length > 0) notify(`Đã che thông tin nhạy cảm trong file xuất: ${r.redacted.join("; ")}`, "warn");
    }));
  const importFile = () =>
    withFile(() => guard(async () => {
      const p = await api.previewImportSettings();
      if (p) setImporting(p);
    }));

  const editingProvider = editing?.id ? (providers?.find((p) => p.id === editing.id) ?? null) : null;
  const removingProvider = providers?.find((p) => p.id === removing);
  const labels = Object.fromEntries((providers ?? []).map((p) => [p.id, p.label]));
  const tested = (id: string, result: "ok" | "fail") => setTests((t) => ({ ...t, [id]: result }));
  // An image or text provider is used by no story: a plain confirmation is enough (it says when a feature uses it).
  const removeAi = (p: ProviderInfo) =>
    guard(async () => {
      const what = p.kind === "image" ? "provider tạo ảnh" : "provider văn bản";
      const using = p.usedFor === "coverImage" ? " Provider này đang dùng để tạo ảnh bìa." : p.usedFor === "summaryText" ? " Provider này đang dùng để tóm tắt truyện và đề xuất quy tắc." : "";
      if (!(await confirm(`Xóa ${what} ${p.label}?${using} Key đã lưu sẽ bị xóa khỏi máy này.`, "Xóa"))) return;
      await api.removeProvider(p.id);
      setTests(({ [p.id]: _gone, ...rest }) => rest);
      notify(`Đã xóa ${p.label}.`);
    });
  // The star of an image/text group: the provider the feature uses now, or a button to choose one.
  const chooseAi = (slot: "coverImage" | "summaryText", p: ProviderInfo) =>
    guard(async () => {
      await api.setAiChoice(slot, p.id);
      reloadProviders();
    });
  const rows = providers
    ?.filter((p) => p.kind === kind)
    .map((p) => {
      const use = aiUse(kind);
      const badge = providerStatus(p, tests[p.id]);
      const tl = kind === "tts" ? ttsLimits?.find((l) => l.provider === p.id) : undefined;
      return (
        <Fragment key={p.id}>
        <li className="provider-row" data-provider={p.id}>
          <span className="provider-name">
            {p.label}
            {p.builtin && <span className="muted"> (miễn phí)</span>}
          </span>
          <StatusDot tone={badge.tone === "err" ? "err" : "ok"}>{badge.text}</StatusDot>
          {use ? (
            p.usedFor === use.slot ? (
              <span className="ai-use"><Star size={14} className="star" />{use.label}</span>
            ) : (
              <button className="sm" onClick={() => chooseAi(use.slot, p)}>{use.label}</button>
            )
          ) : (
            d?.provider === p.id && <span className="ai-use"><Star size={14} className="star" />Giọng mặc định</span>
          )}
          <span className="provider-actions">
            {kind === "tts" && (
              <button className="sm" onClick={() => setPausing({ id: p.id, label: p.label, builtin: p.builtin })}>Khoảng nghỉ</button>
            )}
            <button className="sm" onClick={() => setEditing({ kind, id: p.id })}>{p.builtin ? "Giọng" : "Sửa"}</button>
            {!p.builtin && (
              <button className="sm danger" onClick={() => (kind === "tts" ? setRemoving(p.id) : removeAi(p))}>
                <Trash2 size={14} />Xóa
              </button>
            )}
          </span>
        </li>
        {tl && <li className="provider-limit"><TtsLimitRow view={tl} name={p.label} /></li>}
        </Fragment>
      );
    });
  const current = KINDS.find((k) => k.id === kind)!;
  const note = kind === "tts" ? null : aiGroupNote(providers ?? [], kind);
  const path = state.kind === "ready" ? state.path : "";

  return (
    <main>
      <PageHead title="Cài đặt" sub={path && `Thư viện: ${path}`} />
      <div className="settings-layout" ref={layout}>
        <nav className="settings-toc" aria-label="Mục cài đặt">
          {[{ id: ALL, label: "Tất cả cài đặt" }, ...SECTIONS].map((s) => (
            <button key={s.id} aria-current={s.id === chosen || undefined} onClick={() => choose(s.id)}>{s.label}</button>
          ))}
        </nav>
        <div className="settings-cards">
          <Card id="set-general" chosen={chosen} title="Cài đặt chung">
            <Row
              name="Khởi động n2a khi mở máy"
              note={general?.openAtLogin === null ? "Chỉ dùng được trên bản n2a đóng gói cho Windows." : "n2a tự chạy ở khay hệ thống, không mở cửa sổ."}
            >
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label="Khởi động n2a khi mở máy"
                checked={general?.openAtLogin ?? false}
                disabled={!general || general.openAtLogin === null}
                onChange={(e) => guard(async () => (await api.setOpenAtLogin(e.target.checked), reloadGeneral()))}
              />
            </Row>
            <Row name="Thu nhỏ xuống khay khi đóng cửa sổ" note="n2a vẫn chạy và xử lý tiếp hàng chờ. Nếu tắt, đóng cửa sổ sẽ thoát n2a.">
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label="Thu nhỏ xuống khay khi đóng cửa sổ"
                checked={general?.closeToTray ?? true}
                disabled={!general}
                onChange={(e) => guard(async () => (await api.setCloseToTray(e.target.checked), reloadGeneral()))}
              />
            </Row>
          </Card>
          <Card id="set-read" chosen={chosen} title="Đọc mặc định">
            <Row name="Giọng" note={d ? voiceLabel(d.provider, d.voice, labels) : "…"}>
              <button className="sm" disabled={!d} onClick={() => d && (setKind("tts"), setEditing({ kind: "tts", id: d.provider }))}>Đổi giọng…</button>
            </Row>
            <Row name="Tốc độ" note="Đổi tốc độ làm audio đã có bị đánh dấu cũ (lệch).">
              <input className="set-number" aria-label="Tốc độ" value={rate} disabled={!d} onChange={(e) => setRate(e.target.value)} inputMode="decimal" />
              <button className="primary sm" disabled={!d} onClick={save}>Lưu</button>
            </Row>
            <Row name="Tự tạo job cho chương mới">
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label="Tự tạo job cho chương mới"
                checked={d?.autoJob ?? true}
                onChange={(e) => guard(async () => (await api.setAutoJob(e.target.checked), reload()))}
              />
            </Row>
          </Card>
          <Card
            id="set-providers"
            chosen={chosen}
            title="Provider"
            head={
              <button className="sm" aria-label={current.add} onClick={() => setEditing({ kind, id: null })}>
                <Plus size={15} />Thêm
              </button>
            }
          >
            <FilterTabs value={kind} onChange={setKind} options={KINDS.map((k) => ({ id: k.id, label: k.label, count: providers?.filter((p) => p.kind === k.id).length }))} />
            {kind === "tts" && <p className="muted">Tăng "đoạn cùng lúc" để đọc nhanh hơn, nhưng dễ bị dịch vụ chặn hơn. Ba ô còn lại dùng để hãm lại.</p>}
            {rows && rows.length > 0 ? <ul className="provider-list">{rows}</ul> : providers && <p className="muted">{current.empty}</p>}
            {note && <p className="warn-text">{note}</p>}
          </Card>
          <Card id="set-sources" chosen={chosen} title="Nguồn truyện">
            <p className="muted">Các nguồn trong tab Discover. Tắt một nguồn thì không tìm, không đề xuất và không tải chương từ nguồn đó nữa.</p>
            <p className="muted">Giới hạn tải cho mỗi IP: để trống là không giới hạn. Mặc định 5 lượt/giây.</p>
            <SourceBlockedNotice inSettings onEdit={(_id, to) => to && choose(to)} />
            {limitsError && <p className="error">{limitsError}</p>}
            {sources?.map((s) => {
              const view = limits?.find((l) => l.source === s.id);
              return (
                <div key={s.id} className="source-settings">
                  <Row source={s.id} name={s.name} note={perSource && `${vn(perSource[s.id] ?? 0)} truyện trong thư viện`}>
                    <input
                      type="checkbox"
                      role="switch"
                      className="switch"
                      aria-label={s.name}
                      checked={s.enabled}
                      onChange={(e) => guard(async () => (await api.setSourceEnabled(s.id, e.target.checked), reloadSources()))}
                    />
                  </Row>
                  {view && (
                    <label className="check source-proxy">
                      <input
                        type="checkbox"
                        role="switch"
                        className="switch"
                        aria-label={`${s.name} dùng proxy`}
                        checked={view.proxy}
                        onChange={(e) => guard(() => api.setSourceProxy(s.id, e.target.checked))}
                      />
                      <span>Dùng proxy</span>
                      <small className="muted">{sourceProxyText(view.proxy, view.proxyUse)}</small>
                    </label>
                  )}
                  {view && <SourceLimitRow view={view} focus={focusSource === s.id} />}
                </div>
              );
            })}
          </Card>
          <Card id="set-proxy" chosen={chosen} title="Proxy">
            <p className="muted">Chỉ nguồn bật Dùng proxy (ở mục Nguồn truyện) mới đi qua danh sách này, và chỉ với những việc bật dưới đây. Mặc định mọi nguồn đều tắt.</p>
            <ProxySettings sources={sources ?? []} limits={limits} />
          </Card>
          <Card id="set-text" chosen={chosen} title="Chuẩn hoá văn bản">
            <TextRulesSettings />
          </Card>
          <Card id="set-library" chosen={chosen} title="Thư viện & bộ nhớ">
            <Row name="Thư mục thư viện" note={path}>
              <button className="sm" aria-label="Đổi thư viện" onClick={change}><FolderOpen size={15} />Đổi…</button>
            </Row>
            <Row name="Giữ file tạm (giờ)" note="Giọng đã đọc được giữ lại sau khi render để render lại không phải đọc lại. Tính từ lần cuối chương được dùng đến; 0 là không giữ.">
              <input className="set-number" aria-label="Giữ file tạm (giờ)" value={keepHours} disabled={!d} onChange={(e) => setKeepHours(e.target.value)} inputMode="numeric" />
              <button className="primary sm" disabled={!d} onClick={saveKeepHours}>Lưu</button>
            </Row>
            <Row
              name="Cache giọng đọc"
              note={cache ? `${fmtBytes(cache.freedBytes)} · ${vn(cache.removable)} chương${cache.active > 0 ? ` · ${cache.active} chương đang xử lý được giữ lại` : ""}` : "…"}
            >
              <button className="sm" onClick={clean} disabled={!cache || cache.removable === 0}>
                <Trash2 size={15} />
                {cache && cache.removable > 0 ? `Dọn ${fmtBytes(cache.freedBytes)}` : "Dọn cache"}
              </button>
            </Row>
          </Card>
          <Card id="set-backup" chosen={chosen} title="Sao lưu và chuyển máy">
            <Row
              name="Xuất / nhập cài đặt"
              note="Provider, lựa chọn AI và giọng mặc định trong một file, nhập lại ở máy khác. File không chứa key API: phải nhập lại key ở máy nhận. Kiểm tra cả phần tham số thêm của provider nếu bạn có dán token vào đó."
            >
              <button className="sm" disabled={fileBusy} onClick={exportFile}><Download size={15} />Xuất cài đặt...</button>
              <button className="sm" disabled={fileBusy} onClick={importFile}><Upload size={15} />Nhập cài đặt...</button>
            </Row>
          </Card>
          <Card id="set-support" chosen={chosen} title="Hỗ trợ">
            {update && (
              <Row name={`Phiên bản ${update.current}`} note={updateNote(update)}>
                <button
                  className="sm"
                  disabled={["unsupported", "checking", "downloading", "ready", "installing"].includes(update.state.kind)}
                  onClick={() => guard(() => api.checkUpdate())}
                >
                  <RefreshCw size={15} />Kiểm tra cập nhật
                </button>
              </Row>
            )}
            <Row name="Log vận hành" note="Ghi lại hoạt động và lỗi của app, chỉ lưu trên máy này. Khi báo lỗi, bạn có thể gửi kèm file n2a.log. Log không chứa key API hay nội dung truyện, nhưng có thể có tên truyện và đường dẫn thư mục.">
              <button className="sm" onClick={() => guard(() => api.openLogFolder())}><FolderOpen size={15} />Mở thư mục log</button>
            </Row>
          </Card>
        </div>
      </div>
      {pausing && <PauseDialog key={pausing.id} {...pausing} onClose={() => setPausing(null)} />}
      {importing && (
        <ImportSettingsDialog
          preview={importing}
          onClose={(applied) => {
            setImporting(null);
            if (applied) {
              reload();
              reloadProviders();
            }
          }}
        />
      )}
      {editing?.kind === "tts" && (editing.id === null || editingProvider) && (
        <ProviderDialog key={editing.id ?? "new"} provider={editingProvider} onTested={tested} onClose={() => setEditing(null)} />
      )}
      {(editing?.kind === "image" || editing?.kind === "text") && (editing.id === null || editingProvider) && (
        <ImageProviderDialog key={`${editing.kind}-${editing.id ?? "new"}`} kind={editing.kind} provider={editingProvider} onTested={tested} onClose={() => setEditing(null)} />
      )}
      {removingProvider && (
        <RemoveProviderDialog
          key={removingProvider.id}
          provider={{ id: removingProvider.id, label: removingProvider.label }}
          onClose={(removed) => {
            setRemoving(null);
            if (removed) setTests(({ [removingProvider.id]: _gone, ...rest }) => rest);
          }}
        />
      )}
    </main>
  );
}
