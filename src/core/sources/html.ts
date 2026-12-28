// Text helpers shared by the HTML story sources.
import { parse, type HTMLElement } from "node-html-parser";

/** Collapses every run of whitespace to one space and trims. */
export const clean = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * Element HTML → decoded text, one trimmed non-empty line per paragraph. `<br>`, `</p>` and `</div>` all end a line,
 * so both `<br>`-separated text and `<p>`-per-paragraph text come out the same.
 */
export function paragraphs(el: HTMLElement): string[] {
  const html = el.innerHTML.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div)\s*>/gi, "$&\n");
  return parse(`<div>${html}</div>`)
    .text.split("\n")
    .map(clean)
    .filter((l) => l.length > 0);
}
