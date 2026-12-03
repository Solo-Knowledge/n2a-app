import { FolderOpen, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api, errorText, useLive } from "./api";
import { ImageProviderDialog } from "./ImageProviderDialog";
import { ProviderDialog, type ProviderInfo } from "./ProviderDialog";
import { RemoveProviderDialog } from "./RemoveProviderDialog";
import { fmtBytes, Pill, useUi } from "./ui";
import { providerStatus, voiceLabel } from "./view";

export function SettingsScreen({ state, onLibraryChange }: { state: AppState; onLibraryChange: () => void }) {
  const { notify, confirm } = useUi();
  const { data: d, reload } = useLive(() => api.settings(), []);
  const { data: providers } = useLive(() => api.providers(), []);
  const { data: cache, reload: reloadCache } = useLive(() => api.cacheInfo(), []);
  const [rate, setRate] = useState("");
  // The latest connection test of each provider in this session: shown on its row, never saved.
  const [tests, setTests] = useState<Record<string, "ok" | "fail">>({});
  // The open provider box: `id` null = adding a new one of that kind.
  const [editing, setEditing] = useState<{ kind: "tts" | "image"; id: string | null } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  useEffect(() => {
    if (d) setRate(String(d.rate));
  }, [d?.rate]);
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
  const clean = () =>
    guard(async () => {
      if (!cache || !(await confirm(`Dọn cache sẽ giải phóng ${fmtBytes(cache.freedBytes)} (${cache.removable} mục). Tiếp tục?`, "Dọn cache"))) return;
      const r = await api.cleanCache();
      notify(`Đã dọn ${r.removed} mục, giải phóng ${fmtBytes(r.freedBytes)}.`);
      reloadCache();
    });

  const editingProvider = editing?.id ? (providers?.find((p) => p.id === editing.id) ?? null) : null;
  const removingProvider = providers?.find((p) => p.id === removing);
  const labels = Object.fromEntries((providers ?? []).map((p) => [p.id, p.label]));
  const tested = (id: string, result: "ok" | "fail") => setTests((t) => ({ ...t, [id]: result }));
  // An image provider is used by nothing yet: a plain confirmation is enough.
  const removeImage = (p: ProviderInfo) =>
    guard(async () => {
      if (!(await confirm(`Xóa provider tạo ảnh ${p.label}? Key đã lưu sẽ bị xóa khỏi máy này.`, "Xóa"))) return;
      await api.removeProvider(p.id);
      setTests(({ [p.id]: _gone, ...rest }) => rest);
      notify(`Đã xóa ${p.label}.`);
    });
  const rows = (kind: "tts" | "image") =>
    providers
      ?.filter((p) => p.kind === kind)
      .map((p) => (
        <li key={p.id} className="provider-row" data-provider={p.id}>
          <span className="provider-name">
            {p.label}
            {p.builtin && <span className="muted"> (miễn phí)</span>}
          </span>
          <Pill badge={providerStatus(p, tests[p.id])} />
          <span className="provider-actions">
            <button onClick={() => setEditing({ kind, id: p.id })}>{p.builtin ? "Giọng" : "Sửa"}</button>
            {!p.builtin && (
              <button className="danger" onClick={() => (kind === "image" ? removeImage(p) : setRemoving(p.id))}>
                <Trash2 size={14} />Xóa
              </button>
            )}
          </span>
        </li>
      ));
  const images = rows("image");

  return (
    <main>
      <div className="page-head"><h1>Cài đặt</h1></div>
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
      </section>
      <section className="surface settings-section">
        <h2>Thư viện</h2>
        <p>{state.kind === "ready" ? state.path : ""}</p>
        <button onClick={change}><FolderOpen size={15} />Đổi thư viện</button>
      </section>
      <section className="surface settings-section">
        <h2>Cache</h2>
        <p>{cache ? `Dọn được ${fmtBytes(cache.freedBytes)}.` : "…"}</p>
        <button onClick={clean} disabled={!cache || cache.removable === 0}><Trash2 size={15} />Dọn cache</button>
      </section>
      {editing?.kind === "tts" && (editing.id === null || editingProvider) && (
        <ProviderDialog key={editing.id ?? "new"} provider={editingProvider} onTested={tested} onClose={() => setEditing(null)} />
      )}
      {editing?.kind === "image" && (editing.id === null || editingProvider) && (
        <ImageProviderDialog key={editing.id ?? "new"} provider={editingProvider} onTested={tested} onClose={() => setEditing(null)} />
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
