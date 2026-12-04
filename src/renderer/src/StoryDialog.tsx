import { Image as ImageIcon, LoaderCircle, Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import { CoverDialog, type CoverImage } from "./CoverDialog";
import { Modal, useCloseGuard, useUi } from "./ui";
import {
  backgroundPreview,
  bgFromThumbSend,
  bgHint,
  closeMessage,
  imageDataError,
  isImagePath,
  lagReasons,
  providerLabel,
  showClearImage,
  type StoryFormState,
  storyFormControls,
  storyFormDirty,
  summaryAction,
  thumbWillChange,
  voiceLabel,
  voiceName,
} from "./view";

type Voice = Awaited<ReturnType<typeof api.providerVoices>>[number];
type Group = { name: string; label: string; voices: Voice[] };

// Shown when Edge's own voice list cannot be loaded (no network), so a story can still pick one of the two usual voices.
const EDGE_FALLBACK: Voice[] = [
  { id: "vi-VN-HoaiMyNeural", name: "HoaiMy", language: "vi-VN", gender: "Female" },
  { id: "vi-VN-NamMinhNeural", name: "NamMinh", language: "vi-VN", gender: "Male" },
];

const CUSTOM = "__custom";
/** A select value is "<provider>/<voice>"; a voice id may hold "/" (OpenAI's "tts-1-hd/nova"), a provider name never does. */
const keyOf = (provider: string, voice: string) => `${provider}/${voice}`;
const splitKey = (k: string) => ({ provider: k.slice(0, k.indexOf("/")), voice: k.slice(k.indexOf("/") + 1) });

export type StoryForEdit = {
  slug: string;
  name: string;
  sourceUrl: string | null;
  provider: string | null;
  voice: string | null;
  rate: number | null;
  thumbnailGenerated: boolean;
  description: string | null;
  /** Only its length is used: "Tóm tắt từ các chương" needs at least one chapter. */
  chapterList: unknown[];
  backgroundFromThumbnail: boolean;
  /** Chapters that already have a video: the hint under the background box counts them. */
  videoCount: number;
};

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

const imgPath = (e: React.DragEvent): string | undefined => {
  const f = e.dataTransfer.files[0];
  return f ? window.n2a.pathForFile(f) : undefined;
};

function ImagePick({
  label,
  value,
  shown,
  extra,
  onChange,
  onClear,
}: {
  label: string;
  value: string | undefined;
  /** Text in place of the file name (an AI cover lives in a temp file with a meaningless name). */
  shown?: string;
  extra?: ReactNode;
  onChange: (p: string | undefined) => void;
  /** Drops the picked file again (the saved image shows once more). */
  onClear?: () => void;
}) {
  const { notify } = useUi();
  // Every path (drop, dialog even with its filter off) goes through the extension check; a wrong one leaves the field as it was.
  const accept = (p: string | undefined | null) => {
    if (!p) return;
    if (!isImagePath(p)) return notify("Chỉ nhận ảnh JPG, PNG hoặc GIF.", "error");
    onChange(p);
  };
  return (
    <div className="field" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), accept(imgPath(e)))}>
      <span>{label}</span>
      <span className="image-pick">
        <ImageIcon size={18} aria-hidden="true" />
        <span className="muted image-pick-name">{shown ?? (value ? value.split(/[\\/]/).pop() : "chưa chọn (JPG, PNG, GIF; có thể kéo thả vào đây)")}</span>
        <button type="button" className="sm" onClick={async () => accept(await api.pickImage())}>Chọn ảnh…</button>
        {showClearImage(value, !!onClear) && <button type="button" className="sm" onClick={onClear}>Bỏ ảnh đã chọn</button>}
        {extra}
      </span>
    </div>
  );
}

