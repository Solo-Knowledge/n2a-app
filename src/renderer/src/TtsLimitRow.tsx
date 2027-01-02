import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_TTS_LIMIT } from "../../core/providers/limits";
import type { LimitField } from "../../core/sources/limits";
import type { TtsLimitView } from "../../shared/ipc";
import { api, errorText } from "./api";
import { useUi } from "./ui";
import { limitInput, parallelInput } from "./view";

type Field = "parallel" | LimitField;
const BOXES: { field: Field; label: string }[] = [
  { field: "parallel", label: "đoạn cùng lúc" },
  { field: "perSecond", label: "lượt/giây" },
  { field: "perMinute", label: "lượt/phút" },
  { field: "perHour", label: "lượt/giờ" },
];
type Drafts = Record<Field, string>;
const text = (n: number | null) => (n === null ? "" : String(n));
const draftsOfLimit = (l: TtsLimitView["limit"]): Drafts => ({ parallel: text(l.parallel), perSecond: text(l.perSecond), perMinute: text(l.perMinute), perHour: text(l.perHour) });
const draftsOf = (v: TtsLimitView): Drafts => draftsOfLimit(v.limit);

/** The speed limit of one TTS provider: four boxes. A reload refreshes only the boxes not typed in since the last save. */
export function TtsLimitRow({ view, name }: { view: TtsLimitView; name: string }) {
  const { notify } = useUi();
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(view));
  const [typed, setTyped] = useState<Set<Field>>(new Set());
  const [busy, setBusy] = useState(false);
  const typedNow = useRef(typed);
  typedNow.current = typed;
  const key = JSON.stringify(view.limit);
  useEffect(() => {
    const saved = draftsOf(view);
    setDrafts((d) => ({ ...saved, ...Object.fromEntries([...typedNow.current].map((f) => [f, d[f]])) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const parsed = BOXES.map((b) => ({ ...b, r: b.field === "parallel" ? parallelInput(drafts.parallel, view.maxParallel) : limitInput(b.field, drafts[b.field]) }));
  const bad = parsed.some((p) => typed.has(p.field) && "error" in p.r);
  const run = (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(true);
    fn()
      .then(() => (setTyped(new Set()), after?.(), notify(done)))
      .catch((e) => notify(errorText(e), "error"))
      .finally(() => setBusy(false));
  };
  const save = () => {
    const patch: Record<string, number | null> = {};
    for (const p of parsed) if (typed.has(p.field) && "value" in p.r) patch[p.field] = p.r.value;
    run(() => api.setTtsLimit(view.provider, patch), `Đã lưu giới hạn của ${name}.`);
  };
  return (
    <div className="source-limit" data-tts-limit={view.provider}>
      <div className="limit-boxes">
        {parsed.map((p) => (
          <label key={p.field} className="limit-box">
            <input
              className="set-number"
              aria-label={`${name} ${p.label}`}
              aria-invalid={typed.has(p.field) && "error" in p.r ? true : undefined}
              placeholder={p.field === "parallel" ? undefined : "Không giới hạn"}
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
        <span className="limit-actions">
          <button className="primary sm" disabled={busy || bad || typed.size === 0} onClick={save}>Lưu</button>
          <button className="sm" disabled={busy || view.isDefault} onClick={() => run(() => api.resetTtsLimit(view.provider), `Đã đưa ${name} về giới hạn mặc định.`, () => setDrafts(draftsOfLimit(DEFAULT_TTS_LIMIT)))}><RotateCcw size={13} />Về mặc định</button>
        </span>
      </div>
    </div>
  );
}
