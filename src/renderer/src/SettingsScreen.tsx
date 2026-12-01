import { FolderOpen, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api, errorText, useLive } from "./api";
import { ProviderDialog } from "./ProviderDialog";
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
  const [editing, setEditing] = useState<string | null>(null);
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

  const editingProvider = providers?.find((p) => p.name === editing);
  const removingProvider = providers?.find((p) => p.name === removing);

  return (
    <main>
      <div className="page-head"><h1>Cài đặt</h1></div>
      <section className="surface settings-section">
        <h2>Giọng mặc định</h2>
        <p>{d ? voiceLabel(d.provider, d.voice) : "…"}</p>
        <p className="muted">Để đổi giọng, mở một provider ở mục dưới, chọn giọng rồi bấm “Đặt giọng đã chọn làm mặc định”.</p>
        <label className="field"><span>Tốc độ</span><input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></label>
        <div className="actions"><button className="primary" onClick={save}>Lưu</button></div>
        <label className="check">
          <input type="checkbox" checked={d?.autoJob ?? true} onChange={(e) => guard(async () => (await api.setAutoJob(e.target.checked), reload()))} /> Tự tạo job cho chương mới
        </label>
      </section>
      <section className="surface settings-section">
        <h2>Provider</h2>
        <ul className="provider-list">
          {providers?.map((p) => (
            <li key={p.name} className="provider-row" data-provider={p.name}>
              <span className="provider-name">
                {p.label}
                {p.free && <span className="muted"> (miễn phí)</span>}
              </span>
              <Pill badge={providerStatus(p, tests[p.name])} />
              <span className="provider-actions">
                <button onClick={() => setEditing(p.name)}>{p.fields.length === 0 ? "Giọng" : p.configured ? "Sửa" : "Cấu hình"}</button>
                {p.removable && p.configured && (
                  <button className="danger" onClick={() => setRemoving(p.name)}><Trash2 size={14} />Xóa</button>
                )}
              </span>
            </li>
          ))}
        </ul>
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
      {editingProvider && (
        <ProviderDialog
          key={editingProvider.name}
          provider={editingProvider}
          onTested={(name, result) => setTests((t) => ({ ...t, [name]: result }))}
          onClose={() => setEditing(null)}
        />
      )}
      {removingProvider && (
        <RemoveProviderDialog
          key={removingProvider.name}
          provider={removingProvider}
          onClose={(removed) => {
            setRemoving(null);
            if (removed) setTests(({ [removingProvider.name]: _gone, ...rest }) => rest);
          }}
        />
      )}
    </main>
  );
}
