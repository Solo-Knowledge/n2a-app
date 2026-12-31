import { Library, Play, Plus, Wand2 } from "lucide-react";
import { useState } from "react";
import { api, errorText, useLive } from "./api";
import { MenuToggle } from "./menu";
import { StoryDialog } from "./StoryDialog";
import { Empty, fmtClock, Pill, Progress, Thumb, useUi } from "./ui";
import { cardFacts, fetchLine, jobCreatedMessage, skippedText, stopText, stoppedBadge } from "./view";

export function LibraryScreen({ open, openJob }: { open: (slug: string) => void; openJob: (id: number) => void }) {
  const { notify } = useUi();
  const { data, error } = useLive(() => api.overview(), []);
  const { data: queue } = useLive(() => api.queueStatus(), []);
  const [adding, setAdding] = useState(false);
  const convertAll = async () => {
    try {
      const r = await api.createMissingJob(undefined);
      notify(`${jobCreatedMessage(r)} ${skippedText(r.skipped)}`, r.skipped.length ? "warn" : "ok");
      openJob(r.jobId);
    } catch (e) {
      notify(errorText(e), "error");
    }
  };
  const { data: sources } = useLive(() => api.discoverSources(), []);
  const { data: downloads } = useLive(() => api.downloadsStatus(), []);
  const sourceName = (id: string | null) => (id ? (sources?.find((x) => x.id === id)?.name ?? id) : null);
  const downloading = new Set((downloads ?? []).map((d) => d.slug));
  // Sources the background work leaves alone while some daily checks still wait for them.
  const { data: stops } = useLive(() => api.sourceStops(), []);
  const resumeSource = (id: string) => api.resumeSource(id).catch((e) => notify(errorText(e), "error"));
  const runningSlug = queue?.current?.story ?? null;
  return (
    <main>
      <div className="screen-head">
        <MenuToggle />
        <h1>Thư viện</h1>
        {data && <span className="muted">· {data.stories.length} truyện</span>}
        <span className="grow" />
        <button onClick={convertAll}><Wand2 size={15} />Tạo audio chương chưa có</button>
        <button className="primary" onClick={() => setAdding(true)}><Plus size={15} />Truyện</button>
      </div>
      {error && <p className="error">{error}</p>}
      {stops?.some((x) => x.waitingChecks > 0) && (
        <div className="source-stops">
          {stops.filter((x) => x.waitingChecks > 0).map((x) => (
            <div key={x.source} className="fetch-state error" role="alert">
              <p className="source-line grow">{stopText(x, x.name, fmtClock)} · còn {x.waitingChecks} truyện chưa kiểm</p>
              <button className="sm" onClick={() => void resumeSource(x.source)}><Play size={13} />Tiếp tục kiểm tra</button>
            </div>
          ))}
        </div>
      )}
      {data && data.stories.length === 0 && (
        <Empty>
          <Library size={28} aria-hidden="true" />
          <br />
          Chưa có truyện. Bấm “Truyện” để thêm truyện đầu tiên.
        </Empty>
      )}
      <ul className="story-grid">
        {data?.stories.map((s) => {
          const f = cardFacts(s, runningSlug);
          const name = sourceName(s.source);
          const stopped = name ? stoppedBadge(fetchLine(s.fetch, downloads?.find((d) => d.slug === s.slug), name, fmtClock)) : null;
          return (
            <li key={s.slug}>
              <button className="story-card" onClick={() => open(s.slug)}>
                <span className="story-thumb">
                  <Thumb slug={s.slug} rev={s.thumbnailRev} />
                  {s.newChapters > 0 && <Pill className="story-badge new" badge={{ tone: "ok", text: `+${s.newChapters} mới` }} />}
                  {f.running ? (
                    <Pill className="story-badge" badge={{ tone: "run", text: "Đang làm" }} />
                  ) : (
                    s.outdated > 0 && <Pill className="story-badge" badge={{ tone: "warn", text: `${s.outdated} lệch` }} />
                  )}
                </span>
                <span className="story-name" title={s.name}>{s.name}</span>
                {s.source && (
                  <span className="story-facts muted source-tag">
                    {name}
                    {stopped ? <Pill badge={stopped} /> : downloading.has(s.slug) && <Pill badge={{ tone: "run", text: "Đang tải" }} />}
                  </span>
                )}
                <span className="story-facts">
                  <span className="muted">{s.withAudio}/{s.chapters} chương có audio</span>
                  <span className="grow" />
                  {s.outdated > 0 ? <span className="warn-text">{s.outdated} lệch</span> : f.full && <span className="ok-text">Đủ</span>}
                </span>
                <Progress ratio={f.ratio} ok={f.full} />
              </button>
            </li>
          );
        })}
        <li>
          <button className="add-tile" onClick={() => setAdding(true)}><Plus size={22} />Thêm truyện</button>
        </li>
      </ul>
      {adding && <StoryDialog onClose={(slug) => (setAdding(false), slug && open(slug))} />}
    </main>
  );
}