/** The picked file as a data URL for the preview (null while loading, or when it cannot be read: the form stays usable). A late answer for an older pick is dropped. */
function useImageData(path: string | undefined, ai: CoverImage | null): { url: string | null; error: string | null } {
  const [url, setUrl] = useState<{ path: string; data: string | null; error: string | null } | null>(null);
  const aiUrl = ai && path === ai.path ? ai.dataUrl : null;
  useEffect(() => {
    if (!path || aiUrl) return;
    let live = true;
    api
      .imageData(path)
      .then((data) => live && setUrl({ path, data, error: null }))
      // main says why in Vietnamese (WebP, too big, not an image); the form shows it under the box
      .catch((e) => live && setUrl({ path, data: null, error: imageDataError(errorText(e)) ?? "Không đọc được ảnh." }));
    return () => {
      live = false;
    };
  }, [path, aiUrl]);
  if (!path) return { url: null, error: null };
  if (aiUrl) return { url: aiUrl, error: null };
  return url?.path === path ? { url: url.data, error: url.error } : { url: null, error: null };
}

/** A preview that disappears when the bytes are not an image the browser can decode (a text file renamed to .png). */
function Preview({ src, alt }: { src: string; alt: string }) {
  const [bad, setBad] = useState(false);
  return bad ? null : <img className="thumb cover-preview" src={src} alt={alt} onError={() => setBad(true)} />;
}

