import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { RuleKind } from "../../core/text/rules";
import type { RuleRow } from "../../core/library/index";

const KIND_LABEL = { cat: "Cắt", che: "Chữ che", thay: "Thay từ" } as const;
type Kind = keyof typeof KIND_LABEL;

/** The rules of one level and its "Thêm" form. The caller saves; the typed text is cleared only when `onAdd` says it worked. */
export function RuleBlock(p: {
  rules: RuleRow[];
  kinds: readonly RuleKind[];
  busy: boolean;
  onAdd: (r: { kind: RuleKind; pattern: string; replacement: string }) => Promise<boolean>;
  onRemove: (r: RuleRow) => Promise<unknown>;
}) {
  const { rules, kinds, busy } = p;
  const [picked, setKind] = useState<Kind>("cat");
  // The level can change under us (Settings picker), so fall back to the first kind it allows.
  const kind = (kinds as readonly string[]).includes(picked) ? picked : (kinds[0] as Kind);
  const [pattern, setPattern] = useState("");
  const [replacement, setReplacement] = useState("");
  const add = async () => {
    const ok = await p.onAdd({ kind, pattern, replacement: kind === "thay" ? replacement : "" });
    if (ok) (setPattern(""), setReplacement(""));
  };
  return (
    <>
      {rules.length === 0 ? (
        <p className="muted">Chưa có quy tắc của bạn.</p>
      ) : (
        <ul className="clean-rule-list">
          {rules.map((r) => (
            <li key={r.id}>
              <span className="grow">
                <span className="muted">{KIND_LABEL[r.kind as Kind]}</span> “{r.pattern}”{r.kind === "thay" && <> → “{r.replacement}”</>}
              </span>
              <button type="button" className="ghost danger" aria-label="Xoá quy tắc" disabled={busy} onClick={() => void p.onRemove(r)}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="clean-row">
        {kinds.length > 1 && (
          <label className="field">
            <span>Loại</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k as Kind]}</option>
              ))}
            </select>
          </label>
        )}
        <label className="field grow">
          <span>{kind === "cat" ? "Câu cần cắt" : kind === "che" ? "Chữ đúng" : "Từ cần thay"}</span>
          <input value={pattern} onChange={(e) => setPattern(e.target.value)} />
        </label>
        {kind === "thay" && (
          <label className="field grow">
            <span>Thay bằng</span>
            <input value={replacement} onChange={(e) => setReplacement(e.target.value)} />
          </label>
        )}
        <button type="button" disabled={busy || pattern.trim() === ""} onClick={() => void add()}>Thêm</button>
      </div>
    </>
  );
}
