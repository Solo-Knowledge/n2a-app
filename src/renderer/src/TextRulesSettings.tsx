import { useState } from "react";
import { api, errorText, useLive } from "./api";
import { RuleBlock } from "./RuleBlock";
import { useUi } from "./ui";
import { impactQuestion, SWITCH_LABELS } from "./view";
import type { RuleRow, SwitchId } from "../../core/library/index";
import type { RuleKind } from "../../core/text/rules";

const IDS = Object.keys(SWITCH_LABELS) as SwitchId[];
const levelId = (g: { scope: string; key: string }) => `${g.scope}:${g.key}`;

/** Settings > "Chuẩn hoá văn bản": the five switches and the rules of the shared levels (library, source, voice). */
export function TextRulesSettings() {
  const { notify, confirm } = useUi();
  const { data, error, reload } = useLive(() => api.textConfig(), [], { keep: true });
  const [level, setLevel] = useState("chung:");
  const [busy, setBusy] = useState(false);
  const [seeMasks, setSeeMasks] = useState(false);

  if (error && !data) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Đang tải…</p>;

  const group = data.groups.find((g) => levelId(g) === level) ?? data.groups[0]!;
  const levelName = group.scope === "chung" ? "Chung" : group.scope === "nguon" ? `Nguồn ${group.name}` : `Giọng đọc ${group.name}`;

  // Asks first when the change reaches stories; false = nothing was saved (the caller keeps what the user typed).
  const apply = async (impact: Promise<number>, save: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      const n = await impact;
      if (n > 0 && !(await confirm(impactQuestion(n), "Tiếp tục"))) return false;
      await save();
      if (done) notify(done);
      reload();
      return true;
    } catch (e) {
      notify(errorText(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: SwitchId, on: boolean) => void apply(api.textImpact({ switch: id }), () => api.setGlobalSwitch(id, on));
  const ruleKey = { scope: group.scope, key: group.key };
  const add = (r: { kind: RuleKind; pattern: string; replacement: string }) =>
    apply(api.textImpact({ ...ruleKey, kind: r.kind, pattern: r.pattern.trim() }), () => api.addSharedRule({ ...ruleKey, ...r }), "Đã thêm quy tắc.");
  const remove = (r: RuleRow) => apply(api.textImpact({ ...ruleKey, kind: r.kind, pattern: r.pattern }), () => api.removeTextRule(r.id));

  return (
    <div className="clean-rules">
      <section>
        <h3>Mặc định cho mọi truyện</h3>
        {IDS.map((id) => (
          <div key={id}>
            <label className="check">
              <input type="checkbox" checked={data.switches[id]} disabled={busy} onChange={(e) => toggle(id, e.target.checked)} />
              <span className="grow">{SWITCH_LABELS[id].label}</span>
              {id === "che" && (
                <button type="button" className="link" onClick={() => setSeeMasks(!seeMasks)}>{seeMasks ? "Ẩn" : "Xem"}</button>
              )}
            </label>
            <p className="muted field-note">{SWITCH_LABELS[id].off}</p>
            {id === "che" && seeMasks && <p className="muted clean-masks">{data.builtinMasks.join(", ")}</p>}
          </div>
        ))}
      </section>
      <section>
        <h3>Quy tắc</h3>
        <label className="field">
          <span>Cấp</span>
          <select aria-label="Cấp quy tắc" value={levelId(group)} onChange={(e) => setLevel(e.target.value)}>
            {data.groups.map((g) => (
              <option key={levelId(g)} value={levelId(g)}>
                {g.scope === "chung" ? "Chung" : g.scope === "nguon" ? `Nguồn ${g.name}` : `Giọng đọc ${g.name}`}
              </option>
            ))}
          </select>
        </label>
        <RuleBlock
          key={levelId(group)}
          rules={group.rules}
          kinds={group.scope === "provider" ? (["thay"] as const) : (["cat", "che", "thay"] as const)}
          busy={busy}
          onAdd={add}
          onRemove={remove}
        />
        <p className="muted field-note">{levelName}: áp dụng cho {group.scope === "chung" ? "mọi" : group.stories} truyện.</p>
      </section>
    </div>
  );
}
