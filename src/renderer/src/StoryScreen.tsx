import { ArrowLeft, FolderOpen, GripVertical, Gauge, Link, Mic, Pencil, Plus, RotateCw, Trash2, Upload, Wand2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText, useLive, useProviderLabels } from "./api";
import { StoryDialog } from "./StoryDialog";
import { Empty, Modal, Pill, skippedText, Thumb, useCloseGuard, useUi } from "./ui";
import {
  voiceCacheBadge, closeMessage, jobBadge, storyStats, chapterBadge, voiceLabel, rangeJobPreview, rangeToggle, jobCreatedMessage,
  fetchBadge, selectableOrder, sourceHeader, canSelectForAudio, editLockedWhileToc, visibleWindow, WINDOW_FROM, CHAPTER_ROW_HEIGHT,
} from "./view";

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
  const { data: sources } = useLive(() => api.discoverSources(), []);
  const { data: downloads } = useLive(() => api.downloadsStatus(), []);
  // The chapter being fetched now, from the `downloads` events of this story.
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  useEffect(
    () =>
      window.n2a.onEvent((e) => {
        if (e.type !== "downloads") return;
        const d = e.event;
        if (d.type === "chapter-start" && d.slug === slug) setDownloadingId(d.chapterId);
        else if (d.type === "idle" || d.type === "story-done" || d.type === "story-error" || d.type === "chapter-done") setDownloadingId(null);
      }),
    [slug],
  );
  // Long lists draw only the rows in view (fixed row height); `.content` is the scroll container.
  const listRef = useRef<HTMLOListElement>(null);
  const [win, setWin] = useState({ start: 0, end: 60 });
  const total = s?.chapterList.length ?? 0;
  const windowed = total > WINDOW_FROM;
  useLayoutEffect(() => {
    const list = listRef.current;
    const box = list?.closest(".content") as HTMLElement | null;
    if (!windowed || !list || !box) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const offset = box.getBoundingClientRect().top - list.getBoundingClientRect().top;
      const next = visibleWindow(total, CHAPTER_ROW_HEIGHT, offset, box.clientHeight);
      setWin((cur) => (cur.start === next.start && cur.end === next.end ? cur : next));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    box.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      box.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [windowed, total]);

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
  const job = (fn: () => Promise<{ jobId: number; chapters: number[]; skipped: { chapterId: number; jobId: number }[]; alreadyDone: number; noText: number }>) =>
    guard(async () => {
      const r = await fn();
      notify(`${jobCreatedMessage(r)} ${skippedText(r.skipped)}`, r.skipped.length ? "warn" : "ok");
      setSelected(new Set());
      openJob(r.jobId);
    });
  const rangeJob = (from: number, to: number) =>
    guard(async () => {
      const r = await api.createRangeJob(slug, from, to);
      const parts = [jobCreatedMessage(r, { from, to })];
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
  const locked = editLockedWhileToc(s);
  const lockNote = locked ? "Đang tải mục lục" : undefined;
  const sourceName = s.source ? (sources?.find((x) => x.id === s.source)?.name ?? s.source) : null;
  const dl = downloads?.find((d) => d.slug === slug);
  const tocLine = !s.tocDone && !s.fetchError ? (dl?.phase === "toc" && dl.pages ? `Đang tải mục lục ${dl.page ?? 0}/${dl.pages} …` : "Đang tải mục lục …") : null;
  const order = selectableOrder(s.chapterList);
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
      onDragOver={(e) => !editStory && !locked && e.dataTransfer.types.includes("Files") && (e.preventDefault(), setDropping(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        if (editStory || locked || !e.dataTransfer.types.includes("Files")) return;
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
          {sourceName && <p className="source-line muted">{sourceHeader({ sourceName, fetchCounts: s.fetchCounts })}</p>}
          {tocLine && <p className="source-line" role="status">{tocLine}</p>}
          {s.source && s.fetchCounts.failed > 0 && (
            <p className="source-line">
              <button className="sm" onClick={() => guard(async () => notify(`Đã đưa ${await api.retryFetchFailed(slug)} chương lỗi vào hàng chờ tải lại.`))}><RotateCw size={13} />Thử lại các chương lỗi</button>
            </p>
          )}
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
      {s.source && s.fetchError && (
        <div className="fetch-alert" role="alert">
          <span>{s.fetchError}</span>
          <button className="sm" onClick={() => guard(async () => (await api.resumeFetch(slug), notify("Đã tải tiếp.")))}>Tải tiếp</button>
        </div>
      )}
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
        <button className="primary" onClick={pick} disabled={locked} title={lockNote}><Plus size={15} />Thêm chương .txt</button>
        {locked && <span className="muted">đang tải mục lục</span>}
      </div>
      {s.chapterList.length === 0 && <Empty>Chưa có chương. Bấm “Thêm chương .txt” hoặc thả file .txt vào đây.</Empty>}
      <ol
        ref={listRef}
        className={`chapters surface${windowed ? " windowed" : ""}`}
        style={windowed ? { paddingTop: win.start * CHAPTER_ROW_HEIGHT, paddingBottom: (total - Math.min(win.end, total)) * CHAPTER_ROW_HEIGHT } : undefined}
      >
        {s.chapterList.map((c, i) => ({ c, i })).slice(windowed ? win.start : 0, windowed ? win.end : undefined).map(({ c, i }) => {
          const jb = jobBadge(c.job);
          const fb = fetchBadge(c, downloadingId);
          return (
            <li
              key={c.id}
              className={`${overId === c.id ? "over" : ""}${selected.has(c.id) ? " sel" : ""}`}
              draggable={!locked}
              onDragStart={(e) => {
                dragId.current = c.id;
                e.dataTransfer.setData("application/x-n2a-chapter", String(c.id));
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => !locked && dragId.current !== null && (e.preventDefault(), setOverId(c.id))}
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
              <input type="checkbox" checked={selected.has(c.id)} disabled={!canSelectForAudio(c)} onChange={(e) => toggle(c.id, (e.nativeEvent as MouseEvent).shiftKey === true)} aria-label={`Chọn chương ${c.position}`} />
              <button
                className="handle ghost icon"
                disabled={locked}
                title={lockNote}
                aria-label={`Đổi thứ tự chương ${c.position}: dùng phím mũi tên lên/xuống`}
                onKeyDown={(e) => {
                  if (locked) return;
                  if (e.key === "ArrowUp" && i > 0) (e.preventDefault(), void move(c.id, c.position - 1));
                  if (e.key === "ArrowDown" && i < s.chapterList.length - 1) (e.preventDefault(), void move(c.id, c.position + 1));
                }}
              ><GripVertical size={16} /></button>
              <span className="pos">{c.position}</span>
              <button className="link title" title={c.title} onClick={() => setEditing(c)}>{c.title}</button>
              <span className="chapter-meta">
                {fb ? (
                  <span title={c.fetchError ?? undefined}><Pill badge={{ tone: fb.tone, text: fb.label }} /></span>
                ) : (
                  <>
                    <Pill className={`state ${c.state}`} badge={chapterBadge(c)} />
                    <Pill badge={voiceCacheBadge(c, Date.now())} />
                  </>
                )}
                {c.fetch === "loi-tai" && <button className="link" title={c.fetchError ?? undefined} onClick={() => guard(async () => (await api.retryFetch(c.id), notify("Đã đưa chương vào hàng chờ tải lại.")))}><RotateCw size={13} />Thử lại</button>}
                {jb && (
                  <button className={`link jobstate ${c.job!.status}`} onClick={() => openJob(c.job!.jobId)}>
                    <Pill badge={jb} />
                  </button>
                )}
                {(c.state === "lech" || c.state === "mat-file") && <button className="link" onClick={() => job(() => api.createJob(slug, [c.id]))}><RotateCw size={13} />Tạo lại</button>}
              </span>
              <button className="icon ghost danger" disabled={locked} title={lockNote} onClick={() => remove(c)} aria-label={`Xoá chương ${c.position}`}><Trash2 size={15} /></button>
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
