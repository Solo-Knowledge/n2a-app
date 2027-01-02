import { ArrowLeft, Download, Eraser, ExternalLink, Film, FolderOpen, Gauge, GripVertical, Mic, MoreHorizontal, Pencil, Play, Plus, RefreshCw, RotateCw, Search, Sparkles, Square, Trash2, Undo2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText, useLive, useProviderLabels } from "./api";
import { ChapterDrawer } from "./ChapterDrawer";
import { SpeechEditor } from "./SpeechEditor";
import { CleanDialog } from "./CleanDialog";
import { FilterTabs, MenuButton, Pager, SegmentBar, StatusDot } from "./kit";
import { MenuToggle } from "./menu";
import { SourceBlockedNotice } from "./SourceBlockedNotice";
import { StoryDialog } from "./StoryDialog";
import { Empty, fmtClock, fmtTime, leave, Thumb, useUi } from "./ui";
import { VideoDialog } from "./VideoDialog";
import {
  checkLine, downloadQueuedMessage, editLockedWhileToc, fetchLine, fetchProgress, formatDuration, jobCreatedMessage, syncAsk, syncLine, jumpTarget, rangeToggle, selectAllState, selectionPages, statusOf, chapterLength, voiceLabel, skippedText } from "./view";

export type StoryViewState = { filter: "all" | "todo" | "ok" | "attn" | "locked"; page: number; size: number };
export const FIRST_VIEW: StoryViewState = { filter: "all", page: 1, size: 50 };

const FILTERS: { id: StoryViewState["filter"]; label: string }[] = [
  { id: "all", label: "Tất cả" },
  { id: "todo", label: "Chưa có audio" },
  { id: "ok", label: "Có audio" },
  { id: "attn", label: "Cần xử lý" },
  { id: "locked", label: "Bị khoá" },
];
const SIZES = [50, 100, 200];
const vn = (n: number) => n.toLocaleString("vi-VN");

type CheckSummary = Extract<import("../../core/library/chapter-fetch").DownloadEvent, { type: "check-done" }>["summary"];

