import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PageRenderFailed } from "../core/sources/errors";
import type { RenderRequest } from "../core/sources/types";
import { answerFor, makePageRenderer, type PageWindow } from "./page-renderer";

const job = (n = 1): RenderRequest => ({
  url: `https://x.test/c/${n}`,
  html: `<p>${n}</p>`,
  scripts: [{ url: "https://x.test/reading.js", body: "1" }],
  selector: "#c",
  pendingAttr: "data-p",
});

class Fake implements PageWindow {
  destroyed = false;
  loads: RenderRequest[] = [];
  reads: (string | null)[] = [];
  loadGate: Promise<void> = Promise.resolve();
  gone: (() => void) | null = null;
  async load(j: RenderRequest) {
    this.loads.push(j);
    await this.loadGate;
  }
  async read() {
    if (this.destroyed) throw new Error("destroyed");
    return this.reads.length ? this.reads.shift()! : null;
  }
  destroy() {
    this.destroyed = true;
  }
  onGone(cb: () => void) {
    this.gone = cb;
  }
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(wins: Fake[] = []) {
  const made: Fake[] = wins;
  const r = makePageRenderer({
    open: () => {
      const w = made.shift() ?? new Fake();
      opened.push(w);
      return w;
    },
  });
  return r;
}
let opened: Fake[] = [];
beforeEach(() => {
  opened = [];
});

test("answerFor serves only the page and its listed scripts", () => {
  const j = job();
  expect(answerFor(j, j.url)).toEqual({ status: 200, type: "text/html; charset=utf-8", body: j.html });
  expect(answerFor(j, "https://x.test/reading.js")).toEqual({ status: 200, type: "text/javascript; charset=utf-8", body: "1" });
  expect(answerFor(j, "https://cdn.jsdelivr.net/npm/disable-devtool")).toEqual({ status: 404 });
  expect(answerFor(j, "https://x.test/other")).toEqual({ status: 404 });
  expect(answerFor(null, j.url)).toEqual({ status: 404 });
});

test("render returns the element once pendingAttr is gone", async () => {
  const w = new Fake();
  w.reads = [null, null, "<p>a</p>"];
  const r = setup([w]);
  const p = r.render(job());
  await vi.advanceTimersByTimeAsync(200);
  await expect(p).resolves.toBe("<p>a</p>");
});

test("render rejects with PageRenderFailed after 10 s and destroys the window; the next render opens a new one", async () => {
  const r = setup();
  const p = r.render(job());
  const caught = p.catch((e) => e);
  await vi.advanceTimersByTimeAsync(10_100);
  expect(await caught).toBeInstanceOf(PageRenderFailed);
  expect(opened[0]!.destroyed).toBe(true);
  const p2 = r.render(job(2));
  p2.catch(() => {});
  await vi.advanceTimersByTimeAsync(10);
  expect(opened).toHaveLength(2);
  r.close();
});

test("two renders at once run one after the other, each with its own page", async () => {
  const w = new Fake();
  w.reads = [null, "<p>1</p>", null, "<p>2</p>"];
  const r = setup([w]);
  const a = r.render(job(1));
  const b = r.render(job(2));
  await vi.advanceTimersByTimeAsync(0);
  expect(w.loads.map((j) => j.url)).toEqual(["https://x.test/c/1"]);
  await vi.advanceTimersByTimeAsync(60);
  await expect(a).resolves.toBe("<p>1</p>");
  await vi.advanceTimersByTimeAsync(100);
  await expect(b).resolves.toBe("<p>2</p>");
  expect(w.loads.map((j) => j.url)).toEqual(["https://x.test/c/1", "https://x.test/c/2"]);
});

test("abort while loading rejects with AbortError at once and destroys the window", async () => {
  const w = new Fake();
  w.loadGate = new Promise(() => {});
  const r = setup([w]);
  const ac = new AbortController();
  const p = r.render(job(), ac.signal);
  const caught = p.catch((e) => e);
  await vi.advanceTimersByTimeAsync(5);
  ac.abort();
  const e = await caught;
  expect(e.name).toBe("AbortError");
  expect(w.destroyed).toBe(true);
});

test("a queued render that is aborted never loads", async () => {
  const w = new Fake();
  w.reads = [null, "<p>1</p>"];
  const r = setup([w]);
  const a = r.render(job(1));
  const ac = new AbortController();
  const b = r.render(job(2), ac.signal);
  const bc = b.catch((e) => e);
  ac.abort();
  expect((await bc).name).toBe("AbortError");
  expect(w.destroyed).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  await expect(a).resolves.toBe("<p>1</p>");
  expect(w.loads).toHaveLength(1);
});

test("a window that dies rejects with PageRenderFailed, not a hang", async () => {
  const w = new Fake();
  const r = setup([w]);
  const p = r.render(job());
  const caught = p.catch((e) => e);
  await vi.advanceTimersByTimeAsync(60);
  w.gone!();
  expect(await caught).toBeInstanceOf(PageRenderFailed);
});

test("the window is reused, and destroyed 60 s after the last render", async () => {
  const w = new Fake();
  w.reads = ["<p>1</p>", "<p>2</p>"];
  const r = setup([w]);
  await Promise.all([r.render(job(1)), vi.advanceTimersByTimeAsync(100)]);
  await Promise.all([r.render(job(2)), vi.advanceTimersByTimeAsync(100)]);
  expect(opened).toHaveLength(1);
  expect(w.destroyed).toBe(false);
  await vi.advanceTimersByTimeAsync(60_100);
  expect(w.destroyed).toBe(true);
});

test("close destroys the window, rejects the render in hand and the queued ones, and later renders reject", async () => {
  const w = new Fake();
  w.loadGate = new Promise(() => {});
  const r = setup([w]);
  const a = r.render(job(1)).catch((e) => e);
  const b = r.render(job(2)).catch((e) => e);
  await vi.advanceTimersByTimeAsync(5);
  r.close();
  expect(w.destroyed).toBe(true);
  expect(await a).toBeInstanceOf(PageRenderFailed);
  expect(await b).toBeInstanceOf(PageRenderFailed);
  await expect(r.render(job(3))).rejects.toBeInstanceOf(PageRenderFailed);
  expect(opened).toHaveLength(1);
});
