// Rewrites the split paragraphs for the voice service, before chunking. Only what is sent (and shown in the subtitles)
// changes, never the chapter's file. Kept apart from paragraphs.ts and chunker.ts, which stay at parity with Python.
// Pauses measured with edge (vi-VN-HoaiMyNeural, 2026-12-28): "a: b" 0.3 s, "a. b" 0.9 s, "a:. b" 1.1 s.
import type { Paragraph } from "./paragraphs";

/** A line of dots only ("...", "…", ". . .", "“...”"): a silent beat in the story, not a change of scene. */
const DOTS_ONLY = /^["“”'‘’\s]*[.…][.…"“”'‘’\s]*$/u;
const ENDS_WITH_COLON = /[:：]$/u;

/**
 * - A line of dots only is dropped, so its neighbours follow each other like any two paragraphs. Other marks ("***",
 *   "————") stay scene breaks.
 * - A text line ending with ":" is joined with the text after it; alone, the chunker would close it with a period.
 */
export function normalizeForSpeech(paragraphs: Paragraph[], o: { dots: boolean; colon: boolean } = { dots: true, colon: true }): Paragraph[] {
  const out: Paragraph[] = [];
  for (const p of paragraphs) {
    if (o.dots && p.kind === "break" && DOTS_ONLY.test(p.text)) continue;
    const last = out.at(-1);
    if (o.colon && p.kind === "text" && last?.kind === "text" && ENDS_WITH_COLON.test(last.text)) {
      out[out.length - 1] = { ...last, text: `${last.text} ${p.text}` };
    } else {
      out.push(p);
    }
  }
  return out;
}