/** "Khoảng chương…" in the "Đồng bộ nội dung" menu. */
function SyncRangeForm({ total, onSync }: { total: number; onSync: (from: number, to: number) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const f = /^\d+$/.test(from.trim()) ? Number(from.trim()) : 0;
  const t = /^\d+$/.test(to.trim()) ? Number(to.trim()) : 0;
  return (
    <div className="range-form">
      <span>Khoảng chương…</span>
      <div>
        <label>Từ chương <input type="number" min={1} max={total} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>đến <input type="number" min={1} max={total} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <button className="primary sm" disabled={f < 1 || t < f} onClick={() => onSync(f, t)}>Đồng bộ khoảng này</button>
    </div>
  );
}

type Row = Awaited<ReturnType<typeof api.storyPage>>["chapters"][number];
type JobResult = { jobId: number; chapters: number[]; skipped: { chapterId: number; jobId: number }[]; alreadyDone: number; noText: number };

/** "Theo khoảng chương" in the "Tạo audio" menu: the count on the button comes from the main process. */
function RangeForm({ slug, total, onMake }: { slug: string; total: number; onMake: (from: number, to: number) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // The answer belongs to the range it was asked for. A new `total` (the table of contents is still loading) asks again but
  // keeps the old answer meanwhile: locking the button on every toc page would swallow clicks.
  const key = `${slug}\n${from}\n${to}`;
  const [answer, setAnswer] = useState<{ key: string; ok: boolean; todo?: number; done?: number } | null>(null);
  const preview = answer?.key === key ? answer : { ok: false, todo: undefined, done: undefined };
  const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
  useEffect(() => {
    const f = whole(from);
    const t = whole(to);
    if (f === null || t === null) return;
    let live = true;
    void api.rangePreview(slug, f, t).then((r) => live && setAnswer({ key, ...r }), () => live && setAnswer(null));
    return () => void (live = false);
  }, [slug, from, to, key, total]);
  return (
    <div className="range-form">
      <span>Theo khoảng chương</span>
      <div>
        <label>Từ chương <input type="number" min={1} max={total} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>đến <input type="number" min={1} max={total} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <button className="primary sm" disabled={!preview.ok || preview.todo === 0} onClick={() => onMake(Number(from), Number(to))}>
        {preview.ok ? `Tạo audio (${preview.todo} chương)${preview.done! > 0 ? ` (bỏ qua ${preview.done} đã có)` : ""}` : "Tạo audio"}
      </button>
    </div>
  );
}

export function StoryScreen({ slug, view, setView, back, openJob, openTextSettings, openSourceSettings }: {
  slug: string;
  view: StoryViewState;
  setView: (v: StoryViewState) => void;
  back: () => void;
  openJob: (id: number) => void;
  openTextSettings: (section?: string) => void;
  openSourceSettings: (source: string, section?: "set-sources" | "set-proxy") => void;
}) {
  const { notify, confirm } = useUi();
  const { filter, page, size } = view;
  // Only the page on screen is loaded; `req` says which request an answer belongs to (the old one stays up meanwhile).
  const { data: s, error, reload } = useLive(
    () => api.storyPage(slug, filter, page, size).then((d) => ({ ...d, req: { filter, page, size } })),
    [slug, filter, page, size],
    { keep: true },
  );
  const current = !!s && s.req.filter === filter && s.req.page === page && s.req.size === size;
  const labels = useProviderLabels();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  // The chapter open in the drawer; `edit` counts the requests for its "Sửa" tab.
  const [open, setOpen] = useState<{ position: number; edit: number; id?: number } | null>(null);
  // The compare page: while it is up the story page stays mounted but hidden (filters, page and ticks stay), the drawer is closed.
  const [compare, setCompare] = useState<{ id: number; position: number; title: string; hasAudio: boolean } | null>(null);
  const savedScroll = useRef<number | null>(null);
  // The row of the chapter just closed in the drawer: it stays tinted so the eye finds its place again.
  const [lastId, setLastId] = useState<number | null>(null);
  const [editStory, setEditStory] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [makeVideo, setMakeVideo] = useState(false);
  const { data: videos, reload: reloadVideos } = useLive(() => api.listVideos(slug), [slug]);
  const [dropping, setDropping] = useState(false);
  const dragId = useRef<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const { data: sources } = useLive(() => api.discoverSources(), []);
  const { data: downloads } = useLive(() => api.downloadsStatus(), []);
  // The chapter being fetched now, from the `downloads` events of this story.
  const [lastCheck, setLastCheck] = useState<CheckSummary | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  useEffect(
    () =>
      window.n2a.onEvent((e) => {
        if (e.type !== "downloads") return;
        const d = e.event;
        if (d.type === "check-done" && d.slug === slug) setLastCheck(d.summary);
        else if (d.type === "check-error" && d.slug === slug) setLastCheck(null);
        else if (d.type === "sync-done" && d.slug === slug) notify(syncLine(d.summary), d.summary.failed > 0 || d.summary.conflicts > 0 ? "warn" : "ok");
        if (d.type === "chapter-start" && d.slug === slug) setDownloadingId(d.chapterId);
        else if (d.type === "idle" || d.type === "story-done" || d.type === "story-error" || d.type === "chapter-done") setDownloadingId(null);
      }),
    [slug, notify],
  );

  // A page that no longer exists (its last chapters were removed): follow the one the answer is for.
  useEffect(() => {
    if (current && s.page !== page) setView({ filter, size, page: s.page });
  }, [s]);

  // Positions of every chapter seen, for "on k pages"; deleted chapters leave the selection.
  const positions = useRef(new Map<number, number>());
  for (const c of s?.chapters ?? []) positions.current.set(c.id, c.position);
  useEffect(() => {
    if (selected.size === 0) return;
    let live = true;
    void api.keptChapterIds(slug, [...selected]).then((kept) => {
      if (!live || kept.length === selected.size) return;
      setSelected(new Set(kept));
    }, () => {});
    return () => void (live = false);
  }, [s]);

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [filter, page, size]);

  // "Đến chương #": once the page holding it is shown, scroll to the row and flash it.
  const [jumpText, setJumpText] = useState("");
  const [jumpBad, setJumpBad] = useState(false);
  const [jump, setJump] = useState<{ position: number } | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    if (!jump || !current) return;
    const row = s.chapters.find((c) => c.position === jump.position);
    if (!row) return;
    setJump(null);
    setFlash(row.id);
    listRef.current?.querySelector(`[data-id="${row.id}"]`)?.scrollIntoView({ block: "center" });
  }, [jump, s, current]);
  useEffect(() => {
    if (flash === null) return;
    const t = setTimeout(() => setFlash(null), 1500);
    return () => clearTimeout(t);
  }, [flash]);

  // The keyboard moved a chapter onto another page: keep focus on its handle there.
  const focusId = useRef<number | null>(null);
  useEffect(() => {
    if (focusId.current === null || !current) return;
    const handle = listRef.current?.querySelector<HTMLElement>(`[data-id="${focusId.current}"] .handle`);
    if (!handle) return;
    focusId.current = null;
    handle.focus();
  }, [s, current]);

  // The drawer went to a chapter of another page: the list follows. Under "Tất cả" positions are pages; under another
  // filter the main process says where the chapter is (nowhere: the list stays).
  useEffect(() => {
    if (!open) return;
    let live = true;
    const go = (to: number | null) => {
      if (live && to !== null && to !== page) setView({ filter, size, page: to });
    };
    if (filter === "all") go(Math.ceil(open.position / size));
    else void api.chapterPageOf(slug, open.position, filter, size).then(go, () => {});
    return () => void (live = false);
  }, [open?.position]);
  useEffect(() => {
    if (open && current) listRef.current?.querySelector("li.open")?.scrollIntoView({ block: "nearest" });
  }, [open?.position, current]);

  // "Chọn tất cả N chương khớp bộ lọc": only asked for once everything on the page is ticked.
  const sourced = !!s?.source;
  const order = (s?.chapters ?? []).filter((c) => c.tickable).map((c) => c.id);
  const onPage = selectAllState(order.filter((id) => selected.has(id)).length, order.length);
  const [matching, setMatching] = useState<number[]>([]);
  useEffect(() => {
    setMatching([]);
    if (onPage !== "all" || !current) return;
    let live = true;
    void api.chapterIds(slug, filter, true).then((ids) => live && setMatching(ids), () => {});
    return () => void (live = false);
  }, [onPage, s, current]);

  const guard = (fn: () => Promise<unknown>) => fn().catch((e) => notify(errorText(e), "error"));
  const addFiles = (paths: string[]) =>
    guard(async () => {
      const r = await api.addChapters(slug, paths);
      if (r.added.length) notify(`Đã thêm ${r.added.length} chương.`);
      for (const x of r.rejected) notify(`Không thêm được ${x.file}: ${x.error}`, "error");
      reload();
    });
  // A hidden list loses its scroll position: put it back once the story page shows again.
  useLayoutEffect(() => {
    if (compare || savedScroll.current === null) return;
    const el = listRef.current;
    if (el) el.scrollTop = savedScroll.current;
    savedScroll.current = null;
  }, [compare]);
  const openCompare = (c: { id: number; position: number; title: string; hasAudio: boolean }) => {
    savedScroll.current = listRef.current?.scrollTop ?? 0;
    setOpen(null);
    setCompare(c);
  };
  const closeCompare = () => {
    if (compare) setOpen({ position: compare.position, edit: 0, id: compare.id });
    setCompare(null);
  };
  const showJob = (id: number) => leave(() => openJob(id));
  const openRow = (position: number, edit = false) => {
    if (open?.position === position) return void (edit && setOpen({ position, edit: open.edit + 1 }));
    leave(() => (setLastId(null), setOpen({ position, edit: edit ? 1 : 0 })));
  };
  const pick = async () => {
    const paths = await api.pickTextFiles();
    if (paths?.length) await addFiles(paths);
  };
  const job = (fn: () => Promise<JobResult>, range?: { from: number; to: number }) =>
    guard(async () => {
      const r = await fn();
      notify(`${jobCreatedMessage(r, range)} ${skippedText(r.skipped)}`, r.skipped.length ? "warn" : "ok");
      setSelected(new Set());
      showJob(r.jobId);
    });
  // "Chọn tất cả" can sweep up finished chapters: say how many will be rendered again before doing it.
  const jobFromSelection = () =>
    guard(async () => {
      const ids = [...selected];
      const done = new Set(await api.chapterIds(slug, "ok"));
      const redo = ids.filter((id) => done.has(id)).length;
      if (redo > 0 && !(await confirm(`${vn(redo)} chương đã chọn đã có audio và sẽ được làm lại. Tiếp tục?`, "Tạo audio"))) return;
      await job(() => api.createJob(slug, ids));
    });
  // "Tải nội dung": the main process keeps only the chapters that can be downloaded and says how many it left out.
  const downloadSelection = () =>
    guard(async () => {
      const r = await api.downloadChapters(slug, [...selected]);
      notify(downloadQueuedMessage(r), r.queued === 0 ? "warn" : "ok");
      setSelected(new Set());
    });
  const move = (id: number, to: number, keyboard = false) =>
    guard(async () => {
      await api.moveChapter(id, to);
      // Positions are pages only under "Tất cả".
      const next = Math.ceil(to / size);
      if (keyboard && filter === "all" && next !== page) {
        focusId.current = id;
        setView({ filter, size, page: next });
      } else reload();
    });
  const remove = (c: Row) =>
    guard(async () => {
      const msg = `Xoá chương ${c.position}: ${c.title}?` + (c.audioFile ? "\nAudio và phụ đề của chương cũng bị xoá." : "");
      if (await confirm(msg, "Xoá")) {
        await api.deleteChapter(c.id);
        setSelected((cur) => new Set([...cur].filter((id) => id !== c.id)));
        notify("Đã xoá chương.");
      }
    });
  const removeStory = () =>
    guard(async () => {
      if (!s) return;
      const card = (await api.story(slug)).chapterList;
      const withAudio = card.filter((c) => c.audioFile).length;
      const nVideos = (await api.listVideos(slug)).length;
      const what = `${card.length} chương${nVideos > 0 ? `, ${withAudio} file audio và ${nVideos} video` : ` và ${withAudio} file audio`}`;
      if (await confirm(`Xoá truyện “${s.name}”?\nSẽ xoá ${what}, cùng thư mục của truyện.`, "Xoá truyện")) {
        await api.deleteStory(slug);
        back();
      }
    });
  const goTo = () => {
    const target = s && jumpTarget(jumpText, s.counts.total, size);
    if (!target) return setJumpBad(true);
    setJumpBad(false);
    setView({ filter: "all", size, page: target.page });
    setJump({ position: target.position });
  };

  // A failed reload keeps what is on screen (the drawer may hold unsaved text): the error goes above it.
  if (!s) return error ? <main><MenuToggle /><p className="error">{error}</p><button onClick={back}><ArrowLeft size={15} />Quay lại</button></main> : <main><MenuToggle /></main>;
  const locked = editLockedWhileToc(s);
  const lockNote = locked ? "Đang tải mục lục" : undefined;
  const sourceName = s.source ? (sources?.find((x) => x.id === s.source)?.name ?? s.source) : null;
  const dl = downloads?.find((d) => d.slug === slug);
  const fetch = sourceName ? fetchLine(s, dl, sourceName, fmtClock) : null;
  const counts = s.counts;
  const checking = dl?.phase === "check";
  const lineOfCheck = s.source && !fetch ? checkLine(s, lastCheck, fmtClock) : null;
  const askSync = (range?: { from: number; to: number }) =>
    guard(async () => {
      const p = await api.previewSync(slug, range);
      if (p.chapters === 0) return void notify("Không có chương nào để đồng bộ.", "warn");
      if (!(await confirm(syncAsk(p), "Đồng bộ"))) return;
      await api.syncSource(slug, range);
    });
  const from = s.total === 0 ? 0 : (s.page - 1) * s.req.size + 1;
  const to = from === 0 ? 0 : from + s.chapters.length - 1;
  const filterLabel = FILTERS.find((f) => f.id === filter)!.label;
  const spread = selectionPages(selected, positions.current, size);
  const toggle = (id: number, shift: boolean) => {
    if (shift && anchor !== null && order.includes(anchor)) {
      setSelected((cur) => rangeToggle(cur, order, anchor, id));
      return;
    }
    setSelected((cur) => rangeToggle(cur, order, null, id));
    setAnchor(id);
  };
  const toggleAll = () =>
    setSelected((cur) => {
      const next = new Set(cur);
      for (const id of order) onPage === "all" ? next.delete(id) : next.add(id);
      return next;
    });

  return (
    <>
    <main
      hidden={!!compare}
      className={`story${dropping ? " dropping" : ""}`}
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
      {error && <p className="error" role="alert">{error}</p>}
      <section className="page-head story-head">
        <div className="story-head-thumb"><Thumb slug={s.slug} rev={s.thumbnailRev} /></div>
        <div className="story-head-body">
          <div className="story-head-title">
            <MenuToggle />
            <button className="icon ghost" onClick={() => leave(back)} aria-label="Quay lại thư viện"><ArrowLeft size={18} /></button>
            <h1>{s.name}</h1>
          </div>
          <div className="chips">
            {sourceName && <span className="muted">{sourceName}</span>}
            {s.sourceUrl && (
              <button className="link" title={s.sourceUrl} onClick={() => void guard(() => api.openSourcePage(slug, null))}><ExternalLink size={13} />mở trang gốc</button>
            )}
            <span className="chip"><Mic size={13} />Giọng: {voiceLabel(s.effectiveProvider, s.effectiveVoice, labels)}{s.voice === null ? " (mặc định)" : ""}</span>
            <span className="chip"><Gauge size={13} />Tốc độ {s.effectiveRate}{s.rate === null ? " (mặc định)" : ""}</span>
          </div>
          <SegmentBar
            total={`${vn(counts.total)} chương`}
            parts={[
              { value: counts.audio, tone: "ok", label: "Có audio" },
              { value: counts.text, tone: "run", label: "Đã tải, chưa có audio" },
              { value: counts.pending, tone: "stripe", label: "Chưa tải" },
              { value: counts.locked, tone: "lock", label: "Bị khoá" },
              { value: counts.fetchFailed, tone: "err", label: "Lỗi tải" },
            ]}
          />
          {fetch && (
            <div className={`fetch-state ${fetch.tone}`} role={fetch.tone === "error" ? "alert" : "status"}>
              <div className="grow">
                <p className="source-line">{fetch.text}</p>
                {fetch.tone === "error" && <p className="source-line muted">{fetchProgress(s)}</p>}
              </div>
              {fetch.action === "pause" ? (
                <button className="sm" onClick={() => guard(() => api.pauseStory(slug))}><Square size={13} />Dừng</button>
              ) : (
                <button className="sm" onClick={() => guard(() => api.resumeFetch(slug))}><Play size={13} />Tiếp tục</button>
              )}
            </div>
          )}
          {s.source && <SourceBlockedNotice source={s.source} onEdit={openSourceSettings} />}
          {s.source && counts.fetchFailed > 0 && (
            <p className="source-line">
              {vn(counts.fetchFailed)} chương lỗi
              <button className="sm" aria-label="Thử lại các chương lỗi" onClick={() => guard(async () => notify(`Đã đưa ${await api.retryFetchFailed(slug)} chương lỗi vào hàng chờ tải lại.`))}><RotateCw size={13} />Thử lại</button>
            </p>
          )}
          {s.source && s.tocDone && (
            <div className="source-tools">
              <div className="story-head-actions">
                <button disabled={s.checkWanted || checking} onClick={() => guard(() => api.checkSource(slug))}><Search size={15} />Kiểm tra chương mới</button>
                <MenuButton
                  label="Đồng bộ nội dung"
                  icon={<RefreshCw size={15} />}
                  items={
                    <>
                      <button onClick={() => void askSync()}>Tất cả chương</button>
                      <SyncRangeForm total={counts.total} onSync={(f, t) => void askSync({ from: f, to: t })} />
                    </>
                  }
                />
                <label className="check"><input type="checkbox" checked={s.autoCheck} onChange={(e) => void guard(() => api.setSourceOptions(slug, { autoCheck: e.target.checked }))} />Tự kiểm mỗi ngày</label>
                <label className="check"><input type="checkbox" checked={s.autoAudio} onChange={(e) => void guard(() => api.setSourceOptions(slug, { autoAudio: e.target.checked }))} />Tự tạo audio chương mới</label>
              </div>
              {lineOfCheck && (
                <p className={`source-line${s.checkError ? " error" : ""}`}>
                  {lineOfCheck}
                  {s.newChapters > 0 && <button className="link" onClick={() => guard(() => api.markNewSeen(slug))}> · Đã xem</button>}
                </p>
              )}
            </div>
          )}
          <div className="story-head-actions">
            <MenuButton
              label="Tạo audio"
              icon={<Sparkles size={15} />}
              primary
              items={
                <>
                  <button onClick={() => void job(() => api.createMissingJob(slug))}>
                    <span>Mọi chương chưa có audio<small>{vn(s.ready)} chương sẵn sàng · bỏ qua chương bị khoá</small></span>
                  </button>
                  <RangeForm slug={slug} total={counts.total} onMake={(f, t) => void job(() => api.createRangeJob(slug, f, t), { from: f, to: t })} />
                </>
              }
            />
            <button onClick={() => void guard(() => api.openStoryFolder(slug))}><FolderOpen size={15} />Mở thư mục audio</button>
            <button disabled={counts.total === 0} onClick={() => setMakeVideo(true)}><Film size={15} />Tạo video</button>
            <button onClick={() => setEditStory(true)}><Pencil size={15} />Sửa truyện</button>
            <button onClick={() => setCleaning(true)}><Eraser size={15} />Làm sạch{s.textIssues > 0 ? ` (${s.textIssues})` : ""}</button>
            <span className="grow" />
            <MenuButton
              label="Thêm lựa chọn"
              icon={<MoreHorizontal size={16} />}
              iconOnly
              end
              items={[
                { label: "Thêm chương .txt", icon: <Plus size={15} />, disabled: locked, title: lockNote, onClick: () => void pick() },
                ...(s.removedCount > 0
                  ? [{
                      label: `Thêm lại chương đã xoá (${s.removedCount})`,
                      icon: <Undo2 size={15} />,
                      onClick: () => void guard(async () => notify(`Đã thêm lại ${(await api.restoreRemoved(slug)).restored} chương đã xoá.`)),
                    }]
                  : []),
                { label: "Xoá truyện", icon: <Trash2 size={15} />, danger: true, onClick: () => void removeStory() },
              ]}
            />
          </div>
        </div>
      </section>

      <div className="story-toolbar">
        <FilterTabs value={filter} options={FILTERS.map((f) => ({ ...f, count: s.filterCounts[f.id] }))} onChange={(f) => setView({ filter: f, size, page: 1 })} />
        <span className="grow" />
        <input
          className={`jump${jumpBad ? " invalid" : ""}`}
          aria-label="Đến chương #"
          aria-invalid={jumpBad}
          placeholder="Đến chương #"
          inputMode="numeric"
          value={jumpText}
          onChange={(e) => (setJumpText(e.target.value), setJumpBad(false))}
          onKeyDown={(e) => e.key === "Enter" && goTo()}
        />
      </div>

      <div className="chapters-box">
        <div className={`chapters-head${selected.size > 0 ? " selecting" : ""}`}>
          <input
            type="checkbox"
            aria-label="Chọn cả trang"
            disabled={order.length === 0}
            checked={onPage === "all"}
            ref={(el) => void (el && (el.indeterminate = onPage === "some"))}
            onChange={toggleAll}
          />
          {selected.size > 0 ? (
            <>
              <span>{vn(selected.size)} chương đã chọn{spread > 1 ? ` · trên ${spread} trang` : ""}</span>
              <span className="grow" />
              <button className="primary sm" onClick={() => void jobFromSelection()}>Tạo audio</button>
              {sourced && <button className="sm" onClick={() => void downloadSelection()}><Download size={13} />Tải nội dung</button>}
              <button className="ghost sm" onClick={() => setSelected(new Set())}>Bỏ chọn</button>
            </>
          ) : (
            <>
              <span className="pos">#</span>
              <span>Tên chương</span>
              <span>Trạng thái</span>
              <span className="len">Dài</span>
            </>
          )}
        </div>
        {onPage === "all" && matching.some((id) => !selected.has(id)) && (
          <div className="chapters-banner">
            <button className="link" onClick={() => setSelected((cur) => new Set([...cur, ...matching]))}>
              Chọn tất cả {vn(matching.length)} chương khớp bộ lọc “{filterLabel}”
            </button>
          </div>
        )}
        <div className="chapters-body" ref={listRef}>
          {counts.total === 0 && <Empty>Chưa có chương. Thêm bằng menu ⋯ hoặc thả file .txt vào đây.</Empty>}
          {counts.total > 0 && s.total === 0 && <Empty>Không có chương nào trong bộ lọc này.</Empty>}
          <ol className="chapters">
            {s.chapters.map((c) => {
              const status = statusOf(c, downloadingId);
              const draggable = !locked && !s.source;
              return (
                <li
                  key={c.id}
                  data-id={c.id}
                  className={[overId === c.id && "over", selected.has(c.id) && "sel", lastId === c.id && open === null && "last", c.fetch === "bi-khoa" && "locked", flash === c.id && "flash", open?.position === c.position && "open"].filter(Boolean).join(" ")}
                  draggable={draggable}
                  onClick={(e) => !(e.target as HTMLElement).closest("button, input") && openRow(c.position)}
                  onDragStart={(e) => {
                    dragId.current = c.id;
                    e.dataTransfer.setData("application/x-n2a-chapter", String(c.id));
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => draggable && dragId.current !== null && (e.preventDefault(), setOverId(c.id))}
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
                  {c.tickable ? (
                    <input type="checkbox" checked={selected.has(c.id)} onChange={(e) => toggle(c.id, (e.nativeEvent as MouseEvent).shiftKey === true)} aria-label={`Chọn chương ${c.position}`} />
                  ) : <span />}
                  <span className="pos">{c.position}</span>
                  <button className="link title" title={c.title} onClick={() => openRow(c.position)}>{c.title}{c.isNew && <em className="new-dot">mới</em>}</button>
                  <span className="chapter-meta">
                    {c.job && (status.action === "open-job" || status.action === "retry-tts") ? (
                      <button className={`link jobstate ${c.job.status}`} title={c.job.error ?? undefined} onClick={() => showJob(c.job!.jobId)}>
                        <StatusDot tone={status.tone} className={`state ${c.state}`}>{status.text}</StatusDot>
                      </button>
                    ) : (
                      <span title={c.fetchError ?? (c.notes.join(", ") || undefined)}>
                        <StatusDot tone={status.tone} className={`state ${c.state}`}>{status.text}</StatusDot>
                      </span>
                    )}
                    {status.action === "retry-fetch" && <button className="link" onClick={() => void guard(async () => (await api.retryFetch(c.id), notify("Đã đưa chương vào hàng chờ tải lại.")))}><RotateCw size={13} />Thử lại</button>}
                    {status.action === "retry-locked" && <button className="link" onClick={() => void guard(async () => (await api.retryLocked(c.id), notify("Đã thử mở lại chương.")))}><RotateCw size={13} />Thử mở lại</button>}
                    {status.action === "open-drawer" && <button className="link" onClick={() => openRow(c.position)}>Xem</button>}
                    {status.action === "retry-tts" && <button className="link" onClick={() => void guard(() => api.retryChapter(c.job!.jobId, c.id))}><RotateCw size={13} />Thử lại</button>}
                    {status.action === "redo" && <button className="link" onClick={() => void job(() => api.createJob(slug, [c.id]))}><RotateCw size={13} />Tạo lại</button>}
                  </span>
                  <span className="len">{chapterLength(c)}</span>
                  <span className="tools">
                    {!s.source && (
                      <button
                        className="handle ghost icon"
                        disabled={locked}
                        title={lockNote}
                        aria-label={`Đổi thứ tự chương ${c.position}: dùng phím mũi tên lên/xuống`}
                        onKeyDown={(e) => {
                          if (locked) return;
                          if (e.key === "ArrowUp" && c.position > 1) (e.preventDefault(), void move(c.id, c.position - 1, true));
                          if (e.key === "ArrowDown" && c.position < counts.total) (e.preventDefault(), void move(c.id, c.position + 1, true));
                        }}
                      ><GripVertical size={15} /></button>
                    )}
                    <button className="icon ghost" onClick={() => openRow(c.position, true)} aria-label={`Sửa chương ${c.position}`}><Pencil size={14} /></button>
                    <button className="icon ghost danger" disabled={locked} title={lockNote} onClick={() => remove(c)} aria-label={`Xoá chương ${c.position}`}><Trash2 size={14} /></button>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
        <Pager
          page={s.page}
          pages={s.pages}
          total={s.total}
          from={from}
          to={to}
          size={size}
          sizes={SIZES}
          onPage={(p) => setView({ filter, size, page: p })}
          onSize={(n) => setView({ filter, size: n, page: 1 })}
        />
      </div>
      {videos && videos.length > 0 && (
        <section className="surface video-list" aria-label="Video đã tạo">
          <div className="set-row">
            <h2>Video đã tạo</h2>
            <button className="sm" onClick={() => void guard(() => api.openVideoFolder(slug))}><FolderOpen size={13} />Mở thư mục video</button>
          </div>
          {videos.map((v) => (
            <div className="set-row" key={v.id}>
              <strong className="grow">{v.file}</strong>
              <span className="muted">chương {v.fromPos}–{v.toPos} · {vn(v.chapters)} chương · {formatDuration(v.durationS)} · {fmtTime(v.createdAt)}</span>
              {v.missing && (
                <>
                  <span className="warn-text">không còn file</span>
                  <button className="sm" onClick={() => void guard(async () => (await api.dropVideo(v.id), reloadVideos()))}>Bỏ khỏi danh sách</button>
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {open && (
        <ChapterDrawer
          slug={slug}
          chapterId={open.id}
          position={open.position}
          total={counts.total}
          sourceName={sourceName}
          sourceUrl={s.sourceUrl}
          locked={locked}
          edit={open.edit}
          onNavigate={(position) => (setLastId(null), setOpen({ position, edit: 0 }))}
          onClose={() => (setLastId(s.chapters.find((c) => c.position === open.position)?.id ?? null), setOpen(null))}
          openJob={openJob}
          onCompare={openCompare}
        />
      )}
      {makeVideo && (
        <VideoDialog slug={slug} name={s.name} total={counts.total} onClose={() => setMakeVideo(false)} onCreated={(id) => (setMakeVideo(false), showJob(id))} />
      )}
      {cleaning && <CleanDialog slug={slug} name={s.name} onClose={() => (setCleaning(false), reload())} openTextSettings={openTextSettings} />}
      {editStory && <StoryDialog story={{ ...s, chapterCount: s.counts.total }} onClose={() => (setEditStory(false), reload())} />}
    </main>
    {compare && <SpeechEditor chapterId={compare.id} position={compare.position} title={compare.title} hasAudio={compare.hasAudio} onClose={closeCompare} />}
    </>
  );
}
