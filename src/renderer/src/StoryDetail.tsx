import { X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Cover } from "./Cover";
import { Drawer } from "./kit";
import { useUi } from "./ui";
import { storyDetailLine } from "./view";

/** The detail of one story from a source: save it into the library, or open it when it is already there. */
export function StoryDetail({ sourceId, sourceName, url, onClose, openStory }: { sourceId: string; sourceName: string; url: string; onClose: () => void; openStory: (slug: string) => void }) {
  const { notify } = useUi();
  type Info = Awaited<ReturnType<typeof api.discoverStory>>;
  const [info, setInfo] = useState<Info>();
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  // A failed save stays in the pane with "Thử lại" (the stop of a source is no reason to hide it in a toast).
  const [saveError, setSaveError] = useState<string | null>(null);
  // Loaded once per (source, url) and on "Thử lại": a story from a source must not be refetched on every app event.
  useEffect(() => {
    let live = true;
    setInfo(undefined);
    setError(null);
    setSaveError(null);
    api.discoverStory(sourceId, url).then(
      (d) => live && setInfo(d),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [sourceId, url, tries]);
  // "Thử lại": the source's IP may be used again at once (a fault it had ends early), then the call is made again.
  const retrySource = useCallback(() => api.retrySource(sourceId).catch(() => {}), [sourceId]);
  const reload = useCallback(() => void retrySource().then(() => setTries((n) => n + 1)), [retrySource]);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const r = await api.discoverSave(sourceId, url);
      r.warnings.forEach((w) => notify(w, "warn"));
      setInfo((i) => (i ? { ...i, savedSlug: r.slug } : i));
      onClose();
      openStory(r.slug);
    } catch (e) {
      setSaveError(errorText(e));
      setSaving(false);
    }
  };
  const footer = !info ? null : info.savedSlug ? (
    <>
      <span className="muted">Đã lưu</span>
      <button className="primary" onClick={() => (onClose(), openStory(info.savedSlug!))}>Mở truyện</button>
    </>
  ) : (
    <button className="primary grow" disabled={saving} onClick={save}>Lưu vào thư viện</button>
  );
  return (
    <Drawer label={info?.name ?? "Chi tiết truyện"} onClose={onClose} footer={footer}>
      <div className="drawer-top">
        <span className="grow" />
        <button className="ghost icon" aria-label="Đóng" onClick={onClose}><X size={16} /></button>
      </div>
      {!info && !error && <p className="muted">Đang tải…</p>}
      {error && (
        <>
          <p className="warn-text">{error}</p>
          <div className="actions start"><button onClick={reload}>Thử lại</button></div>
        </>
      )}
      {info && (
        <div className="story-detail">
          <div className="story-detail-head">
            <Cover url={info.cover} />
            <h2>{info.name}</h2>
          </div>
          <p className="muted">{storyDetailLine(info)}</p>
          <dl className="facts">
            <dt>Nguồn</dt>
            <dd>{sourceName}</dd>
            <dt>Số chương</dt>
            <dd>{info.chaptersApprox ? "khoảng " : ""}{info.chapters.toLocaleString("vi-VN")}</dd>
          </dl>
          {saveError && (
            <div className="fetch-state error" role="alert">
              <p className="source-line grow">{saveError}</p>
              <button className="sm" disabled={saving} onClick={() => void retrySource().then(save)}>Thử lại</button>
            </div>
          )}
          {info.notice && <p className="callout">{info.notice}</p>}
          {info.description && <p className="pre">{info.description}</p>}
        </div>
      )}
    </Drawer>
  );
}
