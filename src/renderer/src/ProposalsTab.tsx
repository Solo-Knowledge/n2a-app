import { useEffect, useRef, useState } from "react";
import { api, errorText, useLive } from "./api";
import { Empty, useUi } from "./ui";
import { type ProposalDraft, addedNote, mergeDrafts, proposalPlaces, providerIssueNote, sendQuestion } from "./view";

// The "AI đề xuất" tab of the "Làm sạch" dialog (spec 2026-12-30-ai-de-xuat-quy-tac). The run and the drafts live in
// `useProposals`, called by CleanDialog, so changing tab never stops a run nor drops what the user typed.

type Data = Awaited<ReturnType<typeof api.textProposals>>;
type Item = Data["pending"][number];
type Phase = { kind: "idle" } | { kind: "scan" } | { kind: "ask" } | { kind: "call"; n: number; of: number } | { kind: "cancel" };
/** One click of "Tìm đề xuất": one request id for its scan and all its calls. */
type Run = { id: string; cancelled: boolean };

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
const ACTION_NAME = { doc: "Cách đọc", sua: "Sửa chữ", cat: "Cắt" } as const;

export type Proposals = ReturnType<typeof useProposals>;

export function useProposals(slug: string) {
  const { notify, confirm } = useUi();
  const { data, error, reload } = useLive(() => api.textProposals(slug), [slug], { keep: true });
  const [drafts, setDrafts] = useState<Record<string, ProposalDraft>>({});
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  // After a finished run: how many phrases are still waiting for a later run; null = not known.
  const [left, setLeft] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // The run in flight. Cleared only when its last call has settled, so a new run never re-scans while a call of the
  // old one could still be saved (its batch would be sent again).
  const current = useRef<Run | null>(null);
  // A double click must not add, skip or reset twice.
  const acting = useRef(false);

  useEffect(() => {
    if (data) setDrafts((d) => mergeDrafts(d, data.pending));
  }, [data]);

  // Closing the dialog cancels the run; a late answer is then dropped without a word.
  useEffect(
    () => () => {
      const r = current.current;
      if (r) {
        r.cancelled = true;
        void api.cancelAi(r.id).catch(() => {});
      }
    },
    [],
  );

  const draftOf = (p: Item): ProposalDraft => drafts[p.key] ?? { value: p.value, on: p.preselect };
  const setDraft = (p: Item, patch: Partial<ProposalDraft>) => {
    setDrafts((d) => ({ ...d, [p.key]: { ...(d[p.key] ?? { value: p.value, on: p.preselect }), ...patch } }));
    if (failed?.key === p.key) setFailed(null);
  };
  const pending = data?.pending ?? [];
  const chosen = pending.filter((p) => draftOf(p).on);
  /** Text typed into a box and not added yet: closing asks first. */
  const dirty = pending.some((p) => drafts[p.key] !== undefined && drafts[p.key]!.value !== p.value);
  const running = phase.kind !== "idle";

  const find = async () => {
    if (current.current || acting.current) return;
    const run: Run = { id: newId(), cancelled: false };
    current.current = run;
    setLeft(null);
    setPhase({ kind: "scan" });
    try {
      const prep = await api.prepareProposals(slug, run.id);
      if (run.cancelled) return;
      if (prep.phrases === 0) {
        notify("Không tìm thấy cụm nào cần xét.");
        return;
      }
      setPhase({ kind: "ask" });
      const ok = await confirm(sendQuestion({ phrases: prep.phrases, calls: prep.calls, provider: data?.provider ?? "provider văn bản" }), "Gửi");
      if (run.cancelled || !ok) return;
      for (let n = 1; n <= prep.calls; n++) {
        setPhase({ kind: "call", n, of: prep.calls });
        const r = await api.proposeNext(slug, run.id);
        if (run.cancelled) return;
        reload();
        if (r.callsLeft === 0) break;
      }
      setLeft(prep.remaining);
    } catch (e) {
      // What the finished calls answered is already saved; only this call is lost.
      if (!run.cancelled) notify(errorText(e), "error");
    } finally {
      current.current = null;
      setPhase({ kind: "idle" });
      reload();
    }
  };

  const cancel = () => {
    const r = current.current;
    if (!r || r.cancelled) return;
    r.cancelled = true;
    setPhase({ kind: "cancel" });
    void api.cancelAi(r.id).catch(() => {});
  };

  const act = async (fn: () => Promise<void>) => {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      acting.current = false;
      setBusy(false);
      reload();
    }
  };

  const add = () =>
    act(async () => {
      const items = chosen.map((p) => ({ key: p.key, value: p.action === "cat" ? "" : draftOf(p).value }));
      if (items.length === 0) return;
      const r = await api.addProposals(slug, items);
      if (r.failed) {
        const p = pending.find((x) => x.key === r.failed!.key);
        setFailed(r.failed);
        notify(p ? `Chưa thêm quy tắc nào: “${p.phrase}”: ${r.failed.message}` : `Chưa thêm quy tắc nào: ${r.failed.message}`, "error");
        return;
      }
      setFailed(null);
      notify(addedNote(items.length, r.added));
    });

  const dismiss = () =>
    act(async () => {
      const keys = chosen.map((p) => p.key);
      if (keys.length === 0) return;
      await api.dismissProposals(slug, keys);
      notify(`Đã bỏ qua ${keys.length} mục.`);
    });

  const reset = () =>
    act(async () => {
      if (!data || current.current) return;
      const n = data.kept + data.dismissed;
      if (!(await confirm(`Xét lại từ đầu? ${n} cụm đã giữ nguyên hoặc đã bỏ qua sẽ được gửi lại cho AI ở lần tìm sau.`, "Xét lại"))) return;
      await api.resetProposals(slug);
      setLeft(null);
    });

  const pickAll = (on: boolean) => setDrafts((d) => Object.fromEntries(pending.map((p) => [p.key, { ...(d[p.key] ?? { value: p.value, on: p.preselect }), on }])));

  return { data, error, drafts, draftOf, setDraft, chosen, dirty, phase, running, left, failed, busy, find, cancel, add, dismiss, reset, pickAll };
}

