// "Tạo ảnh bìa" (spec 2026-12-03-anh-bia-ai): the AI draws a few covers, the user picks one. Nothing is saved here:
// the picked image becomes the story form's thumbnail and is saved with it.
import { ChevronDown, ChevronRight, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import { Modal, useCloseGuard, useUi } from "./ui";
import { closeMessage } from "./view";

export type CoverImage = { path: string; dataUrl: string };

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

export function CoverDialog({
  name,
  description,
  onPick,
  onClose,
}: {
  name: string;
  description: string;
  onPick: (img: CoverImage) => void;
  onClose: () => void;
}) {
  const { notify } = useUi();
  const [style, setStyle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [edited, setEdited] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [count, setCount] = useState(2);
  const [images, setImages] = useState<CoverImage[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  // The cancel button takes the place of "Tạo ảnh": for a moment it ignores clicks, so a double click on "Tạo ảnh"
  // does not land on it and throw away a request that is already sent (and may be billed).
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!running) return setArmed(false);
    const t = setTimeout(() => setArmed(true), 700);
    return () => clearTimeout(t);
  }, [running]);
  // The id of the call in flight; null once it finished or was cancelled, so a late answer is dropped.
  const live = useRef<string | null>(null);
  const imagesRef = useRef<CoverImage[]>([]);
  imagesRef.current = images;

  const rebuild = () =>
    api.coverPrompt({ name, description, style }).then(
      (p) => (setPrompt(p), setEdited(false)),
      (e) => notify(errorText(e), "error"),
    );
  useEffect(() => {
    if (!edited) void rebuild();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, description, style]);

  // Closing the window mid-call must not leave the call running.
  useEffect(
    () => () => {
      if (live.current) void api.cancelAi(live.current);
    },
    [],
  );

  const discard = (imgs: CoverImage[]) => {
    if (imgs.length > 0) void api.discardCovers(imgs.map((i) => i.path)).catch(() => {});
  };

  const generate = async () => {
    if (live.current !== null) return;
    const id = newId();
    discard(imagesRef.current);
    setImages([]);
    setSelected(null);
    live.current = id;
    setRunning(true);
    try {
      const r = await api.generateCovers({ prompt, count }, id);
      if (live.current !== id) return discard(r.images);
      setImages(r.images);
      if (r.warning) notify(r.warning, "warn");
      setSelected(r.images.length === 1 ? 0 : null);
    } catch (e) {
      if (live.current === id) notify(errorText(e), "error");
    } finally {
      if (live.current === id) {
        live.current = null;
        setRunning(false);
      }
    }
  };

  const cancelRun = () => {
    const id = live.current;
    live.current = null;
    setRunning(false);
    if (id) void api.cancelAi(id);
  };

  const close = () => {
    cancelRun();
    discard(imagesRef.current);
    onClose();
  };
  const guard = useCloseGuard(images.length > 0 || running, closeMessage("cover", { images: images.length, running }));

  const use = () => {
    if (selected === null) return;
    const img = images[selected]!;
    discard(images.filter((_, i) => i !== selected));
    onPick(img);
  };

  return (
    <Modal title="Tạo ảnh bìa" onClose={() => guard(close)} wide>
      <div className="form">
        <label className="field">
          <span>Phong cách</span>
          <input value={style} onChange={(e) => setStyle(e.target.value)} placeholder="ví dụ: tranh thuỷ mặc, tông xanh" />
        </label>
        <button type="button" className="ghost cover-prompt-toggle" aria-expanded={showPrompt} onClick={() => setShowPrompt(!showPrompt)}>
          {showPrompt ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          Yêu cầu gửi cho AI{showPrompt ? "" : " (bấm để xem và sửa)"}
        </button>
        {showPrompt && (
          <label className="field">
            <span>Yêu cầu</span>
            <textarea rows={6} value={prompt} onChange={(e) => (setPrompt(e.target.value), setEdited(true))} aria-label="Yêu cầu gửi cho AI" />
          </label>
        )}
        {showPrompt && edited && (
          <p>
            <button type="button" className="link" onClick={() => void rebuild()}>
              Dựng lại từ phong cách
            </button>
          </p>
        )}
        <div className="cover-bar">
          <label className="field cover-count">
            <span>Số ảnh</span>
            <select value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={running}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <span className="grow" />
          {running ? (
            <>
              <span className="muted cover-running"><LoaderCircle size={14} className="spin" aria-hidden="true" /> Đang tạo ảnh…</span>
              <button type="button" disabled={!armed} onClick={cancelRun}>Huỷ tạo ảnh</button>
            </>
          ) : (
            <button type="button" className={images.length ? "" : "primary"} disabled={prompt.trim() === ""} onClick={() => void generate()}>
              {images.length ? <RefreshCw size={14} aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              {images.length ? "Tạo lại" : "Tạo ảnh"}
            </button>
          )}
        </div>
        {images.length > 0 && (
          <ul className="cover-grid" aria-label="Ảnh đã tạo">
            {images.map((img, i) => (
              <li key={img.path}>
                <button type="button" className="cover-option" aria-pressed={selected === i} aria-label={`Ảnh ${i + 1}`} onClick={() => setSelected(i)}>
                  <img className="thumb" src={img.dataUrl} alt={`Ảnh bìa ${i + 1}`} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          <button type="button" className="ghost" onClick={() => guard(close)}>Huỷ</button>
          <button type="button" className="primary" disabled={selected === null || running} onClick={use}>Dùng ảnh đã chọn</button>
        </div>
      </div>
    </Modal>
  );
}
