import { FolderOpen, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { AppState } from "../../shared/ipc";
import { api, errorText, useLive } from "./api";
import { fmtBytes, useUi } from "./ui";

export function SettingsScreen({ state, onLibraryChange }: { state: AppState; onLibraryChange: () => void }) {
  const { notify, confirm } = useUi();
  const { data: d, reload } = useLive(() => api.settings(), []);
  const { data: cache, reload: reloadCache } = useLive(() => api.cacheInfo(), []);
  const [voice, setVoice] = useState("");
  const [rate, setRate] = useState("");
  useEffect(() => {
    if (d) (setVoice(d.voice), setRate(String(d.rate)));
  }, [d?.voice, d?.rate]);
  const guard = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));

  const save = () =>
    guard(async () => {
      const r = Number(rate);
      if (!Number.isFinite(r)) throw new Error("Tốc độ phải là số.");
      const p = { voice: voice.trim() || undefined, rate: r };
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

  return (
    <main>
      <div className="page-head"><h1>Cài đặt</h1></div>
      <section className="surface settings-section">
        <h2>Thiết lập mặc định</h2>
        <label className="field"><span>Giọng</span><input value={voice} onChange={(e) => setVoice(e.target.value)} /></label>
        <label className="field"><span>Tốc độ</span><input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></label>
        <div className="actions"><button className="primary" onClick={save}>Lưu</button></div>
        <label className="check">
          <input type="checkbox" checked={d?.autoJob ?? true} onChange={(e) => guard(async () => (await api.setAutoJob(e.target.checked), reload()))} /> Tự tạo job cho chương mới
        </label>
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
    </main>
  );
}
