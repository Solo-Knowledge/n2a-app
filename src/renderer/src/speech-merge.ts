// The two editors of the compare screen: the chapter's text on the left, what is sent to the voice service on the right.
// Typing on the left makes the automatic reading again and merges it under the hand edits (core/text/speech.ts).
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { goToNextChunk, goToPreviousChunk, MergeView } from "@codemirror/merge";
import { type Extension, type Text } from "@codemirror/state";
import { drawSelection, EditorView, gutter, GutterMarker, keymap, lineNumbers } from "@codemirror/view";
import { autoSpeech, countHandEdits, joinSpeech, mergeSpeech, type SpeechConflict, speechLines } from "../../core/text/speech";
import type { RuleSet } from "../../core/text/rules";
import { type LineBlock, lineDiff, rightNumbers } from "./line-diff";

export type SpeechStatus = { differences: number; edits: number; conflicts: SpeechConflict[]; dirty: boolean };
export type SpeechMerge = {
  /** What to save; `raw` only when the left side changed. */
  value(): { raw?: string; speech: string };
  next(): void;
  previous(): void;
  dropEdits(): void;
  resolve(c: SpeechConflict, choice: "mine" | "fresh"): void;
  destroy(): void;
};

// Both number columns must have the same width: else the same line wraps differently on the two sides and rows drift apart.
const CSS = `
.cm-mergeView { min-height: 100%; }
.cm-mergeViewEditor { flex: 1 1 0 !important; width: 0; min-width: 0; }
.cm-merge-b { border-left: 1px solid var(--line); }
.cm-editor { background: var(--bg); color: var(--fg); font-size: 14.5px; outline: none !important; }
.cm-editor .cm-scroller { font-family: var(--font); line-height: 1.7; }
.cm-editor .cm-gutters { width: 60px; box-sizing: border-box; justify-content: flex-end; background: var(--bg); color: var(--muted); border: 0; }
.cm-editor .cm-content { caret-color: var(--strong); }
.cm-editor .cm-cursor { border-left-color: var(--strong) !important; }
.cm-editor .cm-selectionBackground { background: color-mix(in srgb, var(--accent) 35%, transparent) !important; }
.cm-merge-a .cm-changedLine, .cm-merge-a .cm-deletedChunk { background: color-mix(in srgb, var(--err) 16%, transparent) !important; }
.cm-merge-b .cm-changedLine { background: color-mix(in srgb, var(--ok) 13%, transparent) !important; }
.cm-merge-a .cm-changedText { background: color-mix(in srgb, var(--err) 38%, transparent) !important; }
.cm-merge-b .cm-changedText { background: color-mix(in srgb, var(--ok) 32%, transparent) !important; }
.cm-merge-a .cm-changedLineGutter { background: var(--err) !important; }
.cm-merge-b .cm-changedLineGutter { background: var(--ok) !important; }
.cm-mergeSpacer { background: repeating-linear-gradient(-45deg, transparent 0 6px, var(--line) 6px 7px); }
.hand { color: var(--warn); font-weight: 600; }
`;

class NumberMarker extends GutterMarker {
  constructor(readonly text: string, readonly hand: boolean) {
    super();
  }
  override eq(o: NumberMarker) {
    return o.text === this.text && o.hand === this.hand;
  }
  override toDOM() {
    const e = document.createElement("span");
    e.textContent = this.text;
    if (this.hand) {
      e.className = "hand";
      e.title = "Dòng sửa tay";
    }
    return e;
  }
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((l, i) => l === b[i]);

/** Index of `part` as consecutive lines of `lines`, or -1. */
function indexOfLines(lines: string[], part: string[]): number {
  for (let i = 0; i + part.length <= lines.length; i++) if (part.every((l, k) => lines[i + k] === l)) return i;
  return -1;
}

export function openSpeechMerge(host: HTMLElement, start: { raw: string; base: string[]; mine: string[]; rules: RuleSet }, onStatus: (s: SpeechStatus) => void): SpeechMerge {
  // The renderer's CSP refuses the <style> elements CodeMirror adds to a page; in a shadow root it uses adopted sheets.
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];

  const spaced = /\n[ \t]*\n/.test(start.raw);
  let base = autoSpeech(start.raw, start.rules);
  const first = mergeSpeech(start.base, start.mine, base);
  let conflicts = first.conflicts;
  let resolved = false;
  let numbers: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frames = 0;
  let view: MergeView | undefined;

  const mineNow = () => speechLines(view!.b.state.doc.toString());
  const rawChanged = () => view!.a.state.doc.toString() !== start.raw;

  function setRight(lines: string[]) {
    const now = view!.b.state.doc.toString(), next = joinSpeech(lines, spaced);
    if (now !== next) view!.b.dispatch({ changes: lineDiff(now, next).map((c) => ({ from: c.fromA, to: c.toA, insert: next.slice(c.fromB, c.toB) })) });
  }

