import { useRef, useState } from "react";
import { api, errorText, useLive } from "./api";
import { usePlayer } from "./Player";
import { StoryDialog } from "./StoryDialog";
import { Empty, Modal, REASON, skippedText, Thumb, useUi } from "./ui";

type Chapter = Awaited<ReturnType<typeof api.story>>["chapterList"][number];

function videoLabel(c: Chapter): string {
  const notes = c.notes.length ? ` (${c.notes.join(", ")})` : "";
  if (c.state === "co-video") return `✓ có video${notes}`;
  if (c.state === "lech") return `⚠ lệch: ${c.reasons.map((r) => REASON[r]).join(", ")}${notes}`;
  if (c.state === "mat-file") return `⚠ mất file video${notes}`;
  return `chưa có video${notes}`;
}

function ChapterEditor({ chapter, onClose }: { chapter: Chapter; onClose: () => void }) {
  const { notify } = useUi();
  const [title, setTitle] = useState(chapter.title);
  const [text, setText] = useState<string>();
  const { data } = useLive(() => api.chapterText(chapter.id), [chapter.id]);
  const body = text ?? data?.text ?? "";
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      notify(ok);
      onClose();
    } catch (e) {
      notify(errorText(e), "error");
    }
  };
  const upload = async () => {
    const [p] = (await api.pickTextFiles()) ?? [];
    if (p) await run(() => api.updateChapterFile(chapter.id, p), "Đã cập nhật nội dung từ file.");
  };
  return (
    <Modal title={`Sửa chương ${chapter.position}`} onClose={onClose} wide>
      <label className="field"><span>Tiêu đề</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field col"><span>Nội dung</span><textarea rows={14} value={body} onChange={(e) => setText(e.target.value)} /></label>
      <div className="actions">
        <button onClick={upload}>Upload lại file…</button>
        <span className="grow" />
        <button onClick={onClose}>Huỷ</button>
        <button
          className="primary"
          onClick={() =>
            run(async () => {
              if (title.trim() !== chapter.title) await api.setChapterTitle(chapter.id, title);
              if (text !== undefined && text !== data?.text) await api.updateChapterText(chapter.id, text);
            }, "Đã lưu chương.")
          }
        >Lưu</button>
      </div>
    </Modal>
  );
}

