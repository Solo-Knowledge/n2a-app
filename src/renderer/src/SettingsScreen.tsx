import { Download, FolderOpen, Plus, Star, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api, errorText, useLive } from "./api";
import { ImageProviderDialog } from "./ImageProviderDialog";
import { ImportSettingsDialog } from "./ImportSettingsDialog";
import { ProviderDialog, type ProviderInfo } from "./ProviderDialog";
import { RemoveProviderDialog } from "./RemoveProviderDialog";
import { fmtBytes, Pill, useUi } from "./ui";
import { aiGroupNote, aiUse, providerStatus, voiceLabel } from "./view";

export function SettingsScreen({ state, onLibraryChange }: { state: AppState; onLibraryChange: () => void }) {
  const { notify, confirm } = useUi();
  const { data: d, reload } = useLive(() => api.settings(), []);
  const { data: providers, reload: reloadProviders } = useLive(() => api.providers(), []);
  const { data: sources, reload: reloadSources } = useLive(() => api.discoverSources(), []);
  const { data: cache, reload: reloadCache } = useLive(() => api.cacheInfo(), [], { queue: false });
  const [rate, setRate] = useState("");
  const [keepHours, setKeepHours] = useState("");
  // The latest connection test of each provider in this session: shown on its row, never saved.
  const [tests, setTests] = useState<Record<string, "ok" | "fail">>({});
  // The open provider box: `id` null = adding a new one of that kind.
  const [editing, setEditing] = useState<{ kind: "tts" | "image" | "text"; id: string | null } | null>(null);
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
      if (pre.affectedChapters > 0 && !(await confirm(`${pre.affectedChapters} chương ở ${pre.affectedStories} truyện sẽ bị đánh dấu cũ (lệch). Tiếp tục?`, "Lưu"))) return;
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
      const using = p.usedFor === "coverImage" ? " Provider này đang dùng để tạo ảnh bìa." : p.usedFor === "summaryText" ? " Provider này đang dùng để tóm tắt truyện." : "";
      if (!(await confirm(`Xóa ${what} ${p.label}?${using} Key đã lưu sẽ bị xóa khỏi máy này.`, "Xóa"))) return;
      await api.removeProvider(p.id);
      setTests(({ [p.id]: _gone, ...rest }) => rest);
      notify(`Đã xóa ${p.label}.`);
    });
  // The star of an image/text group: the provider the feature uses now, or a button to choose one.
  const choose = (slot: "coverImage" | "summaryText", p: ProviderInfo) =>
    guard(async () => {
      await api.setAiChoice(slot, p.id);
      reloadProviders();
    });
  const rows = (kind: "tts" | "image" | "text") =>
    providers
      ?.filter((p) => p.kind === kind)
      .map((p) => {
        const use = aiUse(kind);
        return (
        <li key={p.id} className={use ? "provider-row ai" : "provider-row"} data-provider={p.id}>
          <span className="provider-name">
            {p.label}
            {p.builtin && <span className="muted"> (miễn phí)</span>}
          </span>
          <Pill badge={providerStatus(p, tests[p.id])} />
          {use &&
            (p.usedFor === use.slot ? (
              <span className="ai-use"><Star size={14} className="star" />{use.label}</span>
            ) : (
              <button className="sm" onClick={() => choose(use.slot, p)}>{use.label}</button>
            ))}
          <span className="provider-actions">
            <button onClick={() => setEditing({ kind, id: p.id })}>{p.builtin ? "Giọng" : "Sửa"}</button>
            {!p.builtin && (
              <button className="danger" onClick={() => (kind === "tts" ? setRemoving(p.id) : removeAi(p))}>
                <Trash2 size={14} />Xóa
              </button>
            )}
          </span>
        </li>
        );
      });
  const images = rows("image");
  const texts = rows("text");
  const note = (kind: "image" | "text") => {
    const n = aiGroupNote(providers ?? [], kind);
    return n && <p className="warn-text">{n}</p>;
  };

  return (
    <main>
      <div className="screen-head"><h1>Cài đặt</h1></div>
      <section className="surface settings-section">
        <h2>Giọng mặc định</h2>
        <p>{d ? voiceLabel(d.provider, d.voice, labels) : "…"}</p>
        <p className="muted">Để đổi giọng, mở một provider ở mục dưới, chọn giọng rồi bấm “Đặt giọng đã chọn làm mặc định”.</p>
        <label className="field"><span>Tốc độ</span><input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></label>
        <div className="actions"><button className="primary" onClick={save}>Lưu</button></div>
        <label className="check">
          <input type="checkbox" checked={d?.autoJob ?? true} onChange={(e) => guard(async () => (await api.setAutoJob(e.target.checked), reload()))} /> Tự tạo job cho chương mới
        </label>
      </section>
      <section className="surface settings-section">
        <div className="section-head">
          <h2>Provider đọc (TTS)</h2>
          <button onClick={() => setEditing({ kind: "tts", id: null })}><Plus size={15} />Thêm provider TTS</button>
        </div>
        <ul className="provider-list">{rows("tts")}</ul>
      </section>
      <section className="surface settings-section">
        <div className="section-head">
          <h2>Provider tạo ảnh</h2>
          <button onClick={() => setEditing({ kind: "image", id: null })}><Plus size={15} />Thêm provider ảnh</button>
        </div>
        {images && images.length > 0 ? <ul className="provider-list">{images}</ul> : <p className="muted">Chưa có provider tạo ảnh nào.</p>}
        {note("image")}
      </section>
      <section className="surface settings-section">
        <div className="section-head">
          <h2>Provider văn bản (tóm tắt)</h2>
          <button onClick={() => setEditing({ kind: "text", id: null })}><Plus size={15} />Thêm provider văn bản</button>
        </div>
        {texts && texts.length > 0 ? <ul className="provider-list">{texts}</ul> : <p className="muted">Chưa có provider văn bản nào.</p>}
        {note("text")}
      </section>
      <section className="surface settings-section">
        <h2>Nguồn truyện</h2>
        <p className="muted">Các nguồn trong tab Discover. Tắt một nguồn thì không tìm, không đề xuất và không tải chương từ nguồn đó nữa.</p>
        {sources?.map((s) => (
          <label key={s.id} className="check" data-source={s.id}>
            <input type="checkbox" checked={s.enabled} onChange={(e) => guard(async () => (await api.setSourceEnabled(s.id, e.target.checked), reloadSources()))} /> {s.name}
          </label>
        ))}
      </section>
      <section className="surface settings-section">
        <h2>Thư viện</h2>
        <p>{state.kind === "ready" ? state.path : ""}</p>
        <button onClick={change}><FolderOpen size={15} />Đổi thư viện</button>
      </section>
      <section className="surface settings-section">
        <h2>Cache</h2>
        <p className="muted">Giọng đã đọc được giữ lại sau khi render để render lại không phải đọc lại. Tính từ lần cuối chương được dùng đến; 0 là không giữ.</p>
        <label className="field"><span>Giữ file tạm (giờ)</span><input value={keepHours} onChange={(e) => setKeepHours(e.target.value)} inputMode="numeric" /></label>
        <div className="actions"><button className="primary" onClick={saveKeepHours}>Lưu</button></div>
        <p>{cache ? `Dọn được ${fmtBytes(cache.freedBytes)}${cache.active > 0 ? `, ${cache.active} chương đang xử lý được giữ lại` : ""}.` : "…"}</p>
        <button onClick={clean} disabled={!cache || cache.removable === 0}><Trash2 size={15} />Dọn cache</button>
      </section>
      <section className="surface settings-section">
        <h2>Sao lưu và chuyển máy</h2>
        <p>Xuất provider, lựa chọn AI và giọng mặc định ra một file, nhập lại ở máy khác.</p>
        <p className="muted">File này không chứa key API. Bạn sẽ phải nhập lại key ở máy nhận. Kiểm tra cả phần tham số thêm của provider nếu bạn có dán token vào đó.</p>
        <div className="actions start">
          <button disabled={fileBusy} onClick={exportFile}><Download size={15} />Xuất cài đặt...</button>
          <button disabled={fileBusy} onClick={importFile}><Upload size={15} />Nhập cài đặt...</button>
        </div>
      </section>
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
