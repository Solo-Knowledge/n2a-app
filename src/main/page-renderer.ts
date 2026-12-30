// Finishes a page offline in a hidden window. This file holds the logic only (no Electron), so it is unit-tested
// with a fake window; page-window.ts is the real one.
import { PageRenderFailed } from "../core/sources/errors";
import type { RenderPage, RenderRequest } from "../core/sources/types";

/** What the window gets for a request while `job` is open. Only the page itself (main document) and its listed scripts exist. */
export function answerFor(job: RenderRequest | null, url: string): { status: 200; type: string; body: string } | { status: 404 } {
  if (!job) return { status: 404 };
  if (url === job.url) return { status: 200, type: "text/html; charset=utf-8", body: job.html };
  const s = job.scripts.find((x) => x.url === url);
  if (s) return { status: 200, type: "text/javascript; charset=utf-8", body: s.body };
  return { status: 404 };
}

export interface PageWindow {
  /** Loads the page of `job`; every request is answered by `answerFor(job, …)`. */
  load(job: RenderRequest): Promise<void>;
  /** innerHTML when `selector` exists without `pendingAttr`, else null. */
  read(selector: string, pendingAttr: string): Promise<string | null>;
  destroy(): void;
  onGone(cb: () => void): void;
}

type Item = {
  r: RenderRequest;
  signal?: AbortSignal;
  resolve: (html: string) => void;
  reject: (e: unknown) => void;
  done: boolean;
  timers: ReturnType<typeof setTimeout>[];
  onAbort?: () => void;
};

const abortError = () => Object.assign(new Error("Aborted"), { name: "AbortError" });

export function makePageRenderer(o: { open: () => PageWindow; timeoutMs?: number; idleMs?: number; pollMs?: number }): {
  render: RenderPage;
  close(): void;
} {
  const timeoutMs = o.timeoutMs ?? 10_000;
  const idleMs = o.idleMs ?? 60_000;
  const pollMs = o.pollMs ?? 50;
  let win: PageWindow | null = null;
  let idle: ReturnType<typeof setTimeout> | null = null;
  let current: Item | null = null;
  const queue: Item[] = [];
  let closed = false;

  const drop = () => {
    const w = win;
    win = null;
    if (w) {
      try {
        w.destroy();
      } catch {
        // already gone
      }
    }
  };
  const stopIdle = () => {
    if (idle) clearTimeout(idle);
    idle = null;
  };

  /** Ends an item once; `keepWindow` is true only after a good answer. */
  const settle = (it: Item, how: { ok: string } | { err: unknown }) => {
    if (it.done) return;
    it.done = true;
    it.timers.forEach(clearTimeout);
    if (it.onAbort) it.signal?.removeEventListener("abort", it.onAbort);
    const wasCurrent = current === it;
    if (wasCurrent) current = null;
    if ("ok" in how) it.resolve(how.ok);
    else {
      // A queued item never owned the window: only the running one may destroy it.
      if (wasCurrent) drop();
      it.reject(how.err);
    }
    pump();
    if (!current && !queue.length && win && !closed) {
      stopIdle();
      idle = setTimeout(drop, idleMs);
    }
  };

  const sleep = (it: Item, ms: number) =>
    new Promise<void>((res) => {
      it.timers.push(setTimeout(res, ms));
    });

  const run = async (it: Item) => {
    try {
      stopIdle();
      if (!win) {
        const w = o.open();
        win = w;
        w.onGone(() => {
          if (win !== w) return;
          win = null;
          if (current) settle(current, { err: new PageRenderFailed("cửa sổ ẩn đã dừng") });
        });
      }
      const w = win;
      it.timers.push(setTimeout(() => settle(it, { err: new PageRenderFailed(`quá ${Math.round(timeoutMs / 1000)} giây`) }), timeoutMs));
      await w.load(it.r);
      while (!it.done) {
        const html = await w.read(it.r.selector, it.r.pendingAttr);
        if (it.done) return;
        if (html !== null) return settle(it, { ok: html });
        await sleep(it, pollMs);
      }
    } catch (e) {
      settle(it, { err: e instanceof PageRenderFailed ? e : new PageRenderFailed(e instanceof Error ? e.message : String(e)) });
    }
  };

  function pump() {
    if (current || closed) return;
    const it = queue.shift();
    if (!it) return;
    current = it;
    void run(it);
  }

  const render: RenderPage = (r, signal) =>
    new Promise<string>((resolve, reject) => {
      if (closed) return reject(new PageRenderFailed("app đang thoát"));
      if (signal?.aborted) return reject(abortError());
      const it: Item = { r, signal, resolve, reject, done: false, timers: [] };
      if (signal) {
        it.onAbort = () => {
          const i = queue.indexOf(it);
          if (i >= 0) queue.splice(i, 1);
          settle(it, { err: abortError() });
        };
        signal.addEventListener("abort", it.onAbort, { once: true });
      }
      queue.push(it);
      pump();
    });

  return {
    render,
    close() {
      closed = true;
      stopIdle();
      const pending = queue.splice(0);
      const err = () => new PageRenderFailed("app đang thoát");
      if (current) settle(current, { err: err() });
      drop();
      for (const it of pending) settle(it, { err: err() });
    },
  };
}
