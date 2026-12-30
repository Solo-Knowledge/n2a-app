import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText, useLive } from "./api";
import { FilterTabs } from "./kit";
import { ProposalsTab, useProposals } from "./ProposalsTab";
import { RuleBlock } from "./RuleBlock";
import { Empty, Modal, useCloseGuard, useUi } from "./ui";
import { cutPattern } from "../../core/text/rules";
import { type FixScope, SWITCH_LABELS, fixRequest, impactQuestion, placesLabel, switchOptions } from "./view";
import type { SwitchId } from "../../core/library/index";

type View = Awaited<ReturnType<typeof api.cleanView>>;
type Group = View["groups"][number];
type Draft = { value: string; scope: FixScope; place: number };

const groupId = (g: Group) => `${g.kind}:${g.key}`;
const TITLES = { che: "Chữ bị che", hong: "Chữ có thể bị hỏng", rac: "Có thể là watermark" } as const;
const SCOPES: { id: FixScope; label: string }[] = [
  { id: "here", label: "Chỉ chỗ này" },
  { id: "truyen", label: "Cả truyện" },
  { id: "nguon", label: "Cả nguồn" },
  { id: "chung", label: "Mọi truyện" },
];
const SWITCH_IDS = Object.keys(SWITCH_LABELS) as SwitchId[];

function firstDraft(g: Group): Draft {
  return {
    value: g.suggestions[0] ?? (g.kind === "rac" ? cutPattern(g.phrase) : ""),
    scope: g.kind === "rac" ? "nguon" : g.kind === "hong" ? "here" : "truyen",
    place: 0,
  };
}

