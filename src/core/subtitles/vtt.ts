// Chromium shows only WebVTT in <track>: the .srt on disk stays as it is (VLC reads it) and is converted when served.

/** Converts the text of an .srt file to WebVTT. Never throws; garbage in gives a track with few or no cues. */
export function srtToVtt(srt: string): string {
  const text = (srt.startsWith("﻿") ? srt.slice(1) : srt).replace(/\r\n?/g, "\n");
  const out: string[] = ["WEBVTT", ""];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n").filter((l, i, a) => !(i === a.length - 1 && l === ""));
    const t = lines.findIndex((l) => /-->/.test(l));
    if (t < 0) continue;
    const m = /^\s*(\d+:\d{2}:\d{2}[,.]\d{1,3}|\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d+:\d{2}:\d{2}[,.]\d{1,3}|\d{2}:\d{2}[,.]\d{1,3})/.exec(lines[t]!);
    if (!m) continue;
    const fix = (s: string) => s.replace(",", ".");
    out.push(`${fix(m[1]!)} --> ${fix(m[2]!)}`);
    for (const l of lines.slice(t + 1)) out.push(l.replace(/&/g, "&amp;").replace(/</g, "&lt;"));
    out.push("");
  }
  return out.join("\n");
}