/** The list and the buttons; the state is `useProposals` (held by CleanDialog). */
export function ProposalsTab({ p, openProviders }: { p: Proposals; openProviders: () => void }) {
  const { data, error, phase, running, busy, chosen, draftOf, setDraft, failed } = p;
  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Đang tải…</p>;
  const reviewed = data.pending.length + data.kept + data.dismissed;
  const emptyValue = chosen.some((x) => x.action !== "cat" && draftOf(x).value.trim() === "");
  const allOn = data.pending.length > 0 && chosen.length === data.pending.length;
  return (
    <div className="ai-tab">
      {error && <p className="error">{error}</p>}
      <div className="ai-bar">
        <span className="grow muted">
          {reviewed > 0 ? `Đã xét ${reviewed} cụm` : "Chưa xét cụm nào"}
        </span>
        {data.kept + data.dismissed > 0 && (
          <button type="button" className="ghost" disabled={busy || running} onClick={() => void p.reset()}>Xét lại từ đầu</button>
        )}
        {data.provider === null ? null : running ? (
          <button type="button" disabled={phase.kind === "cancel" || phase.kind === "ask"} onClick={p.cancel}>Huỷ</button>
        ) : (
          <button type="button" className="primary" disabled={busy} onClick={() => void p.find()}>Tìm đề xuất</button>
        )}
      </div>
      {data.providerIssue !== null && (
        <div className="ai-bar">
          <span className="grow">{providerIssueNote(data.providerIssue)}</span>
          <button type="button" onClick={openProviders}>Mở Cài đặt</button>
        </div>
      )}
      {running && (
        <p className="muted" role="status">
          {phase.kind === "scan" ? "Đang quét các chương…" : phase.kind === "call" ? `Đang hỏi AI, lượt ${phase.n}/${phase.of}…` : phase.kind === "cancel" ? "Đang huỷ…" : "Chờ xác nhận…"}
        </p>
      )}
      {!running && p.left !== null && p.left > 0 && <p className="muted">Còn {p.left} cụm chưa xét, bấm Tìm đề xuất để xét tiếp.</p>}
      <p className="muted field-note">Phụ đề .srt cũng ghi theo chữ đã thay.</p>
      {data.pending.length === 0 ? (
        <Empty>Chưa có đề xuất nào chờ duyệt.</Empty>
      ) : (
        <>
          <ul className="ai-list">
            {data.pending.map((x) => {
              const d = draftOf(x);
              const bad = failed?.key === x.key;
              return (
                <li key={x.key} className={`ai-item${bad ? " bad" : ""}`}>
                  <input type="checkbox" checked={d.on} aria-label={`Chọn “${x.phrase}”`} onChange={(e) => setDraft(x, { on: e.target.checked })} />
                  <span className="ai-kind">{ACTION_NAME[x.action]}</span>
                  <div className="ai-body">
                    <div className="ai-line">
                      <span className="ai-phrase">“{x.phrase}”</span>
                      {x.action !== "cat" && (
                        <>
                          <span className="muted">→</span>
                          <input
                            className="ai-value"
                            value={d.value}
                            aria-label={`Chữ thay cho “${x.phrase}”`}
                            onChange={(e) => setDraft(x, { value: e.target.value, on: true })}
                          />
                        </>
                      )}
                      <span className="grow" />
                      <span className="muted ai-places">
                        {proposalPlaces(x)}
                        {!x.sure && " · AI không chắc"}
                      </span>
                    </div>
                    {x.action !== "cat" && x.snippets[0] && <p className="clean-snippet muted">{x.snippets[0]}</p>}
                    {bad && <p className="error">{failed!.message}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="actions">
            <button type="button" className="ghost" onClick={() => p.pickAll(!allOn)}>{allOn ? "Bỏ chọn hết" : "Chọn hết"}</button>
            <span className="grow" />
            <button type="button" disabled={busy || chosen.length === 0} onClick={() => void p.dismiss()}>Bỏ qua mục đã chọn</button>
            <button type="button" className="primary" disabled={busy || chosen.length === 0 || emptyValue} onClick={() => void p.add()}>
              Thêm {chosen.length} quy tắc
            </button>
          </div>
        </>
      )}
    </div>
  );
}
