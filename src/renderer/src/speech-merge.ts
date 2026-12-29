// The two editors of the compare screen: the chapter's text on the left, what is sent to the voice service on the right.
// Typing on the left makes the automatic reading again and merges it under the hand edits (core/text/speech.ts).
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { goToNextChunk, goToPreviousChunk, MergeView } from "@codemirror/merge";
import { EditorState, type Extension, StateEffect, StateField, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, drawSelection, EditorView, gutter, GutterMarker, keymap, lineNumbers, WidgetType } from "@codemirror/view";
import { traceSpeech } from "../../core/text/explain";
import { cleanText } from "../../core/text/paragraphs";
import { autoSpeech, type HandEdit, handEdits, joinSpeech, mergeSpeech, type SpeechConflict, speechLines, undoHandEdit } from "../../core/text/speech";
import type { RuleSet } from "../../core/text/rules";
import { type LineBlock, lineDiff, rightNumbers } from "./line-diff";
import { reportError } from "./report";
import { speechNotes } from "./speech-notes";

export type SpeechStatus = { differences: number; auto: number; edits: number; conflicts: SpeechConflict[]; dirty: boolean };
export type SpeechMerge = {
  /** What to save; `raw` only when the left side changed. */
  value(): { raw?: string; speech: string };
  /** Whether there is anything to save, from the live text. */
  dirty(): boolean;
  next(): void;
  previous(): void;
  dropEdits(): void;
  resolve(c: SpeechConflict, choice: "mine" | "fresh"): void;
  /** Fold the lines that are the same on both sides (or show them again). */
  onlyChanges(on: boolean): void;
  /** Scroll to the first place that needs a choice. */
  showConflict(): void;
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
.cm-merge-a .cm-changedLine, .cm-merge-a .cm-deletedChunk { background: none !important; }
.cm-merge-b .cm-changedLine { background: none !important; }
.cm-merge-a .cm-changedText { background: color-mix(in srgb, var(--fg) 16%, transparent) !important; }
.cm-merge-b .cm-changedText { background: color-mix(in srgb, #7c8cff 25%, transparent) !important; }
.cm-merge-b .cm-line.n-hand .cm-changedText { background: color-mix(in srgb, var(--warn) 25%, transparent) !important; }
.cm-merge-a .cm-changedLineGutter { background: var(--muted) !important; }
.cm-merge-b .cm-changedLineGutter { background: #7c8cff !important; }
.cm-line.n-auto { background: color-mix(in srgb, #7c8cff 8%, transparent); }
.cm-line.n-hand { background: color-mix(in srgb, var(--warn) 8%, transparent); box-shadow: inset 3px 0 var(--warn); }
.cm-mergeSpacer { background: none; }
.speech-note:not(.conflict) { box-sizing: border-box; height: 20px; overflow: hidden; }
.speech-note { padding: 1px 8px 1px 12px; font-size: 11.5px; line-height: 1.4; color: #a9b8ff; display: flex; gap: 8px; align-items: center; }
.speech-note.hand, .speech-note.cut.edited { color: var(--warn); }
.speech-note.floating { position: absolute; left: 0; bottom: 100%; padding-top: 0; padding-bottom: 0; white-space: nowrap; z-index: 1; }
.speech-note.floating.end { top: 100%; bottom: auto; }
.speech-note.conflict { display: block; padding: 8px 12px; color: var(--fg); font-size: 12.5px; line-height: 1.5; background: color-mix(in srgb, var(--warn) 12%, var(--bg)); border-left: 3px solid var(--warn); }
.speech-note.conflict p { margin: 0 0 6px; overflow-wrap: anywhere; }
.speech-note button { font: inherit; font-size: 11.5px; padding: 0 8px; color: var(--fg); background: var(--surface, transparent); border: 1px solid var(--line); border-radius: 6px; cursor: pointer; }
.speech-note button:hover, .speech-note button:focus-visible { border-color: var(--accent); }
.speech-note.conflict button { margin-right: 8px; padding: 2px 10px; }
.cm-merge-a .cm-collapsedLines, .cm-merge-b .cm-collapsedLines { color: var(--label) !important; background: var(--surface) !important; }
.cm-merge-a .cm-collapsedLines:hover, .cm-merge-b .cm-collapsedLines:hover { color: var(--accent-text) !important; }
/* the library's mark is not in the app's fonts */
.cm-collapsedLines::before, .cm-collapsedLines::after { content: "⋯" !important; }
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

/** What a note shows; `key` decides whether CodeMirror may keep the element it already has. */
type NoteSpec = { cls: string; key: string; pad?: string; text?: string; body?: (el: HTMLElement) => void; buttons: { label: string; run: () => void }[] };

class NoteWidget extends WidgetType {
  constructor(readonly spec: NoteSpec, readonly mode: "block" | "floating" | "floating-end") {
    super();
  }
  override eq(o: NoteWidget) {
    return o.mode === this.mode && o.spec.key === this.spec.key;
  }
  override get estimatedHeight() {
    return this.mode !== "block" ? 0 : this.spec.cls.includes("conflict") ? 88 : 18;
  }
  override toDOM() {
    const note = document.createElement("div");
    if (this.spec.pad) note.dataset.pad = this.spec.pad;
    note.className = `speech-note ${this.spec.cls}${this.mode === "floating" ? " floating" : this.mode === "floating-end" ? " floating end" : ""}`;
    if (this.spec.body) this.spec.body(note);
    else {
      const t = document.createElement("span");
      t.textContent = this.spec.text ?? "";
      note.append(t);
    }
    const row = this.spec.cls.includes("conflict") ? note.appendChild(document.createElement("div")) : note;
    for (const b of this.spec.buttons) {
      const e = document.createElement("button");
      e.type = "button";
      e.textContent = b.label;
      e.addEventListener("click", b.run);
      row.append(e);
    }
    if (this.mode === "block") return note;
    // Inside a line without taking room: the line's own box is the anchor of the note.
    const wrap = document.createElement("span");
    wrap.append(note);
    return wrap;
  }
  override ignoreEvent() {
    return true;
  }
}

/** Empty room on the left, as high as a note on the right: a note under a line that is the same on both sides would push the rows below it out of line. */
class PadWidget extends WidgetType {
  constructor(readonly height: number) {
    super();
  }
  override eq(o: PadWidget) {
    return Math.abs(o.height - this.height) < 0.5;
  }
  override get estimatedHeight() {
    return this.height;
  }
  override toDOM() {
    const e = document.createElement("div");
    e.style.height = `${this.height}px`;
    return e;
  }
  override ignoreEvent() {
    return true;
  }
}
const setPads = StateEffect.define<DecorationSet>();
const padsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) if (e.is(setPads)) value = e.value;
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const setNotes = StateEffect.define<DecorationSet>();
const notesField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) if (e.is(setNotes)) value = e.value;
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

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
  let conflictAt: number[] = [];
  /** Room kept on the left for notes under lines that are the same on both sides: key -> where and how high. */
  let pads = new Map<string, { at: number; side: 1 | -1; height: number }>();
  const padHeights = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frames = 0;
  let view: MergeView | undefined;

  const mineNow = () => speechLines(view!.b.state.doc.toString());
  const rawChanged = () => view!.a.state.doc.toString() !== start.raw;

  function setRight(lines: string[]) {
    const now = view!.b.state.doc.toString(), next = joinSpeech(lines, spaced);
    if (now !== next) view!.b.dispatch({ changes: lineDiff(now, next).map((c) => ({ from: c.fromA, to: c.toA, insert: next.slice(c.fromB, c.toB) })) });
  }

  const sameConflict = (a: SpeechConflict, b: SpeechConflict) => a.kept === b.kept && same(a.mine, b.mine) && same(a.fresh, b.fresh);

  /** The right editor's notes: a line decoration for the colors, a widget for the words. Returns how many say "the app changed this". */
  function buildNotes(): { deco: DecorationSet; auto: number } {
    const v = view!, doc = v.b.state.doc;
    const ranges: ReturnType<Decoration["range"]>[] = [];
    conflictAt = [];
    pads = new Map();
    let auto = 0;
    try {
      const mine = mineNow();
      // speechLines leaves blank lines out: find the document line of each of its lines.
      const lineNo: number[] = [];
      for (let n = 1; n <= doc.lines; n++) if (cleanText(doc.line(n).text) !== "") lineNo.push(n);
      if (lineNo.length !== mine.length) return { deco: Decoration.none, auto: 0 };
      const trace = traceSpeech(v.a.state.doc.toString(), start.rules);
      const empty = v.chunks.filter((c) => c.fromB === c.toB);
      // Only a note under a line no change of the diff reaches the end of needs room on the left; elsewhere the diff keeps both sides level.
      // `near` = the line the note hangs on, and whether the note is under it or above it.
      const block = (at: number, side: number, spec: NoteSpec, near?: { line: { from: number; to: number; number: number }; under: boolean }) => {
        const left = near ? Number(numbers[near.line.number - 1]) : NaN;
        if (near && left >= 1 && left <= v.a.state.doc.lines) {
          const edge = near.under ? near.line.to : near.line.from;
          if (!v.chunks.some((c) => c.fromB < edge && c.toB >= edge)) {
            const ll = v.a.state.doc.line(left), padAt = near.under ? ll.to : ll.from;
            spec.key = spec.pad = `${spec.key}@${padAt}`;
            pads.set(spec.key, { at: padAt, side: near.under ? 1 : -1, height: spec.cls.includes("conflict") ? (padHeights.get(spec.key) ?? 88) : 20 });
          }
        }
        ranges.push(Decoration.widget({ widget: new NoteWidget(spec, "block"), block: true, side }).range(at));
      };
      const lineAt = (i: number) => doc.line(lineNo[i]!);
      const editKey = (e: HandEdit) => `${e.from}:${e.to}:${e.at}:${e.lines.join("\n")}`;
      const undoButton = (label: string, e: HandEdit) => ({ label, run: () => undoEdit(e) });
      for (const n of speechNotes(trace, mine)) {
        if (n.kind === "auto") {
          const l = lineAt(n.line);
          auto++;
          ranges.push(Decoration.line({ class: "n-auto" }).range(l.from));
          block(l.to, 1, { cls: "auto", key: `auto|${n.text}`, text: n.text, buttons: [] }, { line: l, under: true });
        } else if (n.kind === "hand") {
          for (let i = 0; i < n.edit.lines.length; i++) ranges.push(Decoration.line({ class: "n-hand" }).range(lineAt(n.edit.at + i).from));
          block(lineAt(n.line).to, 1, { cls: "hand", key: `hand|${editKey(n.edit)}`, text: "Sửa tay", buttons: [undoButton("Về bản tự động", n.edit)] }, { line: lineAt(n.line), under: true });
        } else {
          if (!n.edit) auto++;
          const spec: NoteSpec = { cls: n.edit ? "cut edited" : "cut", key: `cut|${n.text}|${n.edit ? editKey(n.edit) : ""}`, text: n.text, buttons: n.edit ? [undoButton("Lấy lại", n.edit)] : [] };
          const end = n.before >= mine.length;
          if (mine.length === 0) {
            block(0, 1, spec);
            continue;
          }
          const l = end ? lineAt(mine.length - 1) : lineAt(n.before);
          const prev = !end && n.before > 0 ? lineAt(n.before - 1).to : -1;
          // The other side has lines here and this side none: its filler is the room for the note, so the note takes none.
          const room = end ? empty.some((c) => c.fromB >= l.to) : empty.some((c) => c.fromB > prev && c.fromB <= l.from);
          if (room) ranges.push(Decoration.widget({ widget: new NoteWidget(spec, end ? "floating-end" : "floating"), side: end ? 1 : -1 }).range(end ? l.to : l.from));
          else block(end ? l.to : l.from, end ? 1 : -1, spec, { line: l, under: end });
        }
      }
      for (const c of conflicts) {
        const shownNow = shown(c);
        const at = shownNow.length > 0 ? indexOfLines(mine, shownNow) + shownNow.length - 1 : c.after === null ? -1 : mine.indexOf(c.after);
        const keep = c.kept === "mine";
        const spec: NoteSpec = {
          cls: "conflict",
          key: `conflict|${c.kept}|${c.mine.join("\n")}|${c.fresh.join("\n")}`,
          body: (el) => {
            const p = document.createElement("p");
            p.append(keep ? "Văn bản gốc đã đổi ở đoạn bạn sửa tay, đang giữ bản sửa tay. Bản mới: " : "Đoạn bạn sửa tay đã bị thay bằng nội dung khác, đang dùng bản mới. Bản sửa tay: ");
            const q = document.createElement("q");
            q.textContent = (keep ? c.fresh : c.mine).join(" / ") || "(đã xoá)";
            p.append(q);
            el.append(p);
          },
          buttons: [
            { label: "Giữ bản sửa tay", run: () => resolveNow(c, "mine") },
            { label: "Dùng bản mới", run: () => resolveNow(c, "fresh") },
          ],
        };
        if (at >= 0 && at < mine.length) {
          conflictAt.push(lineAt(at).to);
          block(lineAt(at).to, 2, spec, { line: lineAt(at), under: true });
        } else if (mine.length > 0) {
          conflictAt.push(lineAt(0).from);
          block(lineAt(0).from, -2, spec, { line: lineAt(0), under: false });
        } else {
          // The whole reading was deleted: the box goes at the start of the empty document.
          conflictAt.push(0);
          block(0, -2, spec);
        }
      }
    } catch (e) {
      // No half-built geometry: columns and the conflict link must not point at notes that are not drawn.
      conflictAt = [];
      pads = new Map();
      reportError("error", e);
      return { deco: Decoration.none, auto: 0 };
    }
    return { deco: Decoration.set(ranges, true), auto };
  }

  function applyPads() {
    const v = view!;
    const set = Decoration.set([...pads.values()].map((p) => Decoration.widget({ widget: new PadWidget(p.height), block: true, side: p.side }).range(p.at)), true);
    v.a.dispatch({ effects: setPads.of(set) });
  }

  /** A box that wraps has no fixed height: read it from the page and give the left side the same room. */
  function fitPads() {
    let changed = false;
    for (const el of root.querySelectorAll<HTMLElement>(".cm-merge-b .speech-note.conflict[data-pad]")) {
      const key = el.dataset.pad!, p = pads.get(key), h = el.offsetHeight;
      if (p && h > 0 && Math.abs(p.height - h) > 0.5) {
        p.height = h;
        padHeights.set(key, h);
        changed = true;
      }
    }
    if (changed) applyPads();
  }

  function undoEdit(edit: HandEdit) {
    sync();
    const lines = mineNow();
    const cur = handEdits(base, lines).find((e) => e.from === edit.from && e.to === edit.to);
    if (cur) setRight(undoHandEdit(base, lines, cur));
    report();
  }

  function resolveNow(c: SpeechConflict, choice: "mine" | "fresh") {
    sync();
    resolveConflict(conflicts.find((x) => sameConflict(x, c)) ?? c, choice);
  }

  function resolveConflict(c: SpeechConflict, choice: "mine" | "fresh") {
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
    const notes = buildNotes();
    v.b.dispatch({ effects: setNotes.of(notes.deco) }); // the notes and the number column are drawn again
    applyPads();
    settle();
    const mine = mineNow();
    onStatus({ differences: blocks.length, auto: notes.auto, edits: handEdits(base, mine).length, conflicts, dirty: resolved || rawChanged() || !same(mine, first.lines) });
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
      fitPads();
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
  const extensions = (label: string, column: Extension, more: Extension[] = []): Extension[] => [
    column,
    ...more,
    EditorState.phrases.of({ "$ unchanged lines": "$ dòng giống nhau" }),
    EditorView.darkTheme.of(true),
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
    a: { doc: start.raw, extensions: extensions("Văn bản gốc", lineNumbers(), [padsField]) },
    b: { doc: joinSpeech(first.lines, spaced), extensions: extensions("Bản gửi TTS", rightGutter, [notesField]) },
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
    /** Live, not the status of the last sync: typing shows here at once. */
    dirty: () => !!view && (resolved || rawChanged() || !same(mineNow(), first.lines)),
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
    resolve: resolveConflict,
    onlyChanges(on) {
      view!.reconfigure({ collapseUnchanged: on ? { margin: 1, minSize: 2 } : undefined });
      settle();
    },
    showConflict() {
      const at = conflictAt[0];
      if (at === undefined) return;
      view!.b.dispatch({ effects: EditorView.scrollIntoView(at, { y: "center" }) });
      settle();
      requestAnimationFrame(() => root.querySelector(".speech-note.conflict")?.scrollIntoView({ block: "center" }));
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
