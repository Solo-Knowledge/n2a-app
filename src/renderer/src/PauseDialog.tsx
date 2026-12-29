import { useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Modal, useCloseGuard, useUi } from "./ui";
import { parseSeconds, secondsText } from "./view";

type Levels = { sentence: number; paragraph: number; scene: number };
const FIELDS: { key: keyof Levels; label: string }[] = [
  { key: "sentence", label: "Hết câu" },
  { key: "paragraph", label: "Hết đoạn" },
  { key: "scene", label: "Ngắt cảnh" },
];
const toText = (v: Levels): Record<keyof Levels, string> => ({
  sentence: secondsText(v.sentence),
  paragraph: secondsText(v.paragraph),
  scene: secondsText(v.scene),
});

/** Pause levels of one TTS provider: shorten long silences, or keep them as the provider reads. */
export function PauseDialog({ id, label, builtin, onClose }: { id: string; label: string; builtin: boolean; onClose: () => void }) {
  const { notify } = useUi();
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.pauses>> | null>(null);
  const [initial, setInitial] = useState("");
  const [shorten, setShorten] = useState(true);
  const [text, setText] = useState<Record<keyof Levels, string>>({ sentence: "", paragraph: "", scene: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.pauses(id).then(
      (r) => {
        if (!live) return;
        const t = toText(r.value ?? r.suggested);
        setInfo(r);
        setShorten(r.value !== null);
        setText(t);
        setInitial(JSON.stringify([r.value !== null, t]));
      },
      (e) => {
        notify(errorText(e), "error");
        onClose();
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const dirty = info !== null && JSON.stringify([shorten, text]) !== initial;
  const guard = useCloseGuard(dirty, "Bỏ các thay đổi khoảng nghỉ chưa lưu?");
  const parsed = FIELDS.map((f) => parseSeconds(text[f.key]));
  const valid = !shorten || parsed.every((x) => x !== null);

  const choose = (on: boolean) => {
    setShorten(on);
    // First time on for a provider with nothing saved: fill in the suggested short levels.
    if (on && info && info.value === null && !dirty) setText(toText(info.suggested));
  };
  const save = async () => {
    setBusy(true);
    try {
      const value = shorten ? { sentence: parsed[0]!, paragraph: parsed[1]!, scene: parsed[2]! } : null;
      await api.savePauses(id, value);
      notify(`Đã lưu khoảng nghỉ của ${label}.`);
      onClose();
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!info) return null;
  return (
    <Modal title={`Khoảng nghỉ · ${label}`} onClose={() => guard(onClose)}>
      <div className="form">
        <label className="voice-pick">
          <input type="radio" name="pause-mode" checked={shorten} onChange={() => choose(true)} />
          <span>Rút ngắn</span>
        </label>
        <label className="voice-pick">
          <input type="radio" name="pause-mode" checked={!shorten} onChange={() => choose(false)} />
          <span>Giữ nguyên như provider đọc</span>
        </label>
        {FIELDS.map((f, i) => {
          const bad = shorten && parsed[i] === null;
          return (
            <div className="field pause-field" key={f.key}>
              <span>{f.label}</span>
              <div className="pause-input">
                <input
                  inputMode="decimal"
                  aria-label={f.label}
                  aria-invalid={bad}
                  disabled={!shorten}
                  value={text[f.key]}
                  onChange={(e) => setText({ ...text, [f.key]: e.target.value })}
                />
                <span className="muted">giây</span>
              </div>
              {bad && <span className="error field-note">Nhập từ 0,1 đến 3 giây.</span>}
            </div>
          );
        })}
        <p className="muted">Chỉ rút ngắn chỗ nghỉ dài hơn mức này. Áp dụng cho chương tạo từ bây giờ, audio cũ giữ nguyên.</p>
        {!builtin && <p className="muted">Provider này không gửi mốc câu, nên trong mỗi lượt đọc chỉ dùng mức hết câu.</p>}
      </div>
      <div className="actions wrap">
        <button type="button" className="ghost" disabled={busy} onClick={() => { setShorten(info.default !== null); setText(toText(info.default ?? info.suggested)); }}>Về mặc định</button>
        <button type="button" className="ghost" onClick={() => guard(onClose)}>Huỷ</button>
        <button type="button" className="primary" disabled={busy || !valid} onClick={save}>Lưu</button>
      </div>
    </Modal>
  );
}
