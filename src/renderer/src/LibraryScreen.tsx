import { useState } from "react";
import { api, errorText, useLive } from "./api";
import { StoryDialog } from "./StoryDialog";
import { Empty, skippedText, Thumb, useUi } from "./ui";

export function LibraryScreen({ open, openJob }: { open: (slug: string) => void; openJob: (id: number) => void }) {
  const { notify } = useUi();
  const { data, error } = useLive(() => api.overview(), []);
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
  return (
    <main>
      <div className="toolbar">
        <h1>Thư viện</h1>
        <span className="grow" />
        <button onClick={convertAll}>Convert chương chưa có video</button>
        <button className="primary" onClick={() => setAdding(true)}>+ Truyện</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data && data.stories.length === 0 && <Empty>Chưa có truyện. Bấm “+ Truyện” để thêm truyện đầu tiên.</Empty>}
      <ul className="cards">
        {data?.stories.map((s) => (
          <li key={s.slug}>
            <button className="card" onClick={() => open(s.slug)}>
              <Thumb slug={s.slug} rev={s.thumbnailRev} />
              <span className="grow">
                <strong>{s.name}</strong>
                <br />
                <span className="muted">{s.withVideo}/{s.chapters} chương có video</span>
                {s.outdated > 0 && <span className="badge warn"> ⚠ {s.outdated} lệch</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {adding && <StoryDialog onClose={(slug) => (setAdding(false), slug && open(slug))} />}
    </main>
  );
}
