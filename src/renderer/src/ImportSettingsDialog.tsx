import { useState } from "react";
import { api, errorText } from "./api";
import { Modal, useUi } from "./ui";
import { importActionLabel, importChangeNote, importDefaultChecked, importDefaultsNote, importNeedKeyLabels, voiceName } from "./view";

type Preview = NonNullable<Awaited<ReturnType<typeof api.previewImportSettings>>>;
type Report = Awaited<ReturnType<typeof api.applyImportSettings>>;

const KIND = { tts: "TTS", image: "ảnh", text: "văn bản" } as const;
const SLOT = { coverImage: "ảnh bìa", summaryText: "tóm tắt" } as const;

/**
 * The box that confirms an import: what is added or updated (each with a tick box), the AI choices, the default voice
 * and the warnings. Nothing was written yet; "Nhập" asks main to apply it, then the report shows what is left to do.
 * `onClose(true)` means something was imported.
 */
export function ImportSettingsDialog({ preview, onClose }: { preview: Preview; onClose: (applied: boolean) => void }) {
  const { notify } = useUi();
  const { plan } = preview;
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(plan.providers.map((p) => [p.id, importDefaultChecked(p.action)])));
  const [aiOn, setAiOn] = useState<Record<string, boolean>>(() => Object.fromEntries(plan.ai.map((a) => [a.slot, true])));
  const [defaultsOn, setDefaultsOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const labelOf = (id: string) => plan.providers.find((p) => p.id === id)?.label ?? id;

  const apply = async () => {
    setBusy(true);
    try {
      const r = await api.applyImportSettings(preview.token, {
        skip: plan.providers.filter((p) => !on[p.id]).map((p) => p.id),
        skipAi: plan.ai.filter((a) => !aiOn[a.slot]).map((a) => a.slot),
        defaults: plan.defaults !== null && defaultsOn,
      });
      setReport(r);
    } catch (e) {
      notify(errorText(e), "error");
      onClose(false);
    } finally {
      setBusy(false);
    }
  };

  if (report) {
    return (
      <Modal title="Đã nhập cài đặt" onClose={() => onClose(true)} wide>
        <div className="form">
          <p>
            Thêm {report.added}, cập nhật {report.updated}, không đổi {report.unchanged}.
            {report.defaultsApplied ? " Đã đổi giọng mặc định." : ""}
          </p>
          {report.needKey.length > 0 && <p className="warn-text">Cần nhập key: {report.needKey.join(", ")}.</p>}
          {report.warnings.map((w, i) => <p key={i} className="warn-text">{w}</p>)}
        </div>
        <div className="actions"><button type="button" className="primary" autoFocus onClick={() => onClose(true)}>Đóng</button></div>
      </Modal>
    );
  }

  const nothing = !plan.providers.some((p) => on[p.id] && p.action !== "same") && !plan.ai.some((a) => aiOn[a.slot]) && !(plan.defaults?.changed && defaultsOn);
  const date = preview.exportedAt ? new Date(preview.exportedAt) : null;
  return (
    // While the import runs the box stays: closing now would hide a report that is still coming.
    <Modal title="Nhập cài đặt" onClose={() => !busy && onClose(false)} wide>
      <div className="form">
        <p className="muted">
          Từ {preview.source}
          {date && !Number.isNaN(date.getTime()) ? ` (xuất ${date.toLocaleDateString("vi-VN")})` : ""}
        </p>
        {plan.providers.length > 0 && (
          <ul className="pick-list">
            {plan.providers.map((p) => (
              <li key={p.id}>
                <label className="check">
                  <input type="checkbox" checked={!!on[p.id]} onChange={(e) => setOn({ ...on, [p.id]: e.target.checked })} />
                  <span className="muted">{importActionLabel(p.action)}</span>
                  <span className="grow pick-name">{p.label} ({KIND[p.kind]})</span>
                  <span className="muted">{p.id}</span>
                </label>
                <span className="muted">{p.baseUrl}</span>
                {p.action === "update" && p.changed.length > 0 && <p className="muted">Đổi: {p.changed.join(", ")}</p>}
                {importChangeNote(p).map((n) => <p key={n} className="warn-text">{n}</p>)}
              </li>
            ))}
          </ul>
        )}
        {plan.ai.map((a) => (
          <label key={a.slot} className="check">
            <input type="checkbox" checked={!!aiOn[a.slot]} onChange={(e) => setAiOn({ ...aiOn, [a.slot]: e.target.checked })} />
            AI {SLOT[a.slot]}: {labelOf(a.to)}
          </label>
        ))}
        {plan.defaults && (
          <label className="check">
            <input type="checkbox" checked={defaultsOn} onChange={(e) => setDefaultsOn(e.target.checked)} />
            Giọng mặc định: {labelOf(plan.defaults.provider)} · {voiceName(plan.defaults.voice)}, tốc độ {plan.defaults.rate}
            {plan.defaults.changed
              ? plan.defaults.affectedChapters > 0
                ? ` (${plan.defaults.affectedChapters} chương ở ${plan.defaults.affectedStories} truyện sẽ lệch)`
                : ""
              : " (không đổi)"}
          </label>
        )}
        {plan.defaults && defaultsOn && importDefaultsNote(plan.defaults) !== "" && <p className="warn-text">{importDefaultsNote(plan.defaults)}</p>}
        {importNeedKeyLabels(plan.providers, on).length > 0 && (
          <p className="muted">Cần nhập key sau khi nhập: {importNeedKeyLabels(plan.providers, on).join(", ")}.</p>
        )}
        {plan.warnings.map((w, i) => <p key={i} className="warn-text">{w}</p>)}
      </div>
      <div className="actions">
        <button type="button" className="ghost" disabled={busy} onClick={() => onClose(false)}>Huỷ</button>
        <button type="button" className="primary" disabled={busy || nothing} onClick={apply}>Nhập</button>
      </div>
    </Modal>
  );
}