/** The "Làm sạch" dialog: places to look at (tab 1), the cleaning rules of the three levels (tab 2) and the AI proposals (tab 3). */
export function CleanDialog({ slug, name, onClose, openTextSettings }: { slug: string; name: string; onClose: () => void; openTextSettings: (section?: string) => void }) {
  const { notify, confirm } = useUi();
  const { data, error, reload } = useLive(() => api.cleanView(slug), [slug], { keep: true });
  const [tab, setTab] = useState<"xem" | "quy-tac" | "ai">("xem");
  // Held here, not in the tab: changing tab neither stops a run nor drops what was typed. Closing the dialog cancels it.
  const proposals = useProposals(slug);
  // What the user typed per group; it survives a reload, so a refresh never wipes a group being edited.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  // A group that is gone after a reload keeps no draft, so "dirty" only counts what is still on screen.
  const live = new Set(data?.groups.map(groupId));
  const dirty = data ? Object.keys(drafts).some((k) => live.has(k)) : Object.keys(drafts).length > 0;
  const guard = useCloseGuard(dirty || proposals.dirty, "Bỏ các chữ đang nhập chưa áp dụng?");
  const close = () => guard(onClose);
  const openSettings = (section?: string) => guard(() => (onClose(), openTextSettings(section)));

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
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

  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.groups.map(groupId));
    setDrafts((d) => (Object.keys(d).every((k) => ids.has(k)) ? d : Object.fromEntries(Object.entries(d).filter(([k]) => ids.has(k)))));
  }, [data]);

  const draftOf = (g: Group): Draft => drafts[groupId(g)] ?? firstDraft(g);
  const setDraft = (g: Group, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [groupId(g)]: { ...(d[groupId(g)] ?? firstDraft(g)), ...patch } }));
  const dropDraft = (g: Group) =>
    setDrafts((d) => {
      const { [groupId(g)]: _gone, ...rest } = d;
      return rest;
    });

  // "Cả nguồn" and "Mọi truyện" reach other stories: ask first when some of them change their reading.
  const confirmImpact = async (req: { scope: "nguon" | "chung" | "truyen"; kind: "cat" | "che" | "thay"; pattern: string }) => {
    try {
      const n = await api.textImpact({ scope: req.scope, key: req.scope === "nguon" ? data!.source.key : "", kind: req.kind, pattern: req.pattern });
      return n === 0 || (await confirm(impactQuestion(n), "Tiếp tục"));
    } catch (e) {
      notify(errorText(e), "error");
      return false;
    }
  };
  // A double click must not ask twice. A ref, not `busy`: a disabled button could not take the focus back from the question.
  const applying = useRef(false);
  const apply = async (g: Group) => {
    if (applying.current) return;
    applying.current = true;
    try {
      await applyFix(g);
    } finally {
      applying.current = false;
    }
  };
  const applyFix = async (g: Group) => {
    const d = draftOf(g);
    const req = fixRequest(g, d.value, d.scope);
    if (req.here) {
      const place = g.places[Math.min(d.place, g.places.length - 1)]!;
      if (await run(() => api.fixIssueHere({ chapterId: place.chapterId, line: place.line, phrase: place.phrase, replacement: req.replacement }), "Đã sửa chỗ này.")) dropDraft(g);
    } else if (req.scope !== "truyen" && !(await confirmImpact(req))) {
      return;
    } else if (await run(() => api.addTextRule(slug, { scope: req.scope, kind: req.kind, pattern: req.pattern, replacement: req.replacement }), "Đã thêm quy tắc.")) dropDraft(g);
  };
  const ignore = async (g: Group) => {
    if (await run(() => api.addTextRule(slug, { scope: "truyen", kind: "bo-qua", pattern: g.key, replacement: "" }), "Đã bỏ qua.")) dropDraft(g);
  };
  const redo = async () => {
    if (!data) return;
    if (!(await confirm(`Tạo lại audio cho ${data.staleAudio.length} chương?`, "Tạo lại"))) return;
    await run(() => api.createJob(slug, data.staleAudio), "Đã thêm vào hàng đợi.");
  };

  return (
    <Modal title={`Làm sạch văn bản · ${name}`} onClose={close} wide>
      {error && <p className="error">{error}</p>}
      {!data ? (
        !error && <p className="muted">Đang tải…</p>
      ) : (
        <>
          <FilterTabs
            value={tab}
            onChange={setTab}
            options={[
              { id: "xem", label: "Cần xem", count: data.groups.length },
              { id: "quy-tac", label: "Quy tắc" },
              { id: "ai", label: "AI đề xuất", count: proposals.data?.pending.length },
            ]}
          />
          {tab === "ai" ? (
            <ProposalsTab p={proposals} openProviders={() => openSettings("set-providers")} />
          ) : tab === "xem" ? (
            data.groups.length === 0 ? (
              <Empty>Không còn chỗ nào cần xem.</Empty>
            ) : (
              <ul className="clean-list">
                {data.groups.map((g, gi) => {
                  const d = draftOf(g);
                  const place = g.places[Math.min(d.place, g.places.length - 1)];
                  const label = g.kind === "rac" ? "Cắt câu" : "Sửa thành";
                  return (
                    <li key={groupId(g)} className="clean-item">
                      <div className="clean-head">
                        <b>{g.kind === "rac" ? TITLES.rac : g.phrase}</b>
                        {g.kind !== "rac" && <span className="muted">{TITLES[g.kind]}</span>}
                        <span className="grow" />
                        <span className="muted">{placesLabel(g.count, g.places.map((p) => p.position))}</span>
                      </div>
                      {place && <p className="clean-snippet muted">{place.snippet}</p>}
                      <div className="clean-row">
                        <label className="field grow">
                          <span>{label}</span>
                          <input value={d.value} onChange={(e) => setDraft(g, { value: e.target.value })} list={`sug-${gi}`} />
                          {g.suggestions.length > 1 && (
                            <datalist id={`sug-${gi}`}>
                              {g.suggestions.map((s) => (
                                <option key={s} value={s} />
                              ))}
                            </datalist>
                          )}
                        </label>
                        <label className="field">
                          <span>Phạm vi</span>
                          <select value={d.scope} onChange={(e) => setDraft(g, { scope: e.target.value as FixScope })}>
                            {SCOPES.map((s) => (
                              <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="actions">
                        {d.scope === "here" && g.places.length > 1 && (
                          <button type="button" className="ghost" onClick={() => setDraft(g, { place: (d.place + 1) % g.places.length })}>
                            Chỗ kế tiếp<ChevronRight size={14} />
                          </button>
                        )}
                        <button type="button" className="ghost" disabled={busy} onClick={() => void ignore(g)}>Bỏ qua</button>
                        <button type="button" className="primary" disabled={busy || (g.kind !== "rac" && d.value.trim() === "") || (g.kind === "rac" && d.scope !== "here" && d.value.trim() === "")} onClick={() => void apply(g)}>
                          {g.kind === "rac" ? "Cắt" : "Sửa"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <Rules slug={slug} data={data} busy={busy} run={run} openSettings={() => openSettings()} />
          )}
          {data.staleAudio.length > 0 && (
            <div className="clean-foot">
              <span className="grow">{data.staleAudio.length} chương có audio cũ khác bản đọc mới</span>
              <button type="button" className="primary" disabled={busy} onClick={() => void redo()}>Tạo lại audio</button>
            </div>
          )}
        </>
      )}
      <div className="actions">
        <button type="button" onClick={close}>Đóng</button>
      </div>
    </Modal>
  );
}

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<boolean>;

function Rules({ slug, data, busy, run, openSettings }: { slug: string; data: View; busy: boolean; run: Run; openSettings: () => void }) {
  const { story } = data;
  const [seeMasks, setSeeMasks] = useState(false);
  return (
    <div className="clean-rules">
      <section>
        <h3>Công tắc cho truyện này</h3>
        {SWITCH_IDS.map((id) => (
          <div key={id}>
            <label className="field">
              <span>{SWITCH_LABELS[id].label}</span>
              <select
                aria-label={SWITCH_LABELS[id].label}
                value={story.switches[id] === undefined ? "" : story.switches[id] ? "on" : "off"}
                disabled={busy}
                onChange={(e) => void run(() => api.setStorySwitch(slug, id, e.target.value === "" ? null : e.target.value === "on"))}
              >
                {switchOptions(data.globalSwitches[id]).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <p className="muted field-note">
              {SWITCH_LABELS[id].off}
              {id === "che" && (
                <> <button type="button" className="link" onClick={() => setSeeMasks(!seeMasks)}>{seeMasks ? "Ẩn cụm có sẵn" : `Xem ${data.builtinMasks.length} cụm có sẵn`}</button></>
              )}
            </p>
            {id === "che" && seeMasks && <p className="muted clean-masks">{data.builtinMasks.join(", ")}</p>}
          </div>
        ))}
      </section>
      <section>
        <h3>Riêng truyện này</h3>
        <RuleBlock
          rules={story.rules}
          kinds={["cat", "che", "thay"] as const}
          busy={busy}
          onAdd={(r) => run(() => api.addTextRule(slug, { scope: "truyen", ...r }), "Đã thêm quy tắc.")}
          onRemove={(r) => run(() => api.removeTextRule(r.id))}
        />
      </section>
      <section>
        <h3>Kế thừa</h3>
        {story.inherited.length === 0 ? (
          <p className="muted">Chưa có quy tắc dùng chung.</p>
        ) : (
          <ul className="clean-rule-list">
            {story.inherited.map((r) => (
              <Inherited key={r.id} slug={slug} rule={r} busy={busy} run={run} />
            ))}
          </ul>
        )}
        <div className="actions">
          <button type="button" className="ghost" onClick={openSettings}>Mở Cài đặt</button>
        </div>
      </section>
      {story.off.length > 0 && (
        <section>
          <h3>Đã tắt cho truyện này</h3>
          <ul className="clean-rule-list">
            {story.off.map((o) => (
              <li key={`${o.kind}:${o.pattern}`}>
                <span className="grow">
                  <span className="muted">{KIND_NAME[o.kind]}</span> “{o.pattern}”
                </span>
                <button type="button" className="link" disabled={busy} onClick={() => void run(() => api.setRuleOff(slug, { kind: o.kind, pattern: o.pattern, off: false }))}>Bật lại</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {story.ignored.length > 0 && (
        <section>
          <h3>Đã bỏ qua</h3>
          <ul className="clean-rule-list">
            {story.ignored.map((i) => (
              <li key={i.id}>
                <span className="grow">“{i.key}”</span>
                <button type="button" className="link" disabled={busy} onClick={() => void run(() => api.removeTextRule(i.id))}>Báo lại</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const KIND_NAME: Record<string, string> = { cat: "Cắt", che: "Chữ che", thay: "Thay từ" };

/** One inherited rule: turn it off for this story, or (a "thay" rule) override its replacement in place. */
function Inherited({ slug, rule, busy, run }: { slug: string; rule: View["story"]["inherited"][number]; busy: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(rule.replacement);
  return (
    <li>
      <span className="grow">
        <span className="muted">{rule.levelName} · {KIND_NAME[rule.kind]}</span> “{rule.pattern}”{rule.kind === "thay" && <> → “{rule.replacement}”</>}
      </span>
      {editing ? (
        <>
          <label className="field">
            <span>Thay bằng</span>
            <input value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (await run(() => api.addTextRule(slug, { scope: "truyen", kind: "thay", pattern: rule.pattern, replacement: value }), "Đã ghi đè.")) setEditing(false);
            }}
          >
            Lưu
          </button>
          <button type="button" className="ghost" onClick={() => setEditing(false)}>Huỷ</button>
        </>
      ) : (
        <>
          {rule.kind === "thay" && (
            <button type="button" className="link" disabled={busy} onClick={() => (setValue(rule.replacement), setEditing(true))}>Ghi đè</button>
          )}
          <button type="button" className="link" disabled={busy} onClick={() => void run(() => api.setRuleOff(slug, { kind: rule.kind, pattern: rule.pattern, off: true }))}>Tắt</button>
        </>
      )}
    </li>
  );
}
