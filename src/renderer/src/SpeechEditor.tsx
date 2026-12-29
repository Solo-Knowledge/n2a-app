// The compare page: the chapter's text beside what is sent to the voice service, both editable
// (spec 2026-12-28-ban-doc-tts). The editors live in speech-merge.ts; this holds the buttons, conflicts and saving.
// It is a page next to the menu, not a dialog; `data-holds-text` tells the update banner not to restart the app under it.
import { ArrowDown, ArrowLeft, ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import { openSpeechMerge, type SpeechMerge, type SpeechStatus } from "./speech-merge";
import { MenuToggle, useNarrowLimit } from "./menu";
import { useCloseGuard, useLayer, useLeaveGuard, useUi } from "./ui";
import { chapterHeading, closeMessage } from "./view";

export function SpeechEditor({ chapterId, position, title, hasAudio, onClose }: { chapterId: number; position: number; title: string; hasAudio: boolean; onClose: () => void }) {
  const { notify } = useUi();
  useNarrowLimit(1200);
  const host = useRef<HTMLDivElement>(null);
  const merge = useRef<SpeechMerge | null>(null);
  const token = useRef("");
  const [status, setStatus] = useState<SpeechStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const ask = useCloseGuard(true, closeMessage("chapter"));
  // The cached status lags typing by the sync delay, so ask the editor itself.
  const guard = (go: () => void) => ((merge.current?.dirty() ?? status?.dirty ?? false) ? ask(go) : go());
  const close = () => guard(onClose);
  // Leaving through the menu or the queue asks first too; the only place that holds unsaved text now.
  useLeaveGuard(guard);
  const isTop = useLayer();
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && isTop() && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isTop]);

  useEffect(() => {
    let live = true;
    api.chapterReading(chapterId).then(
      (r) => {
        if (!live) return;
        token.current = r.token;
        merge.current = openSpeechMerge(host.current!, r, setStatus);
      },
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
      merge.current?.destroy();
      merge.current = null;
    };
  }, [chapterId]);

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.saveReading(chapterId, { ...merge.current!.value(), token: token.current });
      notify(r.state === "lech" ? "Đã lưu bản đọc. Audio hiện có đã lệch, hãy tạo lại." : "Đã lưu bản đọc.");
      onClose();
    } catch (e) {
      notify(errorText(e), "error");
      setSaving(false);
    }
  };

  return (
    <main className="compare" aria-label="So sánh và sửa bản đọc" data-holds-text="">
      <div className="compare-top">
        <MenuToggle />
        <button className="ghost icon" aria-label="Quay lại chương" title="Quay lại chương" onClick={close}><ArrowLeft size={18} /></button>
        <h1>{chapterHeading(position, title)}</h1>
        <span className="grow" />
        {hasAudio && status?.dirty && <span className="muted">Lưu sẽ làm audio hiện có thành “lệch”.</span>}
        <button className="ghost" onClick={close}>Huỷ</button>
        <button className="primary" disabled={!status?.dirty || saving} onClick={() => void save()}>Lưu</button>
      </div>
      <div className="speech-bar">
        <button className="sm" disabled={!status?.differences} onClick={() => merge.current?.previous()}><ArrowUp size={14} />Chỗ trước</button>
        <button className="sm" disabled={!status?.differences} onClick={() => merge.current?.next()}><ArrowDown size={14} />Chỗ sau</button>
        <button className="sm" aria-pressed={onlyChanges} disabled={!status} onClick={() => { merge.current?.onlyChanges(!onlyChanges); setOnlyChanges(!onlyChanges); }}>Chỉ hiện chỗ khác</button>
        {status && (
          <span className="muted" role="status">
            {status.auto} tự chuẩn hoá · {status.edits} sửa tay
            {status.conflicts.length > 0 && <> · <button className="link" onClick={() => merge.current?.showConflict()}>{status.conflicts.length} chỗ cần chọn</button></>}
          </span>
        )}
        <button className="sm" disabled={!status || (status.edits === 0 && status.conflicts.length === 0)} onClick={() => merge.current?.dropEdits()}>Bỏ hết sửa tay</button>
        <span className="grow" />
        <span className="muted">Dòng vàng là dòng sửa tay, dòng xanh là dòng app tự chuẩn hoá. Ở bản gửi TTS, mỗi dòng là một đoạn.</span>
      </div>
      <div className="speech-heads"><span>Văn bản gốc</span><span>Bản gửi TTS</span></div>
      {error ? <p className="error">{error}</p> : <div ref={host} className="speech-host" />}
    </main>
  );
}
