import { Image as ImageIcon } from "lucide-react";
import { useState } from "react";
import { api, errorText } from "./api";
import { Modal, useUi } from "./ui";

// The two Vietnamese voices the app knows (the full list needs the network and stays out of 3a, spec 2).
const VOICES = [
  { id: "vi-VN-HoaiMyNeural", label: "HoaiMy (nữ)" },
  { id: "vi-VN-NamMinhNeural", label: "NamMinh (nam)" },
];

export type StoryForEdit = { slug: string; name: string; sourceUrl: string | null; voice: string | null; rate: number | null; thumbnailGenerated: boolean };

const imgPath = (e: React.DragEvent): string | undefined => {
  const f = e.dataTransfer.files[0];
  return f ? window.n2a.pathForFile(f) : undefined;
};

function ImagePick({ label, value, onChange }: { label: string; value: string | undefined; onChange: (p: string | undefined) => void }) {
  return (
    <div className="field" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), onChange(imgPath(e) ?? value))}>
      <span>{label}</span>
      <span className="image-pick">
        <ImageIcon size={18} aria-hidden="true" />
        <span className="muted image-pick-name">{value ? value.split(/[\\/]/).pop() : "chưa chọn (JPG, PNG, GIF; có thể kéo thả vào đây)"}</span>
        <button type="button" className="sm" onClick={async () => onChange((await api.pickImage()) ?? value)}>Chọn ảnh…</button>
      </span>
    </div>
  );
}

/** Add (no `story`) or edit a story (spec 3.3). */
export function StoryDialog({ story, onClose }: { story?: StoryForEdit; onClose: (slug?: string) => void }) {
  const { notify, confirm } = useUi();
  const [name, setName] = useState(story?.name ?? "");
  const [slug, setSlug] = useState("");
  const [url, setUrl] = useState(story?.sourceUrl ?? "");
  const [thumb, setThumb] = useState<string>();
  const [bg, setBg] = useState<string>();
  const [bgFromThumb, setBgFromThumb] = useState(false);
  const initialVoice = story?.voice ?? "";
  const known = VOICES.some((v) => v.id === initialVoice);
  const [voiceMode, setVoiceMode] = useState<string>(initialVoice === "" ? "" : known ? initialVoice : "custom");
  const [custom, setCustom] = useState(known ? "" : initialVoice);
  const [rate, setRate] = useState(story?.rate === null || story?.rate === undefined ? "" : String(story.rate));
  const [busy, setBusy] = useState(false);
  const voice = voiceMode === "custom" ? custom.trim() : voiceMode;

  const rateValue = rate.trim() === "" ? null : Number(rate);
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    try {
      if (rateValue !== null && !Number.isFinite(rateValue)) throw new Error("Tốc độ phải là số.");
      if (!story) {
        if (!thumb && !(await confirm("Chưa chọn thumbnail: app sẽ tự tạo ảnh có tên truyện. Tiếp tục?", "Tiếp tục"))) return;
        const r = await api.addStory({ name, slug: slug || undefined, sourceUrl: url || undefined, thumbnail: thumb, background: bg, voice: voice || undefined, rate: rateValue ?? undefined });
        r.warnings.forEach((w) => notify(w, "warn"));
        notify(`Đã thêm truyện “${r.name}”.`);
        onClose(r.slug);
      } else {
        const patch = {
          name, sourceUrl: url, thumbnail: thumb, background: bg, backgroundFromThumbnail: bgFromThumb || undefined,
          voice: voice === "" ? null : voice, rate: rateValue,
        };
        const same = (voice === "" ? null : voice) === story.voice && rateValue === story.rate;
        const { affectedChapters } = await api.previewStory(story.slug, { ...(same ? {} : { voice: patch.voice, rate: patch.rate }), background: !!bg || bgFromThumb });
        if (affectedChapters > 0 && !(await confirm(`${affectedChapters} chương đã có video sẽ bị đánh dấu cũ (lệch). Tiếp tục?`, "Lưu"))) return;
        const r = await api.setStory(story.slug, patch);
        r.warnings.forEach((w) => notify(w, "warn"));
        notify("Đã lưu truyện.");
        onClose(r.slug);
      }
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={story ? "Sửa truyện" : "Thêm truyện"} onClose={() => onClose()} wide>
      <form onSubmit={submit} className="form">
        <label className="field"><span>Tên truyện</span><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></label>
        <label className="field"><span>URL nguồn</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="(không bắt buộc)" /></label>
        {!story && <label className="field"><span>Slug</span><input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="để trống thì tự tạo từ tên" /></label>}
        <ImagePick label="Thumbnail" value={thumb} onChange={setThumb} />
        {!story && !thumb && <p className="muted">Không chọn thumbnail thì app tự tạo ảnh tên truyện.</p>}
        <ImagePick label="Nền video" value={bg} onChange={(p) => (setBg(p), p && setBgFromThumb(false))} />
        {!story && !bg && <p className="muted">Không chọn nền thì nền là bản sao của thumbnail.</p>}
        {story && (
          <label className="check">
            <input type="checkbox" checked={bgFromThumb} disabled={!!bg} onChange={(e) => setBgFromThumb(e.target.checked)} /> Dùng thumbnail làm nền video
          </label>
        )}
        <div className="two">
          <label className="field">
            <span>Giọng</span>
            <select value={voiceMode} onChange={(e) => setVoiceMode(e.target.value)}>
              <option value="">Theo mặc định</option>
              {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              <option value="custom">Nhập mã giọng…</option>
            </select>
          </label>
          <label className="field"><span>Tốc độ</span><input value={rate} onChange={(e) => setRate(e.target.value)} placeholder="để trống = theo mặc định (1.0 = bình thường)" inputMode="decimal" /></label>
        </div>
        {voiceMode === "custom" && <label className="field"><span>Mã giọng</span><input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="vi-VN-…Neural" /></label>}
        <div className="actions">
          <button type="button" className="ghost" onClick={() => onClose()}>Huỷ</button>
          <button className="primary" disabled={busy || name.trim() === ""}>{story ? "Lưu" : "Thêm truyện"}</button>
        </div>
      </form>
    </Modal>
  );
}
