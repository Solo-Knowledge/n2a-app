// Plays the voice samples. It uses Web Audio, not an <audio> element: the page's CSP (default-src 'self') does not
// let a media element load a data: URL, and the sample arrives as bytes anyway. One sample plays at a time.
import { useCallback, useEffect, useRef, useState } from "react";
import { dataUrlBytes } from "./view";

export function useSamplePlayer() {
  const ctx = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const turn = useRef(0); // bumped by every stop/play, so a sample still being decoded cannot start late
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = useCallback(() => {
    turn.current++;
    const s = source.current;
    source.current = null;
    if (s) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    setPlaying(null);
  }, []);

  /** Stops what plays, then plays `dataUrl` and reports `id` as the one playing until it ends. */
  const play = useCallback(
    async (id: string, dataUrl: string) => {
      stop();
      const mine = turn.current;
      const bytes = dataUrlBytes(dataUrl);
      const audio = (ctx.current ??= new AudioContext());
      await audio.resume();
      const buffer = await audio.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      if (turn.current !== mine) return;
      const s = audio.createBufferSource();
      s.buffer = buffer;
      s.connect(audio.destination);
      s.onended = () => {
        if (source.current === s) {
          source.current = null;
          setPlaying(null);
        }
      };
      source.current = s;
      setPlaying(id);
      s.start();
    },
    [stop],
  );

  useEffect(
    () => () => {
      turn.current++;
      try {
        source.current?.stop();
      } catch {
        // already stopped
      }
      void ctx.current?.close();
      ctx.current = null;
    },
    [],
  );

  return { playing, play, stop };
}
