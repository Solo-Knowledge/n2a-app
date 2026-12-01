import { Library, Plus, Wand2 } from "lucide-react";
import { useState } from "react";
import { api, errorText, useLive } from "./api";
import { StoryDialog } from "./StoryDialog";
import { Empty, Pill, Progress, skippedText, Thumb, useUi } from "./ui";
import { cardFacts } from "./view";

export function LibraryScreen({ open, openJob }: { open: (slug: string) => void; openJob: (id: number) => void }) {
  const { notify } = useUi();
  const { data, error } = useLive(() => api.overview(), []);
  const { data: queue } = useLive(() => api.queueStatus(), []);
  const [adding, setAdding] = useState(false);
  const convertAll = async () => {
    try {
      const r = await api.createMissingJob(undefined);
      notify(`Đã tạo job #${r.jobId} với ${r.chapters.length} chương. ${skippedText(r.skipped)}`, r.skipped.length ? "warn" : "ok");
      openJob(r.jobId);
    } catch (e) {
      notify(errorText(e), "error");
    }
  };
  const runningSlug = queue?.current?.story ?? null;
  return (
    <main>
      <div className="page-head">
        <h1>Thư viện</h1>
        {data && <span className="muted">· {data.stories.length} truyện</span>}
        <span className="grow" />
        <button onClick={convertAll}><Wand2 size={15} />Convert chương chưa có video</button>
        <button className="primary" onClick={() => setAdding(true)}><Plus size={15} />Truyện</button>
      </div>
      {error && <p className="error">{error}</p>}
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
          return (
            <li key={s.slug}>
              <button className="story-card" onClick={() => open(s.slug)}>
                <span className="story-thumb">
                  <Thumb slug={s.slug} rev={s.thumbnailRev} />
                  {f.running ? (
                    <Pill className="story-badge" badge={{ tone: "run", text: "Đang làm" }} />
                  ) : (
                    s.outdated > 0 && <Pill className="story-badge" badge={{ tone: "warn", text: `${s.outdated} lệch` }} />
                  )}
                </span>
                <span className="story-name" title={s.name}>{s.name}</span>
                <span className="story-facts">
                  <span className="muted">{s.withVideo}/{s.chapters} chương có video</span>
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
