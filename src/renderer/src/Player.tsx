// The player (spec 3b): one <video> that lives above the screens, so listening goes on while you browse.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "./api";
import { useUi } from "./ui";

type Info = Awaited<ReturnType<typeof api.playInfo>>;
type PlayerApi = {
  /** Starts a chapter. `at` is where to begin, in seconds. */
  play(chapterId: number, at?: number): Promise<void>;
  /** The chapter being played or last played, if any. */
  currentId: number | null;
};
const PlayerContext = createContext<PlayerApi>({ play: async () => {}, currentId: null });
export const usePlayer = () => useContext(PlayerContext);

export const SAVE_EVERY_MS = 5000;
const SKIP_S = 15;
const mediaUrl = (id: number, kind: "video" | "subtitle" | "thumbnail", rev = 0) => `n2a-media://chapter/${id}/${kind}?r=${rev}`;
const clock = (s: number) => {
  const t = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  const h = Math.floor(t / 3600);
  const mm = String(Math.floor((t % 3600) / 60)).padStart(2, "0");
  const ss = String(t % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { notify } = useUi();
  const video = useRef<HTMLVideoElement>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [notice, setNotice] = useState<string | null>(null); // "Chương đã bị xoá", "Đã nghe hết…"
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [subs, setSubs] = useState(true);
  const startAt = useRef(0);
  const infoRef = useRef<Info | null>(null);
  infoRef.current = info;
  const stopped = useRef(true); // true while nothing can be saved (no chapter, or it was deleted)

  const save = useCallback(() => {
    const v = video.current;
    const i = infoRef.current;
    if (!v || !i || stopped.current) return Promise.resolve();
    return api.savePosition(i.id, v.currentTime).then(() => {}, () => {});
  }, []);

  const stop = useCallback((message: string) => {
    video.current?.pause();
    stopped.current = true;
    setNotice(message);
    setPlaying(false);
  }, []);

  const play = useCallback(
    async (chapterId: number, at = 0) => {
      await save();
      try {
        const next = await api.playInfo(chapterId);
        if (!next.hasVideo) {
          notify(`Chương ${next.position}: mất file video. Hãy tạo lại video.`, "error");
          return;
        }
        startAt.current = at;
        stopped.current = false;
        setNotice(next.hasSubtitle ? null : "Không có phụ đề");
        setInfo(next);
      } catch (e) {
        notify(errorText(e), "error");
      }
    },
    [notify, save],
  );

  const go = useCallback(
    async (dir: "next" | "prev") => {
      const i = infoRef.current;
      const v = video.current;
      if (!i || !v) return;
      try {
        const t = await api.adjacentChapter(i.id, dir, v.currentTime);
        if (!t) return stop("Đã nghe hết các chương có video");
        if (t.chapterId === i.id) v.currentTime = t.seconds;
        else await play(t.chapterId, t.seconds);
      } catch (e) {
        stop(errorText(e));
      }
    },
    [play, stop],
  );
  const goRef = useRef(go);
  goRef.current = go;

  // Load the chosen chapter into the <video>.
  useEffect(() => {
    const v = video.current;
    if (!v || !info) return;
    const url = mediaUrl(info.id, "video", info.rev);
    if (!v.src.startsWith(url)) v.src = url;
  }, [info?.id, info?.rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save every 5 s while playing, and when the app asks on exit.
  useEffect(() => {
    const t = setInterval(() => playingRef.current && void save(), SAVE_EVERY_MS);
    const off = window.n2a.onEvent((e) => {
      if (e.type === "toggle-play") {
        const el = video.current;
        if (el && infoRef.current) void (el.paused ? el.play().catch(() => {}) : el.pause());
      }
      if (e.type === "flush") void (stopped.current ? api.playerIdle() : save().then(() => api.playerIdle()));
    });
    return () => (clearInterval(t), off());
  }, [save]);
  const playingRef = useRef(false);
  playingRef.current = playing;

  // Files change under us (reorder, rebuild, delete): re-check the chapter, never crash.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      timer = undefined;
      const i = infoRef.current;
      if (!i || stopped.current) return;
      try {
        const fresh = await api.playInfo(i.id);
        if (!fresh.hasVideo) return stop("Chương này mất file video");
        if (fresh.rev !== i.rev || fresh.hasSubtitle !== i.hasSubtitle || fresh.title !== i.title || fresh.position !== i.position) {
          // keep the file that is open; a changed `rev` is picked up only if the open file breaks (onError)
          setInfo({ ...fresh, rev: i.rev });
          if (!fresh.hasSubtitle && i.hasSubtitle) setNotice("Không có phụ đề");
        }
      } catch (e) {
        if (/Không có chương/.test(errorText(e))) stop("Chương đã bị xoá");
      }
    };
    const off = window.n2a.onEvent((e) => {
      if (e.type === "changed" && !timer) timer = setTimeout(() => void check(), 300);
    });
    return () => (off(), timer && clearTimeout(timer));
  }, [stop]);

  // The open file failed (replaced or renamed under it): load it again by chapter id and return to the same second.
  const onError = async () => {
    const i = infoRef.current;
    const v = video.current;
    if (!i || !v || stopped.current) return;
    const at = time;
    try {
      const fresh = await api.playInfo(i.id);
      if (!fresh.hasVideo) return stop("Chương này mất file video");
      startAt.current = at;
      setInfo(fresh);
      v.src = mediaUrl(fresh.id, "video", fresh.rev + Date.now());
    } catch (e) {
      stop(/Không có chương/.test(errorText(e)) ? "Chương đã bị xoá" : errorText(e));
    }
  };

  // Windows media keys and the system overlay.
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !info) return;
    ms.metadata = new MediaMetadata({
      title: `Chương ${info.position}: ${info.title}`,
      artist: info.story,
      album: info.story,
      artwork: [{ src: mediaUrl(info.id, "thumbnail"), sizes: "512x512" }],
    });
  }, [info?.id, info?.title, info?.story, info?.position]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const v = () => video.current;
    ms.setActionHandler("play", () => void v()?.play());
    ms.setActionHandler("pause", () => v()?.pause());
    ms.setActionHandler("nexttrack", () => void goRef.current("next"));
    ms.setActionHandler("previoustrack", () => void goRef.current("prev"));
    ms.setActionHandler("seekbackward", () => v() && (v()!.currentTime -= SKIP_S));
    ms.setActionHandler("seekforward", () => v() && (v()!.currentTime += SKIP_S));
    return () => (["play", "pause", "nexttrack", "previoustrack", "seekbackward", "seekforward"] as const).forEach((a) => ms.setActionHandler(a, null));
  }, []);
  useEffect(() => {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = info ? (playing ? "playing" : "paused") : "none";
  }, [playing, info]);

  // Show or hide the subtitle track.
  const applySubs = useCallback(() => {
    const tracks = video.current?.textTracks;
    if (tracks) for (const t of tracks) t.mode = subs ? "showing" : "hidden";
  }, [subs]);
  useEffect(applySubs, [applySubs, info?.id, info?.hasSubtitle]);

  const ctx = useMemo<PlayerApi>(() => ({ play, currentId: info?.id ?? null }), [play, info?.id]);
  const v = video.current;
  return (
    <PlayerContext.Provider value={ctx}>
      {children}
      <section className={`player${expanded ? " expanded" : ""}${info ? "" : " idle"}`} aria-label="Trình phát" hidden={!info}>
        {info && (
          <div className="pl-title">
            <strong>Đang nghe: {info.story} · Chương {info.position}: {info.title}</strong>
            <span className="grow" />
            {notice && <span className="muted pl-notice" role="status">{notice}</span>}
            <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{expanded ? "Thu nhỏ" : "Mở rộng"}</button>
          </div>
        )}
        <video
          ref={video}
          className="pl-video"
          crossOrigin="anonymous"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            setDuration(el.duration);
            const at = startAt.current;
            el.currentTime = at > 0 && at < el.duration ? at : 0; // beyond a rebuilt, shorter video: from the start
            startAt.current = 0;
            applySubs();
            void el.play().catch(() => {});
          }}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => (setPlaying(false), void save())}
          onEnded={async () => {
            const i = infoRef.current;
            if (i) await api.savePosition(i.id, video.current?.duration ?? 0).catch(() => {});
            await go("next");
          }}
          onError={() => void onError()}
        >
          {info?.hasSubtitle && <track key={`${info.id}-${info.rev}`} kind="subtitles" srcLang="vi" label="Tiếng Việt" default src={mediaUrl(info.id, "subtitle", info.rev)} />}
        </video>
        {info && (
          <div className="pl-controls">
            <button onClick={() => void go("prev")} aria-label="Chương trước">⏮</button>
            <button onClick={() => v && (v.currentTime = Math.max(0, v.currentTime - SKIP_S))} aria-label="Lùi 15 giây">⏪ 15s</button>
            <button className="primary" onClick={() => (playing ? v?.pause() : void v?.play())} aria-label={playing ? "Tạm dừng" : "Phát"}>{playing ? "⏸" : "▶"}</button>
            <button onClick={() => v && (v.currentTime = Math.min(v.duration || Infinity, v.currentTime + SKIP_S))} aria-label="Tới 15 giây">15s ⏩</button>
            <button onClick={() => void go("next")} aria-label="Chương kế">⏭</button>
            <input
              className="grow"
              type="range"
              min={0}
              max={duration || 0}
              step={0.5}
              value={Math.min(time, duration || 0)}
              onChange={(e) => v && (v.currentTime = Number(e.target.value))}
              aria-label="Thời gian"
            />
            <span className="pl-time">{clock(time)} / {clock(duration)}</span>
            <button onClick={() => setSubs(!subs)} disabled={!info.hasSubtitle} aria-pressed={subs}>{subs ? "Ẩn phụ đề" : "Hiện phụ đề"}</button>
          </div>
        )}
      </section>
    </PlayerContext.Provider>
  );
}
