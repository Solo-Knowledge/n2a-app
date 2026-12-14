import { useEffect, useState } from "react";
import { api } from "./api";

const loaded = new Map<string, string>();

/** A cover from a source: the renderer cannot fetch images itself, so main sends a data URL; a plain frame until it arrives. */
export function Cover({ url, className }: { url?: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(url ? (loaded.get(url) ?? null) : null);
  useEffect(() => {
    let live = true;
    if (!url) return setSrc(null);
    const hit = loaded.get(url);
    if (hit) return setSrc(hit);
    setSrc(null);
    api
      .discoverCover(url)
      .then((d) => {
        loaded.set(url, d);
        if (loaded.size > 200) loaded.delete(loaded.keys().next().value!);
        if (live) setSrc(d);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  return src ? <img className={`cover ${className ?? ""}`} src={src} alt="" /> : <div className={`cover ${className ?? ""}`} aria-hidden="true" />;
}
