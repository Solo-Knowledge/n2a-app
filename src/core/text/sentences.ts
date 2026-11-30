// Sentence boundary shared by the chunker, the fake provider and the subtitle self-split.
export const SENTENCE_BOUNDARY = /[.!?…]+["”’)]*\s+/gu;

/** Cuts `text` after every sentence boundary (the trailing whitespace stays with the sentence). Joining the result gives `text` back. */
export function splitSentenceSegments(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(SENTENCE_BOUNDARY)) {
    const end = m.index + m[0].length;
    out.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}