export function StoryScreen({ slug, back, openJob }: { slug: string; back: () => void; openJob: (id: number) => void }) {
  const { notify, confirm } = useUi();
  const { data: s, error, reload } = useLive(() => api.story(slug), [slug]);
  const player = usePlayer();
  const { data: resume } = useLive(() => api.resume(slug), [slug]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Chapter | null>(null);
  const [editStory, setEditStory] = useState(false);
  const [dropping, setDropping] = useState(false);
  const dragId = useRef<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);

  const guard = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));
  const addFiles = (paths: string[]) =>
    guard(async () => {
      const r = await api.addChapters(slug, paths);
      if (r.added.length) notify(`Đã thêm ${r.added.length} chương.`);
      for (const x of r.rejected) notify(`Không thêm được ${x.file}: ${x.error}`, "error");
      reload();
    });
  const pick = async () => {
    const paths = await api.pickTextFiles();
    if (paths?.length) await addFiles(paths);
  };
  const job = (fn: () => Promise<{ jobId: number; chapters: number[]; skipped: { chapterId: number; jobId: number }[] }>) =>
    guard(async () => {
      const r = await fn();
      notify(`Đã tạo job #${r.jobId} với ${r.chapters.length} chương. ${skippedText(r.skipped)}`, r.skipped.length ? "warn" : "ok");
      setSelected(new Set());
      openJob(r.jobId);
    });
  const move = (id: number, to: number) => guard(async () => (await api.moveChapter(id, to), reload()));
  const remove = (c: Chapter) =>
    guard(async () => {
      const msg = `Xoá chương ${c.position}: ${c.title}?` + (c.videoFile ? "\nVideo và phụ đề của chương cũng bị xoá." : "");
      if (await confirm(msg, "Xoá")) {
        await api.deleteChapter(c.id);
        notify("Đã xoá chương.");
      }
    });
  const removeStory = () =>
    guard(async () => {
      if (!s) return;
      const withVideo = s.chapterList.filter((c) => c.videoFile).length;
      if (await confirm(`Xoá truyện “${s.name}”?\nSẽ xoá ${s.chapterList.length} chương và ${withVideo} video, cùng thư mục của truyện.`, "Xoá truyện")) {
        await api.deleteStory(slug);
        back();
      }
    });

  if (error) return <main><p className="error">{error}</p><button onClick={back}>← Quay lại</button></main>;
  if (!s) return <main />;
  const toggle = (id: number) => setSelected((cur) => (new Set(cur.has(id) ? [...cur].filter((x) => x !== id) : [...cur, id])));

  return (
    <main
      className={dropping ? "dropping" : ""}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && (e.preventDefault(), setDropping(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDropping(false);
        const paths = [...e.dataTransfer.files].filter((f) => /\.txt$/i.test(f.name)).map((f) => window.n2a.pathForFile(f));
        if (paths.length) void addFiles(paths);
        else notify("Chỉ thêm được file .txt.", "warn");
      }}
    >
      <div className="toolbar">
        <button onClick={back} aria-label="Quay lại thư viện">←</button>
        <h1>{s.name}</h1>
        <span className="grow" />
        {resume && <button className="primary" onClick={() => void player.play(resume.chapterId, resume.seconds)}>Nghe tiếp: Chương {resume.position}{resume.seconds > 0 ? ` (${Math.floor(resume.seconds / 60)}:${String(Math.floor(resume.seconds % 60)).padStart(2, "0")})` : ""}</button>}
        <button onClick={() => setEditStory(true)}>Sửa truyện</button>
        <button className="danger" onClick={removeStory}>Xoá</button>
      </div>
      <div className="storyhead">
        <Thumb slug={s.slug} rev={s.thumbnailRev} className="big" />
        <p>
          Giọng: {s.effectiveVoice}{s.voice === null ? " (mặc định)" : ""} · Tốc độ {s.effectiveRate}{s.rate === null ? " (mặc định)" : ""}
          {s.sourceUrl && <><br /><span className="muted">{s.sourceUrl}</span></>}
        </p>
      </div>
      <div className="toolbar">
        <button onClick={() => job(() => api.createMissingJob(slug))}>Convert chương chưa có video</button>
        <button disabled={selected.size === 0} onClick={() => job(() => api.createJob(slug, [...selected]))}>Tạo job từ chương đã chọn ({selected.size})</button>
        <span className="grow" />
        <button className="primary" onClick={pick}>+ Thêm chương .txt</button>
      </div>
      {s.chapterList.length === 0 && <Empty>Chưa có chương. Bấm “+ Thêm chương .txt” hoặc thả file .txt vào đây.</Empty>}
      <ol className="chapters">
        {s.chapterList.map((c, i) => (
          <li
            key={c.id}
            className={overId === c.id ? "over" : ""}
            draggable
            onDragStart={(e) => {
              dragId.current = c.id;
              e.dataTransfer.setData("application/x-n2a-chapter", String(c.id));
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => dragId.current !== null && (e.preventDefault(), setOverId(c.id))}
            onDrop={(e) => {
              if (dragId.current === null) return;
              e.preventDefault();
              e.stopPropagation();
              const id = dragId.current;
              dragId.current = null;
              setOverId(null);
              if (id !== c.id) void move(id, c.position);
            }}
            onDragEnd={() => ((dragId.current = null), setOverId(null))}
          >
            <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Chọn chương ${c.position}`} />
            <button
              className="handle"
              aria-label={`Đổi thứ tự chương ${c.position}: dùng phím mũi tên lên/xuống`}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" && i > 0) (e.preventDefault(), void move(c.id, c.position - 1));
                if (e.key === "ArrowDown" && i < s.chapterList.length - 1) (e.preventDefault(), void move(c.id, c.position + 1));
              }}
            >≡</button>
            <span className="pos">{c.position}</span>
            <button className="link title" onClick={() => setEditing(c)}>{c.title}</button>
            <span className={`state ${c.state}`}>{videoLabel(c)}</span>
            {c.job && (
              <button className={`link jobstate ${c.job.status}`} onClick={() => openJob(c.job!.jobId)}>
                {c.job.status === "cho" && `… chờ ở job #${c.job.jobId}`}
                {c.job.status === "dang-lam" && `⟳ job #${c.job.jobId} · đoạn ${c.job.done}/${c.job.total}`}
                {c.job.status === "loi" && `✗ lỗi ở job #${c.job.jobId}: ${c.job.error ?? ""}`}
              </button>
            )}
            <span className="grow" />
            {(c.state === "co-video" || c.state === "lech") && <button onClick={() => void player.play(c.id)} aria-label={`Nghe chương ${c.position}`}>▶ Nghe</button>}
            {(c.state === "lech" || c.state === "mat-file") && <button onClick={() => job(() => api.createJob(slug, [c.id]))}>Tạo lại</button>}
            <button onClick={() => remove(c)} aria-label={`Xoá chương ${c.position}`}>🗑</button>
          </li>
        ))}
      </ol>
      <p className="muted">Kéo ≡ để đổi thứ tự (hoặc chọn ≡ rồi dùng phím ↑ ↓) · thả file .txt vào để thêm chương</p>
      {editing && <ChapterEditor chapter={editing} onClose={() => (setEditing(null), reload())} />}
      {editStory && <StoryDialog story={s} onClose={() => (setEditStory(false), reload())} />}
    </main>
  );
}
