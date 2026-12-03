import { useEffect, useRef, useState } from "react";
import { api, errorText, useProviderLabels } from "./api";
import { Modal, useUi } from "./ui";
import { voiceLabel, voiceName } from "./view";

type Preview = Awaited<ReturnType<typeof api.previewRemoveProvider>>;

/**
 * Removing a provider. Blocked while the default voice uses it; a plain confirmation when no story pins one of its
 * voices; otherwise a list of the stories that move to the default voice. `onClose(true)` means it was removed.
 */
export function RemoveProviderDialog({ provider, onClose }: { provider: { id: string; label: string }; onClose: (removed: boolean) => void }) {
  const { notify, confirm } = useUi();
  const labels = useProviderLabels();
  const [pre, setPre] = useState<Preview | null>(null);
  const [def, setDef] = useState<{ provider: string; voice: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const remove = async () => {
    setBusy(true);
    try {
      const r = await api.removeProvider(provider.id);
      notify(r.moved > 0 ? `Đã xóa ${provider.label}, ${r.moved} truyện chuyển về giọng mặc định.` : `Đã xóa ${provider.label}.`);
      onClose(true);
    } catch (e) {
      notify(errorText(e), "error");
      onClose(false);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const p = await api.previewRemoveProvider(provider.id);
        if (!p.blockedByDefault && p.stories.length === 0) {
          if (await confirm(`Xóa ${provider.label}? Cấu hình và key đã lưu sẽ bị xóa khỏi máy này.`, "Xóa")) return await remove();
          return onClose(false);
        }
        const s = await api.settings();
        setDef({ provider: s.provider, voice: s.voice });
        setPre(p);
      } catch (e) {
        notify(errorText(e), "error");
        onClose(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!pre) return null;
  const title = `Xóa provider ${provider.label}`;
  if (pre.blockedByDefault) {
    return (
      <Modal title={title} onClose={() => onClose(false)}>
        <p>Hãy chọn giọng mặc định thuộc provider khác trước khi xóa.</p>
        <div className="actions"><button type="button" className="primary" autoFocus onClick={() => onClose(false)}>Đóng</button></div>
      </Modal>
    );
  }
  return (
    <Modal title={title} onClose={() => onClose(false)} wide>
      <div className="form">
        <p>Các truyện sau đang dùng giọng của {provider.label}:</p>
        <ul className="pick-list">
          {pre.stories.map((s) => (
            <li key={s.slug} className="remove-row">
              <span className="grow pick-name">{s.name}</span>
              <span className="muted">{voiceName(s.voice)}</span>
              {s.affectedChapters > 0 && <span className="muted">{s.affectedChapters} chương sẽ làm lại</span>}
            </li>
          ))}
        </ul>
        <p className="muted">Khi xóa, các truyện này sẽ chuyển sang dùng giọng mặc định ({def ? voiceLabel(def.provider, def.voice, labels) : ""}).</p>
      </div>
      <div className="actions">
        <button type="button" className="ghost" onClick={() => onClose(false)}>Huỷ</button>
        <button type="button" className="primary danger" disabled={busy} onClick={remove}>Chuyển và xóa</button>
      </div>
    </Modal>
  );
}
