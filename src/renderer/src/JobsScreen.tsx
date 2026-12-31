import { ArrowUpToLine, ListRestart, Pause, Play, RotateCw, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText, useLive } from "./api";
import { FilterTabs, PageHead, Pager, SegmentBar, StatusDot } from "./kit";
import { Empty, fmtClock, fmtTime, ITEM_STATUS, JOB_STATUS, Progress, useUi } from "./ui";
import { type DotTone, jobCounts, sourceWorkText, waitNote, storiesLabel, skippedText, formatDuration, videoProgressLabel } from "./view";

type JobFilter = "active" | "done" | "failed" | "all";
type ItemFilter = "all" | "failed" | "open";
const PER_PAGE = 50;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const JOB_DOT: Record<string, DotTone> = { cho: "none", "dang-chay": "run", "tam-dung": "warn", xong: "ok", "xong-co-loi": "err", "da-huy": "none" };
const ITEM_DOT: Record<string, DotTone> = { cho: "none", "dang-lam": "run", xong: "ok", loi: "err", "bo-qua": "warn" };

const JobStatus = ({ status }: { status: string }) => <StatusDot tone={JOB_DOT[status] ?? "none"}>{cap(JOB_STATUS[status] ?? status)}</StatusDot>;

function JobDetail({ id, close, open }: { id: number; close: () => void; open: (id: number) => void }) {
  const { notify, confirm } = useUi();
  const [view, setView] = useState<{ filter: ItemFilter; page: number }>({ filter: "all", page: 1 });
  const { data: j, error, reload } = useLive(() => api.jobItems(id, view.filter, view.page, PER_PAGE), [id, view.filter, view.page], { keep: true });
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
  const from = j.total === 0 ? 0 : (j.page - 1) * j.size + 1;
  const many = j.stories.length > 1;
  const v = j.video;
  // A video job ended `xong` with a text in its error field when its story was deleted: that is a note, not a failure.
  const videoNote = v?.error && j.status === "xong" ? v.error : null;
  const videoError = v?.error && j.status !== "xong" ? v.error : null;
  return (
    <section className="surface job-detail" aria-label={`Job #${j.id}`}>
      <div className="job-detail-head">
        <h2>Job #{j.id}</h2>
        <JobStatus status={j.status} />
        <span className="grow" />
        {finished && !(v && j.status === "xong") && <button className="sm" onClick={() => act(() => api.retryJob(id), "Đã đưa job vào hàng chờ chạy lại.")}><RotateCw size={14} />Chạy lại job</button>}
        {finished && !v && j.counts.failed > 0 && (
          <button className="sm" onClick={() => act(() => api.retryFailed(id), "Đã tạo job từ chương lỗi.", (r) => open(r.jobId))}><ListRestart size={14} />Tạo job từ chương lỗi</button>
        )}
        {j.status === "cho" && <button className="sm" onClick={() => act(() => api.topJob(id), "Đã đưa lên đầu hàng chờ.")}><ArrowUpToLine size={14} />Đưa lên đầu</button>}
        {!finished && (
          <button className="sm danger" onClick={async () => (await confirm(`Huỷ job #${id}?`, "Huỷ job")) && void act(() => api.cancelJob(id), "Đã huỷ job.")}><X size={14} />Huỷ</button>
        )}
        {finished && (
          <button className="sm danger" onClick={async () => (await confirm(`Xoá job #${id} khỏi lịch sử?`, "Xoá")) && void act(() => api.deleteJob(id), "Đã xoá job.", close)}><Trash2 size={14} />Xoá</button>
        )}
      </div>
      <p className="muted">
        {storiesLabel(j.stories)} · {j.scope} · {j.kind === "auto" ? "tạo tự động" : "tạo tay"} lúc {fmtTime(j.createdAt)}
        {finished ? ` · kết thúc ${fmtTime(j.finishedAt)}` : ""}
      </p>
      {v ? (
        <div className="form">
          {j.status === "dang-chay" && (
            <span className="job-item-progress">
              <Progress ratio={v.totalMs > 0 ? v.progressMs / v.totalMs : 0} />
              {videoProgressLabel(v.progressMs, v.totalMs)}
            </span>
          )}
          {j.status !== "dang-chay" && <span className="muted">{v.chapters} chương · {formatDuration(v.totalMs / 1000)}</span>}
          <div className="set-row">
            <span className="muted">Hình</span>
            <span className="grow">{v.mix.videos.map((a, i) => `${i + 1}. ${a.name ?? "(đã xoá)"}`).join("  ") || "—"}</span>
          </div>
          <div className="set-row">
            <span className="muted">Nền</span>
            <span className="grow">{v.mix.sounds.map((a, i) => `${i + 1}. ${a.name ?? "(đã xoá)"}`).join("  ") || "—"}</span>
          </div>
          <div className="set-row">
            <span className="muted">Âm lượng</span>
            <span className="grow">Giọng đọc {v.mix.voice ?? "—"}% · Âm thanh nền {v.mix.sound ?? "—"}% · Tiếng video {v.mix.original ?? "—"}%</span>
          </div>
          {v.file && (
            <div className="set-row">
              <span className="muted">File</span>
              <span className="grow">{v.file}.mp4</span>
            </div>
          )}
          {videoNote && <p className="muted">Ghi chú: {videoNote}</p>}
          {videoError && <p className="error">Lỗi: {videoError}</p>}
        </div>
      ) : (
      <>
      <SegmentBar
        parts={[
          { value: j.byStatus.xong ?? 0, tone: "ok", label: "Xong" },
          { value: j.byStatus["dang-lam"] ?? 0, tone: "run", label: "Đang làm" },
          { value: j.byStatus.cho ?? 0, tone: "lock", label: "Chờ" },
          { value: j.byStatus.loi ?? 0, tone: "err", label: "Lỗi" },
          { value: j.byStatus["bo-qua"] ?? 0, tone: "warn", label: "Bỏ qua" },
        ]}
      />
      <FilterTabs
        value={view.filter}
        options={[
          { id: "all", label: "Tất cả", count: j.counts.all },
          { id: "failed", label: "Lỗi", count: j.counts.failed },
          { id: "open", label: "Chưa xong", count: j.counts.open },
        ]}
        onChange={(filter) => setView({ filter, page: 1 })}
      />
      <div>
        <ul className="rows job-items">
          {j.items.map((i, n) => (
            <li key={`${i.chapterId}-${from + n}`}>
              <span className="pos">{i.position ?? ""}</span>
              <div className="job-item-title">
                <strong>{i.title ?? "(đã xoá)"}</strong>
                {many && <span className="muted">{j.stories.find((s) => s.slug === i.story)?.name ?? "—"}</span>}
              </div>
              <span className="job-item-progress">
                {i.progress && (
                  <>
                    <Progress ratio={i.progress.total > 0 ? i.progress.done / i.progress.total : 0} />
                    đoạn {i.progress.done}/{i.progress.total}
                  </>
                )}
                <StatusDot tone={ITEM_DOT[i.status] ?? "none"}>{cap(ITEM_STATUS[i.status] ?? i.status)}</StatusDot>
              </span>
              <span>
                {finished && i.chapterId !== null && (i.status === "loi" || i.status === "bo-qua") && (
                  <button className="sm" onClick={() => act(() => api.retryChapter(id, i.chapterId!), "Đã đưa chương vào hàng chờ chạy lại.")}>Chạy lại chương</button>
                )}
              </span>
              {(i.error ?? i.note) && <span className="error job-item-note">{i.error ?? i.note}</span>}
            </li>
          ))}
        </ul>
        <Pager page={j.page} pages={j.pages} total={j.total} from={from} to={from === 0 ? 0 : from + j.items.length - 1} onPage={(page) => setView({ filter: view.filter, page })} />
      </div>
      </>
      )}
    </section>
  );
}

