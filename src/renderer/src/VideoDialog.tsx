import { ArrowDown, ArrowUp, LoaderCircle, Play, Plus, Sparkles, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VideoMix } from "../../core/library/video";
import { api, errorText, useLive } from "./api";
import { MenuButton } from "./kit";
import { useSamplePlayer } from "./sample";
import { Modal, useCloseGuard, useUi } from "./ui";
import { approxDuration, assetHint, assetStateLabel, chapterRuns, skippedText, videoButtonLabel } from "./view";

type Preview = Awaited<ReturnType<typeof api.videoPreview>> & { from: number; to: number };
type Asset = Awaited<ReturnType<typeof api.listAssets>>[number];
type Kind = "video" | "sound";
const LIST: Record<Kind, "videos" | "sounds"> = { video: "videos", sound: "sounds" };
const VOLUMES: { key: "voice" | "sound" | "original"; label: string }[] = [
  { key: "voice", label: "Giọng đọc" },
  { key: "sound", label: "Âm thanh nền" },
  { key: "original", label: "Tiếng video" },
];

/** Moves item `i` of a list one step (`by` = -1 up, +1 down). */
const moved = (ids: number[], i: number, by: number) => {
  const j = i + by;
  if (j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
};

/** "Tạo video" of a story (spec 7a, 4.3): a range of chapters, the source videos and sounds, three volumes. */
export function VideoDialog({ slug, name, total, onClose, onCreated }: {
  slug: string;
  name: string;
  total: number;
  onClose: () => void;
  onCreated: (jobId: number) => void;
}) {
  const { notify } = useUi();
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState(String(total));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [mix, setMix] = useState<VideoMix | null>(null);
  const initial = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [makingAudio, setMakingAudio] = useState(false);
  const [listening, setListening] = useState(false);
  const player = useSamplePlayer();
  const requestId = useRef(crypto.randomUUID());
  const listenTurn = useRef(0);
  const listenLive = useRef(false);
  const { data: assets, reload: reloadAssets } = useLive(() => api.listAssets(), [], { keep: true });

  const f = Number(from);
  const t = Number(to);
  const rangeOk = Number.isInteger(f) && Number.isInteger(t) && f >= 1 && t >= f && t <= total;

  // The preview follows the range (300 ms after the last keystroke) and every change of the library.
  const seq = useRef(0);
  useEffect(() => {
    if (!rangeOk) {
      seq.current++;
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      const n = ++seq.current;
      api.videoPreview(slug, f, t).then(
        (p) => {
          if (n !== seq.current) return;
          setPreview({ ...p, from: f, to: t });
          setPreviewError(null);
          setMix((m) => m ?? p.mix);
          if (initial.current === null) initial.current = JSON.stringify({ from, to, mix: p.mix });
        },
        (e) => n === seq.current && setPreviewError(errorText(e)),
      );
    };
    // A steady stream of "changed" must not keep pushing the load back: a pending load is never postponed.
    const later = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        load();
      }, 300);
    };
    later();
    const off = window.n2a.onEvent((e) => e.type === "changed" && later());
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, f, t, rangeOk]);

  // What is heard must match the sliders and the range: any change, or closing, stops it and cancels the request.
  const stopListening = () => {
    listenTurn.current++;
    player.stop();
    setListening(false);
    if (listenLive.current) {
      listenLive.current = false;
      void api.cancelAi(requestId.current);
    }
  };
  const stopRef = useRef(stopListening);
  stopRef.current = stopListening;
  useEffect(() => {
    stopRef.current();
  }, [mix, f, t, slug]);
  useEffect(() => () => stopRef.current(), []);

  const dirty = initial.current !== null && JSON.stringify({ from, to, mix }) !== initial.current;
  const guard = useCloseGuard(dirty, "Đóng hộp Tạo video? Lựa chọn chưa được lưu.");
  const close = () => guard(onClose);

  const byId = new Map((assets ?? []).map((a) => [a.id, a]));
  const chosen = mix ? [...mix.videos, ...mix.sounds] : [];
  const allReady = assets !== undefined && chosen.every((id) => byId.get(id)?.state === "san-sang");
  const setList = (kind: Kind, ids: number[]) => setMix((m) => (m ? { ...m, [LIST[kind]]: ids } : m));
  const addFromFile = async (kind: Kind) => {
    try {
      const added = await api.addAssets(kind);
      if (added.length === 0) return;
      setMix((m) => (m ? { ...m, [LIST[kind]]: [...m[LIST[kind]], ...added.map((a) => a.id)] } : m));
      reloadAssets();
    } catch (e) {
      notify(errorText(e), "error");
    }
  };
  const makeAudio = async () => {
    if (!preview || makingAudio) return;
    setMakingAudio(true);
    try {
      const r = await api.createJob(slug, preview.needAudio.map((c) => c.id));
      const sk = skippedText(r.skipped);
      notify(`Đã tạo job #${r.jobId} cho ${r.chapters.length} chương.${sk ? ` ${sk}` : ""}`, sk ? "warn" : "ok");
      // Reload the preview before unlocking the button, so a second click cannot see the old "needAudio" list.
      const n = ++seq.current;
      const p = await api.videoPreview(slug, f, t);
      if (n === seq.current) setPreview({ ...p, from: f, to: t });
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setMakingAudio(false);
    }
  };
  const create = async () => {
    if (!mix) return;
    setBusy(true);
    try {
      const { jobId } = await api.createVideoJob(slug, { from: f, to: t, mix });
      notify(`Đã tạo job video #${jobId}.`);
      onCreated(jobId);
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const listen = async () => {
    if (!mix || listening || player.playing) return stopListening();
    const mine = ++listenTurn.current;
    setListening(true);
    listenLive.current = true;
    try {
      const r = await api.previewMix(requestId.current, slug, { from: f, to: t, mix });
      if (listenTurn.current === mine) {
        listenLive.current = false;
        await player.play("mix", r.dataUrl);
      }
    } catch (e) {
      if (listenTurn.current === mine) notify(errorText(e), "error");
    } finally {
      if (listenTurn.current === mine) {
        listenLive.current = false;
        setListening(false);
      }
    }
  };
  const canListen = rangeOk && !!preview && preview.from === f && preview.to === t && preview.ready.length > 0 && !!mix && allReady;

  const canCreate =
    !busy && rangeOk && !!preview && preview.from === f && preview.to === t && !!mix && preview.needAudio.length === 0 && preview.ready.length > 0 && mix.videos.length > 0 && allReady;

  const layer = (kind: Kind, title: string) => {
    const ids = mix?.[LIST[kind]] ?? [];
    const ready = (assets ?? []).filter((a) => a.kind === kind && a.state === "san-sang" && !ids.includes(a.id));
    return (
      <div className="field">
        <span>{title}</span>
        {ids.length > 0 && (
          <ol className="pick-list video-layers">
            {ids.map((id, i) => {
              const a: Asset | undefined = byId.get(id);
              return (
                <li key={id}>
                  <span className="grow pick-name">{i + 1}. {a?.name ?? "(đã xoá)"}</span>
                  {a && a.state !== "san-sang" && <span className={a.state === "loi" ? "error" : "muted"}>{assetStateLabel(a)}</span>}
                  <button type="button" className="icon ghost" disabled={i === 0} aria-label={`Đưa ${a?.name ?? id} lên`} onClick={() => setList(kind, moved(ids, i, -1))}><ArrowUp size={14} /></button>
                  <button type="button" className="icon ghost" disabled={i === ids.length - 1} aria-label={`Đưa ${a?.name ?? id} xuống`} onClick={() => setList(kind, moved(ids, i, 1))}><ArrowDown size={14} /></button>
                  <button type="button" className="icon ghost danger" aria-label={`Bỏ ${a?.name ?? id}`} onClick={() => setList(kind, ids.filter((x) => x !== id))}><X size={14} /></button>
                </li>
              );
            })}
          </ol>
        )}
        <div className="actions start">
          <MenuButton
            label="Từ kho"
            disabled={!mix}
            items={
              ready.length === 0
                ? [{ label: "Kho chưa có tài nguyên sẵn sàng", disabled: true, onClick: () => {} }]
                : ready.map((a) => ({ label: a.name, onClick: () => setList(kind, [...ids, a.id]) }))
            }
          />
          <button type="button" disabled={!mix} onClick={() => void addFromFile(kind)}><Plus size={14} />Từ file…</button>
        </div>
      </div>
    );
  };

  return (
    <Modal title={`Tạo video · ${name}`} onClose={close} wide>
      <div className="form">
        <div className="video-range">
          <label>Chương <input aria-label="Từ chương" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value.trim())} /></label>
          <label>đến <input aria-label="Đến chương" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.trim())} /></label>
          <span className="grow" />
          {preview && preview.ready.length > 0 && <span className="muted">{approxDuration(preview.durationS)}</span>}
        </div>
        {!rangeOk && <p className="error">Khoảng chương phải nằm trong 1–{total}.</p>}
        {previewError && <p className="error">{previewError}</p>}
        {preview && rangeOk && (
          <>
            {preview.needAudio.length > 0 && (
              <div className="video-note">
                <span className="warn-text grow">
                  {preview.needAudio.length} chương chưa có audio khớp: {chapterRuns(preview.needAudio.map((c) => c.position))}
                  {` (${[...new Set(preview.needAudio.map((c) => c.reason))].join(", ")})`}
                </span>
                <button type="button" className="sm" disabled={makingAudio} onClick={() => void makeAudio()}><Sparkles size={13} />Tạo audio {preview.needAudio.length} chương</button>
              </div>
            )}
            {preview.skipped.length > 0 && (
              <p className="muted">
                Bỏ qua {preview.skipped.length} chương: {chapterRuns(preview.skipped.map((c) => c.position))}
                {` (${[...new Set(preview.skipped.map((c) => c.reason))].join(", ")})`}
              </p>
            )}
            {preview.ready.length === 0 && <p className="warn-text">Không có chương nào có audio trong khoảng này.</p>}
            {preview.sameRangeJob !== null && <p className="muted">Đã có job video #{preview.sameRangeJob} cho khoảng này.</p>}
          </>
        )}
        {layer("video", "Hình (video nguồn)")}
        {mix && mix.videos.length === 0 && <p className="muted">Cần ít nhất một video nguồn.</p>}
        {layer("sound", "Nền (âm thanh nền)")}
        {mix && assets && assetHint(chosen, assets) && <p className="muted">{assetHint(chosen, assets)}</p>}
        {mix &&
          VOLUMES.map((v) => (
            <label key={v.key} className="field">
              <span>{v.label} · {mix[v.key]}%</span>
              <input type="range" min={0} max={200} step={5} value={mix[v.key]} onChange={(e) => setMix({ ...mix, [v.key]: Number(e.target.value) })} />
            </label>
          ))}
      </div>
      <div className="actions">
        <button
          type="button"
          disabled={player.playing ? false : !canListen || listening}
          title="Nghe 30 giây đầu của chương đầu tiên trong khoảng, với âm lượng đang chọn"
          onClick={() => void listen()}
        >
          {listening ? <LoaderCircle size={14} className="spin" /> : player.playing ? <Square size={14} /> : <Play size={14} />}
          {player.playing ? "Dừng" : "Nghe thử 30 giây"}
        </button>
        <span className="grow" />
        <button type="button" className="ghost" onClick={close}>Huỷ</button>
        <button type="button" className="primary" disabled={!canCreate} onClick={() => void create()}>{videoButtonLabel(preview?.skipped.length ?? 0)}</button>
      </div>
    </Modal>
  );
}