  function report() {
    const v = view!;
    const line = (d: Text, p: number) => (p > d.length ? d.lines + 1 : d.lineAt(p).number);
    const blocks = v.chunks.map((c): LineBlock => {
      const a0 = line(v.a.state.doc, c.fromA), b0 = line(v.b.state.doc, c.fromB);
      return {
        a0, a1: c.toA > c.fromA ? line(v.a.state.doc, c.endA) + 1 : a0,
        b0, b1: c.toB > c.fromB ? line(v.b.state.doc, c.endB) + 1 : b0,
      };
    });
    numbers = rightNumbers(blocks, v.b.state.doc.lines);
    v.b.dispatch({}); // the number column is drawn again
    const mine = mineNow();
    onStatus({ differences: blocks.length, edits: countHandEdits(base, mine), conflicts, dirty: resolved || rawChanged() || !same(mine, first.lines) });
  }

  /** The left side may have changed: normalize it again and put the hand edits back on top. */
  function sync() {
    clearTimeout(timer);
    timer = undefined;
    if (!view) return;
    const fresh = autoSpeech(view.a.state.doc.toString(), start.rules);
    const mine = mineNow();
    if (!same(fresh, base)) {
      const r = mergeSpeech(base, mine, fresh);
      for (const c of r.conflicts) {
        // Typing on inside one paragraph: still the same conflict, with newer text.
        const old = conflicts.findIndex((x) => x.kept === c.kept && same(x.mine, c.mine));
        conflicts = old < 0 ? [...conflicts, c] : conflicts.with(old, c);
      }
      base = fresh;
      if (!same(r.lines, mine)) setRight(r.lines);
    }
    const lines = mineNow();
    // Edited away since: nothing left to choose.
    conflicts = conflicts.filter((c) => shown(c).length === 0 || indexOfLines(lines, shown(c)) >= 0);
    report();
  }

  const shown = (c: SpeechConflict) => (c.kept === "mine" ? c.mine : c.fresh);
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 300);
  };
  /** Rows line up from estimated heights until lines are on screen, so measure again for a few frames after a change or a scroll. */
  const settle = () => {
    const running = frames > 0;
    frames = 6;
    if (running) return;
    const step = () => {
      if (!view) return void (frames = 0);
      (view as unknown as { measure(): void }).measure();
      if (--frames > 0) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  const rightGutter = gutter({
    class: "cm-lineNumbers",
    lineMarker: (v, l) => {
      const line = v.state.doc.lineAt(l.from);
      const text = line.text.trim();
      return new NumberMarker(numbers[line.number - 1] ?? "", text !== "" && !base.includes(text));
    },
    lineMarkerChange: () => true,
  });
  const extensions = (label: string, column: Extension): Extension[] => [
    column,
    drawSelection(),
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": label }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) later();
      if (u.docChanged || u.viewportChanged || u.geometryChanged) settle();
    }),
  ];

  view = new MergeView({
    parent: root,
    root,
    a: { doc: start.raw, extensions: extensions("Văn bản gốc", lineNumbers()) },
    b: { doc: joinSpeech(first.lines, spaced), extensions: extensions("Bản gửi TTS", rightGutter) },
    highlightChanges: true,
    gutter: true,
    diffConfig: { override: lineDiff },
  });
  host.addEventListener("scroll", settle, { passive: true });
  window.addEventListener("resize", settle);
  // The page is no longer the whole window: the menu hiding or showing changes the host's width without a window resize.
  const sized = new ResizeObserver(settle);
  sized.observe(host);
  report();
  settle();

  return {
    value() {
      sync();
      return { ...(rawChanged() ? { raw: view!.a.state.doc.toString() } : {}), speech: view!.b.state.doc.toString() };
    },
    next: () => (view!.b.focus(), void goToNextChunk(view!.b)),
    previous: () => (view!.b.focus(), void goToPreviousChunk(view!.b)),
    dropEdits() {
      sync();
      if (conflicts.length > 0) resolved = true;
      conflicts = [];
      setRight(base);
      report();
    },
    resolve(c, choice) {
      sync();
      const now = shown(c), want = choice === "mine" ? c.mine : c.fresh;
      conflicts = conflicts.filter((x) => x !== c);
      resolved = true;
      if (!same(now, want)) {
        const lines = mineNow();
        const at = now.length > 0 ? indexOfLines(lines, now) : c.after === null ? 0 : lines.indexOf(c.after) + 1;
        if (at >= 0) setRight([...lines.slice(0, at), ...want, ...lines.slice(at + now.length)]);
      }
      report();
    },
    destroy() {
      clearTimeout(timer);
      host.removeEventListener("scroll", settle);
      window.removeEventListener("resize", settle);
      sized.disconnect();
      view?.destroy();
      view = undefined;
    },
  };
}