/** Stories whose text is being downloaded from a source (phase 6a), above the audio jobs. */
function Downloads({ openStory }: { openStory: (slug: string) => void }) {
  const { data } = useLive(() => api.downloadsStatus(), []);
  if (!data || data.length === 0) return null;
  return (
    <section aria-label="Tải chương">
      <h2 className="section-title">Đang tải chương từ nguồn</h2>
      <ul className="rows">
        {data.map((d) => (
          <li key={d.slug}>
            <button className="download-row" onClick={() => openStory(d.slug)}>
              <strong>{d.name}</strong>
              <span className="muted">{sourceWorkText(d) ? `· ${sourceWorkText(d)}` : (d.phase === "toc" ? `Đang tải mục lục${d.pages ? ` ${d.page ?? 0}/${d.pages}` : ""}` : "Đang tải chương")}{d.wait ? ` · ${waitNote(d.wait, fmtClock)}` : ""}</span>
              <span className="grow" />
              <span className="muted">
                {d.counts.fetched}/{d.counts.total} đã tải
                {d.counts.locked > 0 ? ` · ${d.counts.locked} bị khoá` : ""}
              </span>
              {d.counts.failed > 0 && <StatusDot tone="err">{d.counts.failed} lỗi</StatusDot>}
              <Progress ratio={d.counts.total > 0 ? (d.counts.total - d.counts.pending) / d.counts.total : 0} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function JobsScreen({ selected, select, openStory }: { selected: number | null; select: (id: number | null) => void; openStory: (slug: string) => void }) {
  const { notify } = useUi();
  const [filter, setFilter] = useState<JobFilter>("active");
  const [pages, setPages] = useState(1);
  // Every page asked for so far is reloaded together, so the list stays whole while jobs move.
  const { data, error } = useLive(
    async () => {
      const got = await Promise.all(Array.from({ length: pages }, (_, i) => api.jobPage(filter, i * PER_PAGE)));
      return { ...got[0]!, jobs: got.flatMap((g) => g.jobs), hasMore: got[got.length - 1]!.hasMore, filter };
    },
    [filter, pages],
    { keep: true },
  );
  const { data: queue } = useLive(() => api.queueStatus(), []);
  // Nothing is waiting when the screen opens: show everything instead of an empty "Đang hoạt động".
  const chosen = useRef(false);
  useEffect(() => {
    if (!data || chosen.current) return;
    chosen.current = true;
    if (data.filter === "active" && data.filterCounts.active === 0) setFilter("all");
  }, [data]);
  const act = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));
  const running = data?.runningJob;
  const active = data?.active;
  const counts = data?.filterCounts;
  const state: { tone: DotTone; text: string } = queue?.paused
    ? { tone: "warn", text: "Đang tạm dừng" }
    : running
      ? { tone: "run", text: "Đang chạy" }
      : { tone: "none", text: counts?.active ? "Đang chờ" : "Hàng chờ trống" };

  return (
    <main className="jobs-screen">
      <PageHead
        title="Job"
        actions={
          queue && (
            <>
              <StatusDot tone={state.tone}>{state.text}</StatusDot>
              {queue.paused ? (
                <button onClick={() => void act(() => api.resumeQueue())}><Play size={14} />Tiếp tục hàng chờ</button>
              ) : (
                <button onClick={() => void act(() => api.pauseQueue())}><Pause size={14} />Tạm dừng hàng chờ</button>
              )}
            </>
          )
        }
        sub={
          running
            ? running.video
              ? `Job #${running.id} · ${storiesLabel(running.stories)} · video ${videoProgressLabel(running.video.progressMs, running.video.totalMs)}`
              : `Job #${running.id} · ${storiesLabel(running.stories)} · chương ${Math.min(jobCounts(running).done + 1, jobCounts(running).total)}/${jobCounts(running).total}`
            : undefined
        }
      >
        {active && active.done + active.running + active.waiting + active.failed > 0 && (
          <SegmentBar
            total={`${counts!.active} job trong hàng chờ`}
            parts={[
              { value: active.done, tone: "ok", label: "Xong" },
              { value: active.running, tone: "run", label: "Đang làm" },
              { value: active.waiting, tone: "lock", label: "Chờ" },
              { value: active.failed, tone: "err", label: "Lỗi" },
            ]}
          />
        )}
      </PageHead>
      {error && <p className="error">{error}</p>}
      <Downloads openStory={openStory} />
      {counts && counts.all === 0 && <Empty>Chưa có job. Thêm chương hoặc bấm “Tạo audio” ở trang truyện để tạo job.</Empty>}
      {data && counts && counts.all > 0 && (
        <>
          <div>
            <FilterTabs
              value={filter}
              options={[
                { id: "active", label: "Đang hoạt động", count: counts.active },
                { id: "done", label: "Xong", count: counts.done },
                { id: "failed", label: "Có lỗi", count: counts.failed },
                { id: "all", label: "Tất cả", count: counts.all },
              ]}
              onChange={(f) => ((chosen.current = true), setFilter(f), setPages(1))}
            />
          </div>
          <div className="jobs-layout">
            <div className="job-list-box">
              {data.jobs.length === 0 && <Empty>Không có job nào trong mục này.</Empty>}
              {data.jobs.length > 0 && (
                <ul className="rows job-list">
                  {data.jobs.map((j) => {
                    const n = jobCounts(j);
                    return (
                      <li key={j.id}>
                        <button className="job-item" aria-current={selected === j.id} onClick={() => select(j.id)}>
                          <span className="job-item-top">
                            <strong>{storiesLabel(j.stories)}</strong>
                            <JobStatus status={j.status} />
                          </span>
                          <span className="job-item-sub">
                            <span>#{j.id}</span>
                            <span>{j.scope}</span>
                            <span className="grow" />
                            <span>
                              {j.video
                                ? `${j.status === "dang-chay" ? videoProgressLabel(j.video.progressMs, j.video.totalMs) : `${j.video.chapters} chương`}${j.status === "xong-co-loi" ? " · lỗi" : ""}`
                                : `${n.done}/${n.total}${n.failed > 0 ? ` · ${n.failed} lỗi` : ""}`}
                              {" · "}{fmtTime(j.finishedAt ?? j.createdAt)}
                            </span>
                          </span>
                          {j.status === "dang-chay" && <Progress ratio={j.video ? (j.video.totalMs > 0 ? j.video.progressMs / j.video.totalMs : 0) : n.ratio} />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {data.hasMore && <button onClick={() => setPages(pages + 1)}>Xem thêm</button>}
            </div>
            {selected !== null ? <JobDetail key={selected} id={selected} close={() => select(null)} open={select} /> : <section className="surface"><Empty>Chọn một job để xem chi tiết.</Empty></section>}
          </div>
        </>
      )}
    </main>
  );
}