/** Add (no `story`) or edit a story (spec 3.3). */
export function StoryDialog({ story, onClose }: { story?: StoryForEdit; onClose: (slug?: string) => void }) {
  const { notify, confirm } = useUi();
  const [name, setName] = useState(story?.name ?? "");
  const initialPick = story?.provider && story.voice ? keyOf(story.provider, story.voice) : "";
  const initialRate = story?.rate === null || story?.rate === undefined ? "" : String(story.rate);
  const [slug, setSlug] = useState("");
  const [url, setUrl] = useState(story?.sourceUrl ?? "");
  const [thumb, setThumb] = useState<string>();
  const [bg, setBg] = useState<string>();
  const [bgFromThumb, setBgFromThumb] = useState(story?.backgroundFromThumbnail ?? false);
  // "" = follow the default, CUSTOM = typed by hand, else "<provider>/<voice>" from a list.
  const current = story?.provider && story.voice ? { provider: story.provider, voice: story.voice } : null;
  const [pick, setPick] = useState<string>(initialPick);
  const [customProvider, setCustomProvider] = useState(current?.provider ?? "edge");
  const [customVoice, setCustomVoice] = useState("");
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [rate, setRate] = useState(initialRate);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false); // set at once, before React shows `busy`: a double click cannot send twice
  const [desc, setDesc] = useState(story?.description ?? "");
  const descRef = useRef(desc);
  descRef.current = desc;
  // The summary call in flight (its id), or null; a late answer after a cancel is dropped.
  const [summarizing, setSummarizing] = useState<string | null>(null);
  const summaryId = useRef<string | null>(null);
  const [coverOpen, setCoverOpen] = useState(false);
  // The AI cover picked for this form: a temp file, removed once the form closes (saved or not).
  const [aiThumb, setAiThumb] = useState<CoverImage | null>(null);
  const aiThumbRef = useRef<CoverImage | null>(null);
  aiThumbRef.current = aiThumb;
  const dropAiThumb = (img: CoverImage | null) => {
    if (img) void api.discardCovers([img.path]).catch(() => {});
  };
  const initial: StoryFormState = {
    name: story?.name ?? "",
    description: story?.description ?? "",
    sourceUrl: story?.sourceUrl ?? "",
    pick: initialPick,
    customVoice: "",
    rate: initialRate,
    thumb: undefined,
    bg: undefined,
    bgFromThumb: story?.backgroundFromThumbnail ?? false,
    aiThumb: false,
  };
  const dirty = storyFormDirty(initial, { name, description: desc, sourceUrl: url, pick, customVoice, rate, thumb, bg, bgFromThumb, aiThumb: aiThumb !== null });
  const guardClose = useCloseGuard(dirty && !busy, closeMessage("story", { aiThumb: aiThumb !== null }));
  const controls = storyFormControls({ busy, name });
  const close = (slug?: string, saved = false) => {
    // While a save is running the form stays: closing would delete a temp image that setStory may still be reading.
    if (busy && !saved) return;
    if (summaryId.current) void api.cancelAi(summaryId.current);
    dropAiThumb(aiThumbRef.current);
    onClose(slug);
  };

  const summarize = async () => {
    if (!story) return;
    if (summaryId.current) {
      void api.cancelAi(summaryId.current);
      summaryId.current = null;
      setSummarizing(null);
      return;
    }
    const id = newId();
    const descAtStart = descRef.current;
    summaryId.current = id;
    setSummarizing(id);
    try {
      const r = await api.summarizeStory(story.slug, id);
      if (summaryId.current !== id) return;
      summaryId.current = null;
      setSummarizing(null);
      // Read after the wait: whatever was typed in the meantime must not be overwritten silently.
      const action = summaryAction({ descAtStart, descNow: descRef.current });
      if (action === "ask" && !(await confirm("Thay mô tả hiện tại bằng bản tóm tắt?", "Thay"))) return;
      setDesc(r.description);
    } catch (e) {
      if (summaryId.current === id) notify(errorText(e), "error");
    } finally {
      if (summaryId.current === id) {
        summaryId.current = null;
        setSummarizing(null);
      }
    }
  };

  // What is saved now (editing only); a file that is gone is just no preview.
  const [savedThumb, setSavedThumb] = useState<string | null>(null);
  const [savedBg, setSavedBg] = useState<string | null>(null);
  const slugOfStory = story?.slug;
  useEffect(() => {
    if (!slugOfStory) return;
    let live = true;
    api.thumbnail(slugOfStory).then((d) => live && setSavedThumb(d)).catch(() => {});
    api.storyBackground(slugOfStory).then((d) => live && setSavedBg(d)).catch(() => {});
    return () => {
      live = false;
    };
  }, [slugOfStory]);
  const { url: pickedThumbUrl, error: thumbError } = useImageData(thumb, aiThumb);
  const { url: pickedBgUrl, error: bgError } = useImageData(bg, null);
  // A path is chosen: show its image, or nothing while it loads or when it is not a readable image; never the saved one.
  const thumbShown = thumb ? pickedThumbUrl : savedThumb;
  const bgFollows = bgFromThumb || (!story && !bg);
  const bgShown = bg ? pickedBgUrl : bgFollows && thumb && !thumbShown ? null : backgroundPreview({ picked: pickedBgUrl, fromThumb: bgFollows, thumb: thumbShown, saved: savedBg });

  const pickThumb = (p: string | undefined) => {
    if (p !== aiThumb?.path) {
      dropAiThumb(aiThumb);
      setAiThumb(null);
    }
    setThumb(p);
  };
  // The voices of every TTS provider (Edge, then the custom ones; never an image provider): one that fails to load is left out.
  useEffect(() => {
    let live = true;
    void (async () => {
      const ready = (await api.providers()).filter((p) => p.kind === "tts");
      const loaded = await Promise.all(
        ready.map(async (p): Promise<Group | null> => {
          try {
            return { name: p.id, label: p.label, voices: await api.providerVoices(p.id) };
          } catch {
            return p.id === "edge" ? { name: p.id, label: p.label, voices: EDGE_FALLBACK } : null;
          }
        }),
      );
      if (live) setGroups(loaded.filter((g): g is Group => g !== null));
    })().catch(() => live && setGroups([{ name: "edge", label: "Edge", voices: EDGE_FALLBACK }]));
    return () => {
      live = false;
    };
  }, []);

  const pair = pick === "" ? null : pick === CUSTOM ? { provider: customProvider, voice: customVoice.trim() } : splitKey(pick);
  const listed = (groups ?? []).some((g) => g.voices.some((v) => keyOf(g.name, v.id) === pick));
  const customProviders = [...new Set([...(groups ?? []).map((g) => g.name), customProvider])];
  const labels = Object.fromEntries((groups ?? []).map((g) => [g.name, g.label]));

  const bgHintText = story
    ? bgHint({ checked: bgFromThumb, thumbChanged: thumbWillChange({ picked: thumb !== undefined, generated: story.thumbnailGenerated, oldName: story.name, newName: name }), videos: story.videoCount })
    : null;
  // A picked file that cannot be shown (not an image, too big) counts as not picked: it is never sent to be saved.
  const thumbOk = thumbError ? undefined : thumb;
  const bgOk = bgError ? undefined : bg;
  const rateValue = rate.trim() === "" ? null : Number(rate);
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy || sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      if (rateValue !== null && !Number.isFinite(rateValue)) throw new Error("Tốc độ phải là số.");
      if (pair && pair.voice === "") throw new Error("Hãy nhập mã giọng.");
      if (!story) {
        if (!thumb && !(await confirm("Chưa chọn thumbnail: app sẽ tự tạo ảnh có tên truyện. Tiếp tục?", "Tiếp tục"))) return;
        const r = await api.addStory({ name, slug: slug || undefined, sourceUrl: url || undefined, description: desc, thumbnail: thumbOk, background: bgOk, provider: pair?.provider, voice: pair?.voice, rate: rateValue ?? undefined });
        r.warnings.forEach((w) => notify(w, "warn"));
        notify(`Đã thêm truyện “${r.name}”.`);
        close(r.slug, true);
      } else {
        const thumbChanged = thumbWillChange({ picked: thumb !== undefined, generated: story.thumbnailGenerated, oldName: story.name, newName: name });
        const patch = {
          name, sourceUrl: url, description: desc, thumbnail: thumbOk, background: bgOk,
          backgroundFromThumbnail: bgFromThumbSend({ saved: story.backgroundFromThumbnail, checked: bgFromThumb, thumbChanged }),
          // the pair goes whole: both null = follow the default
          provider: pair?.provider ?? null, voice: pair?.voice ?? null, rate: rateValue,
        };
        const same = (pair?.provider ?? null) === story.provider && (pair?.voice ?? null) === story.voice && rateValue === story.rate;
        const { affectedChapters } = await api.previewStory(story.slug, { ...(same ? {} : { provider: patch.provider, voice: patch.voice, rate: patch.rate }), background: !!bgOk || patch.backgroundFromThumbnail === true });
        const why = lagReasons({ voice: !same, background: !!bgOk || patch.backgroundFromThumbnail === true });
        if (affectedChapters > 0 && !(await confirm(`${affectedChapters} chương đã có video sẽ bị đánh dấu cũ (lệch)${why ? ` ${why}` : ""}. Tiếp tục?`, "Lưu"))) return;
        const r = await api.setStory(story.slug, patch);
        r.warnings.forEach((w) => notify(w, "warn"));
        notify("Đã lưu truyện.");
        close(r.slug, true);
      }
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal title={story ? "Sửa truyện" : "Thêm truyện"} onClose={() => guardClose(() => close())} wide>
      <form onSubmit={submit} className="form">
        <label className="field"><span>Tên truyện</span><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></label>
        <label className="field">
          <span>Mô tả</span>
          <textarea rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="(không bắt buộc) bối cảnh, nhân vật chính, mâu thuẫn chính" />
        </label>
        {story && story.chapterList.length > 0 && (
          <p>
            <button type="button" className="sm" onClick={() => void summarize()}>
              {summarizing ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              {summarizing ? "Huỷ tóm tắt" : "Tóm tắt từ các chương"}
            </button>
          </p>
        )}
        <label className="field"><span>URL nguồn</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="(không bắt buộc)" /></label>
        {!story && <label className="field"><span>Slug</span><input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="để trống thì tự tạo từ tên" /></label>}
        <ImagePick
          label="Thumbnail"
          value={thumb}
          shown={aiThumb && thumb === aiThumb.path ? "ảnh bìa tạo bằng AI" : undefined}
          onChange={pickThumb}
          onClear={() => pickThumb(undefined)}
          extra={
            <button type="button" className="sm" disabled={name.trim() === ""} onClick={() => setCoverOpen(true)}>
              <Sparkles size={14} aria-hidden="true" /> Tạo bằng AI
            </button>
          }
        />
        {thumb && thumbError && <p className="error">{thumbError}</p>}
        {thumbShown && <Preview key={`t:${thumb ?? "saved"}`} src={thumbShown} alt="Thumbnail" />}
        {!story && !thumb && <p className="muted">Không chọn thumbnail thì app tự tạo ảnh tên truyện.</p>}
        <ImagePick label="Nền video" value={bg} onChange={(p) => (setBg(p), p && setBgFromThumb(false))} onClear={() => setBg(undefined)} />
        {bg && bgError && <p className="error">{bgError}</p>}
        {bgShown && <Preview key={`b:${bg ?? (bgFollows ? `thumb:${thumb ?? "saved"}` : "saved")}`} src={bgShown} alt="Nền video" />}
        {!story && !bg && <p className="muted">Không chọn nền thì nền là bản sao của thumbnail.</p>}
        {story && (
          <label className="check">
            <input type="checkbox" checked={bgFromThumb} disabled={!!bg} onChange={(e) => setBgFromThumb(e.target.checked)} /> Dùng thumbnail làm nền video
          </label>
        )}
        {story && !bg && bgHintText && <p className="muted">{bgHintText}</p>}
        <div className="two">
          <label className="field">
            <span>Giọng</span>
            <select value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Theo mặc định</option>
              {/* the story's own voice while the lists load, or when its provider has no list now */}
              {current && pick === keyOf(current.provider, current.voice) && !listed && <option value={pick}>{voiceLabel(current.provider, current.voice, labels)}</option>}
              {groups?.map((g) => (
                <optgroup key={g.name} label={g.label}>
                  {g.voices.map((v) => <option key={v.id} value={keyOf(g.name, v.id)}>{v.gender ? `${voiceName(v.id)} · ${v.gender}` : voiceName(v.id)}</option>)}
                </optgroup>
              ))}
              <option value={CUSTOM}>Mã giọng khác…</option>
            </select>
          </label>
          <label className="field"><span>Tốc độ</span><input value={rate} onChange={(e) => setRate(e.target.value)} placeholder="để trống = theo mặc định (1.0 = bình thường)" inputMode="decimal" /></label>
        </div>
        {pick === CUSTOM && (
          <div className="two">
            <label className="field">
              <span>Provider</span>
              <select value={customProvider} onChange={(e) => setCustomProvider(e.target.value)}>
                {customProviders.map((n) => <option key={n} value={n}>{providerLabel(n, labels)}</option>)}
              </select>
            </label>
            <label className="field"><span>Mã giọng</span><input value={customVoice} onChange={(e) => setCustomVoice(e.target.value)} placeholder="vi-VN-…Neural" /></label>
          </div>
        )}
        <div className="actions">
          <button type="button" className="ghost" disabled={controls.cancelDisabled} onClick={() => guardClose(() => close())}>Huỷ</button>
          <button className="primary" disabled={controls.submitDisabled}>{story ? "Lưu" : "Thêm truyện"}</button>
        </div>
      </form>
      {coverOpen && (
        <CoverDialog
          name={name}
          description={desc}
          onClose={() => setCoverOpen(false)}
          onPick={(img) => {
            dropAiThumb(aiThumb);
            setAiThumb(img);
            setThumb(img.path);
            setCoverOpen(false);
          }}
        />
      )}
    </Modal>
  );
}
