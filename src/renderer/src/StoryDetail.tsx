import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Cover } from "./Cover";
import { Modal, useUi } from "./ui";
import { storyDetailLine } from "./view";

/** The detail of one story from a source: save it into the library, or open it when it is already there. */
export function StoryDetail({ sourceId, url, onClose, openStory }: { sourceId: string; url: string; onClose: () => void; openStory: (slug: string) => void }) {
  const { notify } = useUi();
  type Info = Awaited<ReturnType<typeof api.discoverStory>>;
  const [info, setInfo] = useState<Info>();
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  // Loaded once per (source, url) and on "Thử lại": a story from a source must not be refetched on every app event.
  useEffect(() => {
    let live = true;
    setInfo(undefined);
    setError(null);
    api.discoverStory(sourceId, url).then(
      (d) => live && setInfo(d),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [sourceId, url, tries]);
  const reload = useCallback(() => setTries((n) => n + 1), []);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.discoverSave(sourceId, url);
      r.warnings.forEach((w) => notify(w, "warn"));
      setInfo((i) => (i ? { ...i, savedSlug: r.slug } : i));
      onClose();
      openStory(r.slug);
    } catch (e) {
      notify(errorText(e), "error");
      setSaving(false);
    }
  };
  return (
    <Modal title={info?.name ?? "Chi tiết truyện"} onClose={onClose} wide>
      {!info && !error && <p className="muted">Đang tải…</p>}
      {error && (
        <>
          <p className="warn-text">{error}</p>
          <div className="actions"><button onClick={reload}>Thử lại</button></div>
        </>
      )}
      {info && (
        <div className="story-detail">
          <Cover url={info.cover} />
          <div className="story-detail-body">
            <h3>{info.name}</h3>
            <p className="muted">{storyDetailLine(info)}</p>
            <p>Chỉ tải chương miễn phí (thường khoảng 20 chương đầu).</p>
            {info.description && <p className="story-detail-desc">{info.description}</p>}
            {info.savedSlug ? (
              <p className="actions start">
                <span>Đã lưu</span>
                <button className="primary" onClick={() => (onClose(), openStory(info.savedSlug!))}>Mở truyện</button>
              </p>
            ) : (
              <div className="actions start">
                <button className="primary" disabled={saving} onClick={save}>Lưu vào thư viện</button>
              </div>
            )}
          </div>
        </div>
      )}
      {info && <div className="actions"><button className="ghost" onClick={onClose}>Đóng</button></div>}
    </Modal>
  );
}
