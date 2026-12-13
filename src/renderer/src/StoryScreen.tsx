import { ArrowLeft, FolderOpen, GripVertical, Gauge, Link, Mic, Pencil, Plus, RotateCw, Trash2, Upload, Wand2 } from "lucide-react";
import { useRef, useState } from "react";
import { api, errorText, useLive, useProviderLabels } from "./api";
import { StoryDialog } from "./StoryDialog";
import { Empty, Modal, Pill, skippedText, Thumb, useCloseGuard, useUi } from "./ui";
import { voiceCacheBadge, closeMessage, jobBadge, storyStats, chapterBadge, voiceLabel, rangeJobPreview, rangeToggle } from "./view";

type Chapter = Awaited<ReturnType<typeof api.story>>["chapterList"][number];

function ChapterEditor({ chapter, onClose }: { chapter: Chapter; onClose: () => void }) {
  const { notify } = useUi();
  const [title, setTitle] = useState(chapter.title);
  const [text, setText] = useState<string>();
  const { data } = useLive(() => api.chapterText(chapter.id), [chapter.id]);
  const body = text ?? data?.text ?? "";
  const guard = useCloseGuard(title !== chapter.title || (text !== undefined && text !== data?.text), closeMessage("chapter"));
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
    <Modal title={`Sửa chương ${chapter.position}`} onClose={() => guard(onClose)} wide>
      <label className="field"><span>Tiêu đề</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field col"><span>Nội dung</span><textarea rows={14} value={body} onChange={(e) => setText(e.target.value)} /></label>
      <div className="actions">
        <button onClick={upload}><Upload size={14} />Upload lại file…</button>
        <span className="grow" />
        <button className="ghost" onClick={() => guard(onClose)}>Huỷ</button>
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
  const labels = useProviderLabels();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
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
  const rangeJob = (from: number, to: number) =>
    guard(async () => {
      const r = await api.createRangeJob(slug, from, to);
      const parts = [`Đã tạo job #${r.jobId} với ${r.chapters.length} chương (chương ${from}–${to}).`];
      if (r.alreadyDone > 0) parts.push(`Bỏ qua ${r.alreadyDone} chương đã có audio.`);
      if (r.skipped.length) parts.push(skippedText(r.skipped));
      notify(parts.join(" "), r.skipped.length ? "warn" : "ok");
      openJob(r.jobId);
    });
  const move = (id: number, to: number) => guard(async () => (await api.moveChapter(id, to), reload()));
  const remove = (c: Chapter) =>
    guard(async () => {
      const msg = `Xoá chương ${c.position}: ${c.title}?` + (c.audioFile ? "\nAudio và phụ đề của chương cũng bị xoá." : "");
      if (await confirm(msg, "Xoá")) {
        await api.deleteChapter(c.id);
        notify("Đã xoá chương.");
      }
    });
  const removeStory = () =>
    guard(async () => {
      if (!s) return;
      const withAudio = s.chapterList.filter((c) => c.audioFile).length;
      if (await confirm(`Xoá truyện “${s.name}”?\nSẽ xoá ${s.chapterList.length} chương và ${withAudio} file audio, cùng thư mục của truyện.`, "Xoá truyện")) {
        await api.deleteStory(slug);
        back();
      }
    });

  if (error) return <main><p className="error">{error}</p><button onClick={back}><ArrowLeft size={15} />Quay lại</button></main>;
  if (!s) return <main />;
  const stats = storyStats(s.chapterList);
  const order = s.chapterList.map((c) => c.id);
  const range = rangeJobPreview(s.chapterList, rangeFrom, rangeTo);
  const toggle = (id: number, shift: boolean) => {
    if (shift && anchor !== null && order.includes(anchor)) {
      setSelected((cur) => rangeToggle(cur, order, anchor, id));
      return;
    }
    setSelected((cur) => rangeToggle(cur, order, null, id));
    setAnchor(id);
  };

  return (
    <main
      className={dropping ? "dropping" : ""}
      onDragOver={(e) => !editStory && e.dataTransfer.types.includes("Files") && (e.preventDefault(), setDropping(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        if (editStory || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDropping(false);
        const paths = [...e.dataTransfer.files].filter((f) => /\.txt$/i.test(f.name)).map((f) => window.n2a.pathForFile(f));
        if (paths.length) void addFiles(paths);
        else notify("Chỉ thêm được file .txt.", "warn");
      }}
    >
      <section className="story-head">
        <div className="story-head-thumb"><Thumb slug={s.slug} rev={s.thumbnailRev} /></div>
        <div className="story-head-body">
          <div className="story-head-title">
            <button className="icon ghost" onClick={back} aria-label="Quay lại thư viện"><ArrowLeft size={18} /></button>
            <h1>{s.name}</h1>
          </div>
          <div className="chips">
            <span className="chip"><Mic size={13} />Giọng: {voiceLabel(s.effectiveProvider, s.effectiveVoice, labels)}{s.voice === null ? " (mặc định)" : ""}</span>
            <span className="chip"><Gauge size={13} />Tốc độ {s.effectiveRate}{s.rate === null ? " (mặc định)" : ""}</span>
            {s.sourceUrl && <span className="chip chip-url" title={s.sourceUrl}><Link size={13} /><span>{s.sourceUrl}</span></span>}
          </div>
          <div className="story-head-actions">
            <button className="primary" onClick={() => void guard(() => api.openStoryFolder(slug))}><FolderOpen size={15} />Mở thư mục audio</button>
            <button onClick={() => setEditStory(true)}><Pencil size={15} />Sửa truyện</button>
            <button className="ghost danger" onClick={removeStory}><Trash2 size={15} />Xoá</button>
          </div>
          <div className="story-stats muted">
            <span>{s.chapterList.filter((c) => c.state === "co-audio").length}/{s.chapterList.length} có audio</span>
            {stats.outdated > 0 && <span className="warn-text">{stats.outdated} lệch</span>}
            {stats.failed > 0 && <span className="error">{stats.failed} lỗi</span>}
          </div>
        </div>
      </section>
      <div className="toolbar">
        <button onClick={() => job(() => api.createMissingJob(slug))}><Wand2 size={15} />Tạo audio chương chưa có</button>
        <span className="range-box">
          <label>Từ chương <input type="number" min={1} max={s.chapterList.length} value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} /></label>
          <label>đến <input type="number" min={1} max={s.chapterList.length} value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} /></label>
          <button disabled={!range.ok || range.todo === 0} onClick={() => void rangeJob(Number(rangeFrom), Number(rangeTo))}>
            Tạo audio ({range.ok ? range.todo : 0} chương){range.ok && range.done > 0 ? ` (bỏ qua ${range.done} đã có)` : ""}
          </button>
        </span>
        <button disabled={selected.size === 0} onClick={() => job(() => api.createJob(slug, [...selected]))}>Tạo job từ chương đã chọn ({selected.size})</button>
        <span className="grow" />
        <button className="primary" onClick={pick}><Plus size={15} />Thêm chương .txt</button>
      </div>
      {s.chapterList.length === 0 && <Empty>Chưa có chương. Bấm “Thêm chương .txt” hoặc thả file .txt vào đây.</Empty>}
      <ol className="chapters surface">
        {s.chapterList.map((c, i) => {
          const jb = jobBadge(c.job);
          return (
            <li
              key={c.id}
              className={`${overId === c.id ? "over" : ""}${selected.has(c.id) ? " sel" : ""}`}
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
              <input type="checkbox" checked={selected.has(c.id)} onChange={(e) => toggle(c.id, (e.nativeEvent as MouseEvent).shiftKey === true)} aria-label={`Chọn chương ${c.position}`} />
              <button
                className="handle ghost icon"
                aria-label={`Đổi thứ tự chương ${c.position}: dùng phím mũi tên lên/xuống`}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" && i > 0) (e.preventDefault(), void move(c.id, c.position - 1));
                  if (e.key === "ArrowDown" && i < s.chapterList.length - 1) (e.preventDefault(), void move(c.id, c.position + 1));
                }}
              ><GripVertical size={16} /></button>
              <span className="pos">{c.position}</span>
              <button className="link title" title={c.title} onClick={() => setEditing(c)}>{c.title}</button>
              <span className="chapter-meta">
                <Pill className={`state ${c.state}`} badge={chapterBadge(c)} />
                <Pill badge={voiceCacheBadge(c, Date.now())} />
                {jb && (
                  <button className={`link jobstate ${c.job!.status}`} onClick={() => openJob(c.job!.jobId)}>
                    <Pill badge={jb} />
                  </button>
                )}
                {(c.state === "lech" || c.state === "mat-file") && <button className="link" onClick={() => job(() => api.createJob(slug, [c.id]))}><RotateCw size={13} />Tạo lại</button>}
              </span>
              <button className="icon ghost danger" onClick={() => remove(c)} aria-label={`Xoá chương ${c.position}`}><Trash2 size={15} /></button>
            </li>
          );
        })}
      </ol>
      <p className="muted hint">
        <span><GripVertical size={13} /> Kéo để đổi thứ tự (hoặc chọn rồi dùng phím ↑ ↓)</span>
        <span><Upload size={13} /> thả file .txt vào để thêm chương</span>
      </p>
      {editing && <ChapterEditor chapter={editing} onClose={() => (setEditing(null), reload())} />}
      {editStory && <StoryDialog story={s} onClose={() => (setEditStory(false), reload())} />}
    </main>
  );
}
