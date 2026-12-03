import { useEffect, useRef, useState } from "react";
import { api, errorText, useProviderLabels } from "./api";
import { Modal, useUi } from "./ui";
import { selectAllState, voiceLabel } from "./view";

type Preview = Awaited<ReturnType<typeof api.previewDefaultVoice>>;

/**
 * Asks which stories follow a new default voice. With no story on the default there is nothing to ask:
 * the voice changes at once and this renders nothing. `onClose(true)` means the default changed.
 */
export function DefaultVoiceDialog({ provider, voice, onClose }: { provider: string; voice: string; onClose: (changed: boolean) => void }) {
  const { notify } = useUi();
  const labels = useProviderLabels();
  const [pre, setPre] = useState<Preview | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set()); // stories the user unticked: they keep the old voice
  const [busy, setBusy] = useState(false);
  const master = useRef<HTMLInputElement>(null);
  const started = useRef(false); // StrictMode runs effects twice in development; this one writes

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const p = await api.previewDefaultVoice({ provider, voice });
        if (p.stories.length > 0) return setPre(p);
        await api.setDefaults({ provider, voice });
        notify("Đã đổi giọng mặc định.");
        onClose(true);
      } catch (e) {
        notify(errorText(e), "error");
        onClose(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const total = pre?.stories.length ?? 0;
  const state = selectAllState(total - off.size, total);
  useEffect(() => {
    if (master.current) master.current.indeterminate = state === "some";
  }, [state, pre]);

  if (!pre) return null;
  const toggle = (slug: string) => setOff((o) => (o.has(slug) ? new Set([...o].filter((s) => s !== slug)) : new Set(o).add(slug)));
  const oldLabel = voiceLabel(pre.old.provider, pre.old.voice, labels);

  const apply = async () => {
    setBusy(true);
    try {
      await api.setDefaults({ provider, voice, keep: [...off] });
      notify("Đã đổi giọng mặc định.");
      onClose(true);
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Đổi giọng mặc định" onClose={() => onClose(false)} wide>
      <div className="form">
        <p className="voice-change"><span className="muted">Cũ:</span> {oldLabel}</p>
        <p className="voice-change"><span className="muted">Mới:</span> {voiceLabel(provider, voice, labels)}</p>
        <p className="muted">Truyện đang dùng giọng mặc định:</p>
        <label className="check pick-all">
          <input
            ref={master}
            type="checkbox"
            checked={state === "all"}
            onChange={() => setOff(state === "all" ? new Set(pre.stories.map((s) => s.slug)) : new Set())}
          />
          <span>Chọn tất cả ({total})</span>
        </label>
        <ul className="pick-list">
          {pre.stories.map((s) => (
            <li key={s.slug}>
              <label className="check">
                <input type="checkbox" checked={!off.has(s.slug)} onChange={() => toggle(s.slug)} />
                <span className="grow pick-name">{s.name}</span>
                {s.affectedChapters > 0 && <span className="muted">{s.affectedChapters} chương sẽ làm lại</span>}
              </label>
            </li>
          ))}
        </ul>
        <p className="muted">Truyện không chọn sẽ giữ giọng cũ ({oldLabel}).</p>
      </div>
      <div className="actions">
        <button type="button" className="ghost" onClick={() => onClose(false)}>Huỷ</button>
        <button type="button" className="primary" disabled={busy} onClick={apply}>Đổi giọng</button>
      </div>
    </Modal>
  );
}
