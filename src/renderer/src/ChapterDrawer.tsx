// One chapter in a panel on the right (spec 4.3): read it, edit it, hear it, make its audio again.
import { ChevronLeft, ChevronRight, ExternalLink, FolderOpen, MoreHorizontal, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { audioUrl } from "../../shared/ipc";
import { api, errorText, useLive } from "./api";
import { Drawer, MenuButton, type MenuItem, StatusDot } from "./kit";
import { Modal, Pill, Progress, useCloseGuard, useLeaveGuard, useUi } from "./ui";
import { closeMessage, downloadQueuedMessage, drawerStatusText, jobCreatedMessage, statusOf, voiceCacheBadge, skippedText } from "./view";

type Draft = { id: number; title?: string; text?: string };

export function ChapterDrawer({ slug, chapterId, position, total, sourceName, sourceUrl, locked, edit, onNavigate, onClose, openJob, onCompare }: {
  slug: string;
  /** Pins the chapter that was open before (the compare page closed): same one even if its position moved. */
  chapterId?: number;
  position: number;
  total: number;
  sourceName: string | null;
  /** The story's page on its source; a chapter may have its own. */
  sourceUrl: string | null;
  /** The table of contents is still loading: removing and moving are off. */
  locked: boolean;
  /** Changes when the row's pencil asks for the "Sửa" tab. */
  edit: number;
  onNavigate: (position: number) => void;
  onClose: () => void;
  openJob: (id: number) => void;
  /** Opens the compare page for this chapter (the drawer closes). */
  onCompare: (c: { id: number; position: number; title: string; hasAudio: boolean }) => void;
}) {
  const { notify, confirm } = useUi();
  // The chapter opened, by id: a reload must show the same one even when its position moved.
  const pin = useRef<{ position: number; id: number } | null>(chapterId === undefined ? null : { position, id: chapterId });
  const { data, error } = useLive(
    () => api.storyChapter(slug, position, pin.current?.position === position ? pin.current.id : undefined),
    [slug, position],
    { keep: true },
  );
  // `data` is kept while the next answer is on its way: show it only when it is what `position` asks for (the pinned
  // chapter when the pin is for this position), never the chapter just left.
  const c = data && (pin.current?.position === position ? data.id === pin.current.id : data.position === position) ? data : undefined;
  useEffect(() => {
    if (!c) return;
    pin.current = { position: c.position, id: c.id };
    if (c.position !== position) onNavigate(c.position);
  }, [c]);
  const hasText = c?.fetch === null;
  const { data: loaded } = useLive(
    async () => (c && c.fetch === null ? { id: c.id, text: (await api.chapterText(c.id)).text } : null),
    [c?.id, hasText],
    { keep: true },
  );
  const text = c && loaded?.id === c.id ? loaded.text : undefined;

  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<"read" | "edit">(edit ? "edit" : "read");
  const [moveTo, setMoveTo] = useState<string | null>(null);
  useEffect(() => {
    if (edit) setTab("edit");
  }, [edit]);
  useEffect(() => {
    if (c && draft && draft.id !== c.id) setDraft(null);
  }, [c?.id]);
  const mine = c && draft?.id === c.id ? draft : null;
  const title = mine?.title ?? c?.title ?? "";
  const body = mine?.text ?? text ?? "";
  const dirty = !!mine && ((mine.title !== undefined && mine.title !== c!.title) || (mine.text !== undefined && mine.text !== text));
  const ask = useCloseGuard(dirty, closeMessage("chapter"));
  // The chapter cannot be loaded (gone, or the library did not answer): close, unless that would lose typed text.
  useEffect(() => {
    if (error && !dirty) onClose();
  }, [error, dirty]);
  /** Runs `go` once there is nothing to lose (asking first when there is). */
  const guard = (go: () => void) => ask(() => (setDraft(null), go()));
  useLeaveGuard(guard);

  const step = (by: number) => {
    const to = position + by;
    if (to >= 1 && to <= total) guard(() => (setTab("read"), onNavigate(to)));
  };
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea, select")) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key === "j" || e.key === "J") stepRef.current(1);
      if (e.key === "k" || e.key === "K") stepRef.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) notify(ok);
      return true;
    } catch (e) {
      notify(errorText(e), "error");
      return false;
    }
  };
  const makeAudio = () =>
    guard(() =>
      void run(async () => {
        const r = await api.createJob(slug, [c!.id]);
        notify(`${jobCreatedMessage(r)} ${skippedText(r.skipped)}`, r.skipped.length ? "warn" : "ok");
        openJob(r.jobId);
      }),
    );
  const resolve = (choice: "source" | "mine") =>
    guard(() =>
      void run(async () => {
        await api.resolveConflict(c!.id, choice);
        notify(choice === "source" ? "Đã dùng bản từ nguồn." : "Đã giữ bản của bạn.");
      }),
    );
  const retryLocked = () => void run(() => api.retryLocked(c!.id), "Đã thử mở lại chương.");
  const retryFetch = () => void run(() => api.retryFetch(c!.id), "Đã đưa chương vào hàng chờ tải lại.");
  const download = () =>
    void run(async () => {
      const r = await api.downloadChapters(slug, [c!.id]);
      notify(downloadQueuedMessage(r), r.queued === 0 ? "warn" : "ok");
    });
  const upload = () =>
    guard(() =>
      void run(async () => {
        const [path] = (await api.pickTextFiles()) ?? [];
        if (!path) return;
        await api.updateChapterFile(c!.id, path);
        notify("Đã cập nhật nội dung từ file.");
      }),
    );
  const remove = () =>
    guard(() =>
      void run(async () => {
        const msg = `Xoá chương ${c!.position}: ${c!.title}?` + (c!.audioFile ? "\nAudio và phụ đề của chương cũng bị xoá." : "");
        if (!(await confirm(msg, "Xoá"))) return;
        await api.deleteChapter(c!.id);
        notify("Đã xoá chương.");
        onClose();
      }),
    );
  const save = () =>
    void run(async () => {
      if (title.trim() !== c!.title) await api.setChapterTitle(c!.id, title);
      if (mine?.text !== undefined && mine.text !== text) await api.updateChapterText(c!.id, mine.text);
      setDraft(null);
      setTab("read");
    }, "Đã lưu chương.");
  const move = () =>
    void run(async () => {
      const to = Number(moveTo);
      await api.moveChapter(c!.id, to);
      pin.current = { position: to, id: c!.id };
      setMoveTo(null);
      onNavigate(to);
    });

  const status = c ? statusOf(c, null) : null;
  const job = c?.job;
  const audio = !!c && !!c.audioFile && (c.state === "co-audio" || c.state === "lech");
  const page = c?.sourceUrl || sourceUrl;
  const items: MenuItem[] = c
    ? [
        { label: "Upload lại file .txt…", icon: <Upload size={14} />, disabled: locked, onClick: upload },
        ...(c.fetch === "loi-tai" ? [{ label: "Tải lại từ nguồn", disabled: locked, onClick: retryFetch }] : []),
        { label: "Chuyển đến vị trí…", disabled: locked, onClick: () => setMoveTo(String(c.position)) },
        { label: "Xoá chương", icon: <Trash2 size={14} />, danger: true, disabled: locked, onClick: remove },
      ]
    : [];
  const footer = !c ? null : job ? (
    job.status === "loi" ? (
      <button className="primary" onClick={() => void run(() => api.retryChapter(job.jobId, c.id), "Đã cho chương chạy lại.")}>Thử lại</button>
    ) : (
      <button className="primary" onClick={() => guard(() => openJob(job.jobId))}>Xem job #{job.jobId}</button>
    )
  ) : c.fetch === "loi-tai" ? (
    <button className="primary" onClick={retryFetch}>Thử lại</button>
  ) : c.fetch === "chua-tai" && c.sourceUrl && !c.gone ? (
    <button className="primary" onClick={download}>Tải chương này</button>
  ) : hasText ? (
    <button className="primary" onClick={makeAudio}>{c.audioFile ? "Tạo lại audio" : "Tạo audio chương này"}</button>
  ) : null;

  return (
    <Drawer label={`Chương ${position}`} onClose={onClose} guard={guard} footer={footer}>
      <div className="drawer-top">
        <button className="ghost icon" aria-label="Chương trước" title="Chương trước (K)" disabled={position <= 1} onClick={() => step(-1)}><ChevronLeft size={16} /></button>
        <button className="ghost icon" aria-label="Chương sau" title="Chương sau (J)" disabled={position >= total} onClick={() => step(1)}><ChevronRight size={16} /></button>
        <span className="muted">Chương {position.toLocaleString("vi-VN")} / {total.toLocaleString("vi-VN")}</span>
        <span className="grow" />
        <MenuButton label="Lựa chọn của chương" icon={<MoreHorizontal size={16} />} iconOnly end items={items} />
        <button className="ghost icon" aria-label="Đóng" onClick={() => guard(onClose)}><X size={16} /></button>
      </div>
      {!c ? <p className="muted">Đang tải…</p> : (
        <>
          <h2>{c.title}</h2>
          <div className="drawer-meta">
            <StatusDot tone={status?.tone ?? "none"}>{status && c ? drawerStatusText(c, status) : "Chưa có audio"}</StatusDot>
            {text !== undefined && <span>{text.split(/\s+/).filter(Boolean).length.toLocaleString("vi-VN")} chữ</span>}
            {sourceName && <span>{sourceName}</span>}
            {hasText && <Pill badge={voiceCacheBadge(c, Date.now())} />}
            {c.speechEdited && <span>bản đọc sửa tay</span>}
            {c.notes.length > 0 && <span>{c.notes.join(", ")}</span>}
          </div>
          {audio && (
            <div className="drawer-player">
              <audio controls src={audioUrl(c.id, c.audioFile!)} />
              <button className="icon" aria-label="Mở thư mục audio" title="Mở thư mục audio" onClick={() => void run(() => api.openStoryFolder(slug))}><FolderOpen size={15} /></button>
            </div>
          )}
          {job?.status === "dang-lam" && (
            <div className="drawer-meta">
              <Progress ratio={job.total ? job.done / job.total : 0} />
              <span>đoạn {job.done}/{job.total}</span>
            </div>
          )}
          {job?.status === "loi" && job.error && <p className="error">{job.error}</p>}
          {c.conflict && (
            <div className="fetch-alert" role="alert">
              <span>Chương này đã được sửa trong n2a, và bản ở nguồn cũng đã đổi.</span>
              <button className="sm" onClick={() => resolve("source")}>Dùng bản từ nguồn</button>
              <button className="sm" onClick={() => resolve("mine")}>Giữ bản của tôi</button>
            </div>
          )}
          {c.fetch === "bi-khoa" && <p><button className="sm" onClick={retryLocked}>Thử mở lại</button></p>}
          {c.fetch === "loi-tai" && c.fetchError && <p className="error">{c.fetchError}</p>}
          {hasText ? (
            <>
              <div className="drawer-tabs" role="tablist">
                <button role="tab" aria-selected={tab === "read"} onClick={() => setTab("read")}>Đọc</button>
                <button role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>Sửa</button>
                <span className="grow" />
                <button className="link" onClick={() => guard(() => onCompare({ id: c.id, position: c.position, title: c.title, hasAudio: !!c.audioFile }))}>So sánh và sửa bản đọc</button>
              </div>
              {tab === "read" ? (
                <div className="drawer-text">{body}</div>
              ) : (
                <div className="drawer-edit">
                  <label className="field"><span>Tiêu đề</span><input value={title} onChange={(e) => setDraft({ ...mine, id: c.id, title: e.target.value })} /></label>
                  <label className="field col"><span>Nội dung</span><textarea rows={16} disabled={text === undefined} value={body} onChange={(e) => setDraft({ ...mine, id: c.id, text: e.target.value })} /></label>
                  {c.audioFile && <p className="muted">Lưu nội dung mới sẽ làm audio hiện có thành “lệch”.</p>}
                  <div className="actions">
                    <button className="ghost" onClick={() => (setDraft(null), setTab("read"))}>Huỷ</button>
                    <button className="primary" onClick={save}>Lưu</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="drawer-empty">
              <p>{c.fetch === "bi-khoa" ? `Chương này bị khoá trên ${sourceName ?? "trang nguồn"} nên n2a không tải được nội dung.` : "Chương này chưa được tải."}</p>
              {page && (
                <button onClick={() => void run(() => api.openSourcePage(slug, c.position))}><ExternalLink size={14} />Mở trên trang gốc</button>
              )}
              <p className="muted">Bạn có thể upload file .txt cho chương này (menu ⋯).</p>
            </div>
          )}
        </>
      )}
      {moveTo !== null && (
        <Modal title="Chuyển đến vị trí" onClose={() => setMoveTo(null)}>
          <form onSubmit={(e) => (e.preventDefault(), move())}>
            <label className="field"><span>Vị trí mới (1–{total})</span><input type="number" min={1} max={total} autoFocus value={moveTo} onChange={(e) => setMoveTo(e.target.value)} /></label>
            <div className="actions">
              <button type="button" className="ghost" onClick={() => setMoveTo(null)}>Huỷ</button>
              <button type="submit" className="primary">Chuyển</button>
            </div>
          </form>
        </Modal>
      )}
    </Drawer>
  );
}
