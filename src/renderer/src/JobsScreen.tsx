import { ArrowUpToLine, ListRestart, RotateCw, Trash2, X } from "lucide-react";
import { api, errorText, useLive } from "./api";
import { Empty, fmtTime, ITEM_STATUS, JOB_STATUS, Pill, Progress, skippedText, useUi } from "./ui";
import { ITEM_TONE, JOB_TONE, jobCounts, jobsHeadline, nameLookup } from "./view";

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const jobPill = (status: string) => ({ tone: JOB_TONE[status] ?? "none", text: cap(JOB_STATUS[status] ?? status) });

function JobDetail({ id, close, open, nameOf }: { id: number; close: () => void; open: (id: number) => void; nameOf: (slug: string) => string }) {
  const { notify, confirm } = useUi();
  const { data: j, error, reload } = useLive(() => api.job(id), [id]);
  const act = async (fn: () => Promise<any>, ok: string, then?: (r: any) => void) => {
    try {
      const r = await fn();
      const sk = skippedText(r?.skipped ?? []);
      notify(sk ? `${ok} ${sk}` : ok, sk ? "warn" : "ok");
      reload();
      then?.(r);
    } catch (e) {
      notify(errorText(e), "error");
    }
  };
  if (error) return <section className="surface"><p className="error">{error}</p></section>;
  if (!j) return <section className="surface" />;
  const finished = !["cho", "dang-chay", "tam-dung"].includes(j.status);
  const c = (st: string) => j.items.filter((i) => i.status === st).length;
  return (
    <section className="surface job-detail" aria-label={`Job #${j.id}`}>
      <div className="job-detail-head">
        <h2>Job #{j.id}</h2>
        <Pill badge={jobPill(j.status)} />
        <span className="grow" />
        {finished && <button onClick={() => act(() => api.retryJob(id), "Đã đưa job vào hàng chờ chạy lại.")}><RotateCw size={14} />Chạy lại job</button>}
        {finished && j.items.some((i) => i.status === "loi") && (
          <button onClick={() => act(() => api.retryFailed(id), "Đã tạo job từ chương lỗi.", (r) => open(r.jobId))}><ListRestart size={14} />Tạo job từ chương lỗi</button>
        )}
        {j.status === "cho" && <button onClick={() => act(() => api.topJob(id), "Đã đưa lên đầu hàng chờ.")}><ArrowUpToLine size={14} />Đưa lên đầu</button>}
        {!finished && (
          <button className="danger" onClick={async () => (await confirm(`Huỷ job #${id}?`, "Huỷ job")) && void act(() => api.cancelJob(id), "Đã huỷ job.")}><X size={14} />Huỷ</button>
        )}
        {finished && (
          <button className="danger" onClick={async () => (await confirm(`Xoá job #${id} khỏi lịch sử?`, "Xoá")) && void act(() => api.deleteJob(id), "Đã xoá job.", close)}><Trash2 size={14} />Xoá</button>
        )}
      </div>
      <div className="job-summary muted">
        <span>{c("xong")} xong</span>
        <span>{c("dang-lam")} đang làm</span>
        <span>{c("cho")} chờ</span>
        <span>{c("loi")} lỗi</span>
        <span>tạo lúc {fmtTime(j.createdAt)}</span>
        {finished && <span>kết thúc {fmtTime(j.finishedAt)}</span>}
      </div>
      <ul className="job-items">
        {j.items.map((i, n) => (
          <li key={n}>
            <div className="job-item-title">
              <strong>{i.position ?? ""} {i.title ?? "(đã xoá)"}</strong>
              <span className="muted">{i.story ? nameOf(i.story) : "—"}</span>
            </div>
            <Pill badge={{ tone: ITEM_TONE[i.status] ?? "none", text: cap(ITEM_STATUS[i.status] ?? i.status) }} />
            {finished && i.chapterId !== null && (i.status === "loi" || i.status === "bo-qua") && (
              <button className="sm" onClick={() => act(() => api.retryChapter(id, i.chapterId!), "Đã đưa chương vào hàng chờ chạy lại.")}>Chạy lại chương</button>
            )}
            {i.progress && (
              <div className="job-item-progress">
                <Progress ratio={i.progress.total > 0 ? i.progress.done / i.progress.total : 0} />
                <span className="muted">đoạn {i.progress.done}/{i.progress.total}</span>
              </div>
            )}
            {(i.error ?? i.note) && <span className="error job-item-note">{i.error ?? i.note}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Stories whose text is being downloaded from a source (phase 6a), above the audio jobs. */
function DownloadsBlock({ openStory }: { openStory: (slug: string) => void }) {
  const { data } = useLive(() => api.downloadsStatus(), []);
  if (!data || data.length === 0) return null;
  return (
    <section className="surface downloads-block" aria-label="Tải chương">
      <h2>Tải chương</h2>
      <ul>
        {data.map((d) => (
          <li key={d.slug}>
            <button onClick={() => openStory(d.slug)}>
              <strong>{d.name}</strong>
              <span className="muted">
                {d.phase === "toc" ? `Đang tải mục lục${d.pages ? ` ${d.page ?? 0}/${d.pages}` : ""} · ${d.counts.fetched} chương đã tải` : `Đang tải chương: ${d.counts.fetched}/${d.counts.total} đã tải`}
                {d.counts.locked > 0 ? ` · ${d.counts.locked} bị khoá` : ""}
                {d.counts.failed > 0 ? ` · ${d.counts.failed} lỗi` : ""}
              </span>
              <span className="grow" />
              <Progress ratio={d.counts.total > 0 ? (d.counts.total - d.counts.pending) / d.counts.total : 0} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function JobsScreen({ selected, select, openStory }: { selected: number | null; select: (id: number | null) => void; openStory: (slug: string) => void }) {
  const { data: jobs, error } = useLive(() => api.jobs(), []);
  const { data: overview } = useLive(() => api.overview(), []);
  const nameOf = nameLookup(overview?.stories);
  const headline = jobs ? jobsHeadline(jobs) : "";
  return (
    <main>
      <div className="screen-head">
        <h1>Job</h1>
        {headline && <span className="muted">· {headline}</span>}
      </div>
      {error && <p className="error">{error}</p>}
      <DownloadsBlock openStory={openStory} />
      {jobs && jobs.length === 0 && <Empty>Chưa có job. Thêm chương hoặc bấm “Tạo audio chương chưa có” để tạo job.</Empty>}
      {jobs && jobs.length > 0 && (
        <div className="jobs-layout">
          <ul className="job-list">
            {jobs.map((j) => {
              const n = jobCounts(j);
              return (
                <li key={j.id}>
                  <button className="job-item" aria-current={selected === j.id} onClick={() => select(j.id)}>
                    <span className="job-item-top">
                      <strong>#{j.id}</strong>
                      <span className="muted">{j.kind === "auto" ? "tự động" : "tay"}</span>
                      <span className="grow" />
                      <Pill badge={jobPill(j.status)} />
                    </span>
                    <span className="muted job-item-sub">
                      {n.done}/{n.total} xong{n.failed > 0 ? ` · ${n.failed} lỗi` : ""} · {fmtTime(j.finishedAt ?? j.createdAt)}
                    </span>
                    {j.status === "dang-chay" && <Progress ratio={n.ratio} />}
                  </button>
                </li>
              );
            })}
          </ul>
          {selected !== null ? <JobDetail id={selected} close={() => select(null)} open={select} nameOf={nameOf} /> : <section className="surface"><Empty>Chọn một job để xem chi tiết.</Empty></section>}
        </div>
      )}
    </main>
  );
}
