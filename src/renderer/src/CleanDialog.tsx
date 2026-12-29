import { ChevronRight, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorText, useLive } from "./api";
import { FilterTabs } from "./kit";
import { Empty, Modal, useCloseGuard, useUi } from "./ui";
import { cutPattern } from "../../core/text/rules";
import { type FixScope, fixRequest, placesLabel } from "./view";

type View = Awaited<ReturnType<typeof api.cleanView>>;
type Group = View["groups"][number];
type Draft = { value: string; scope: FixScope; place: number };

const groupId = (g: Group) => `${g.kind}:${g.key}`;
const TITLES = { che: "Chữ bị che", hong: "Chữ có thể bị hỏng", rac: "Có thể là watermark" } as const;
const SCOPES: { id: FixScope; label: string }[] = [
  { id: "here", label: "Chỉ chỗ này" },
  { id: "truyen", label: "Cả truyện" },
  { id: "nguon", label: "Cả nguồn" },
];

function firstDraft(g: Group): Draft {
  return {
    value: g.suggestions[0] ?? (g.kind === "rac" ? cutPattern(g.phrase) : ""),
    scope: g.kind === "rac" ? "nguon" : g.kind === "hong" ? "here" : "truyen",
    place: 0,
  };
}

/** The "Làm sạch" dialog: places to look at (tab 1) and the cleaning rules of the three levels (tab 2). */
export function CleanDialog({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const { notify, confirm } = useUi();
  const { data, error, reload } = useLive(() => api.cleanView(slug), [slug], { keep: true });
  const [tab, setTab] = useState<"xem" | "quy-tac">("xem");
  // What the user typed per group; it survives a reload, so a refresh never wipes a group being edited.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  // A group that is gone after a reload keeps no draft, so "dirty" only counts what is still on screen.
  const live = new Set(data?.groups.map(groupId));
  const dirty = data ? Object.keys(drafts).some((k) => live.has(k)) : Object.keys(drafts).length > 0;
  const guard = useCloseGuard(dirty, "Bỏ các chữ đang nhập chưa áp dụng?");
  const close = () => guard(onClose);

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

  const apply = async (g: Group) => {
    const d = draftOf(g);
    const req = fixRequest(g, d.value, d.scope);
    if (req.here) {
      const place = g.places[Math.min(d.place, g.places.length - 1)]!;
      if (await run(() => api.fixIssueHere({ chapterId: place.chapterId, line: place.line, phrase: place.phrase, replacement: req.replacement }), "Đã sửa chỗ này.")) dropDraft(g);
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
            ]}
          />
          {tab === "xem" ? (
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
            <Rules slug={slug} data={data} busy={busy} run={run} />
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

type RuleList = View["source"]["rules"];

function Rules({ slug, data, busy, run }: { slug: string; data: View; busy: boolean; run: (fn: () => Promise<unknown>, done?: string) => Promise<boolean> }) {
  const { source, story, provider } = data;
  const [seeMasks, setSeeMasks] = useState(false);
  const off = story.off;
  return (
    <div className="clean-rules">
      <section>
        <h3>Nguồn {source.name} <span className="muted">(áp dụng cho {source.stories} truyện)</span></h3>
        {source.builtinCuts > 0 && (
          <label className="check">
            <input type="checkbox" checked={!off.cat} disabled={busy} onChange={(e) => void run(() => api.setRulesOff(slug, { cat: !e.target.checked, che: off.che }))} />
            <span className="grow">Cắt watermark <span className="muted">· mẫu có sẵn</span></span>
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={!off.che} disabled={busy} onChange={(e) => void run(() => api.setRulesOff(slug, { cat: off.cat, che: !e.target.checked }))} />
          <span className="grow">Sửa chữ bị che <span className="muted">· {source.builtinMasks.length} cụm có sẵn</span></span>
          <button type="button" className="link" onClick={() => setSeeMasks(!seeMasks)}>{seeMasks ? "Ẩn" : "Xem"}</button>
        </label>
        {seeMasks && <p className="muted clean-masks">{source.builtinMasks.join(", ")}</p>}
        <RuleBlock slug={slug} scope="nguon" rules={source.rules} count={source.stories} busy={busy} run={run} />
      </section>
      <section>
        <h3>Riêng truyện này</h3>
        <RuleBlock slug={slug} scope="truyen" rules={story.rules} busy={busy} run={run} />
      </section>
      <section>
        <h3>Giọng đọc {provider.name} <span className="muted">(áp dụng cho {provider.stories} truyện)</span></h3>
        <RuleBlock slug={slug} scope="provider" rules={provider.rules} count={provider.stories} busy={busy} run={run} />
      </section>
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

const KIND_LABEL = { cat: "Cắt", che: "Chữ che", thay: "Thay từ" } as const;

function RuleBlock({ slug, scope, rules, count, busy, run }: {
  slug: string;
  scope: "nguon" | "truyen" | "provider";
  rules: RuleList;
  count?: number;
  busy: boolean;
  run: (fn: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const kinds = scope === "provider" ? (["thay"] as const) : (["cat", "che", "thay"] as const);
  const [kind, setKind] = useState<"cat" | "che" | "thay">(kinds[0]);
  const [pattern, setPattern] = useState("");
  const [replacement, setReplacement] = useState("");
  const add = async () => {
    const ok = await run(() => api.addTextRule(slug, { scope, kind, pattern, replacement: kind === "thay" ? replacement : "" }), "Đã thêm quy tắc.");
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
                <span className="muted">{KIND_LABEL[r.kind]}</span> “{r.pattern}”{r.kind === "thay" && <> → “{r.replacement}”</>}
              </span>
              <button type="button" className="ghost danger" aria-label="Xoá quy tắc" disabled={busy} onClick={() => void run(() => api.removeTextRule(r.id))}>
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
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k]}</option>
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
      {count !== undefined && <p className="muted field-note">Áp dụng cho {count} truyện.</p>}
    </>
  );
}
