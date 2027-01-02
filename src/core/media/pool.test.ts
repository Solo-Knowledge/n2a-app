import { expect, test } from "vitest";
import { runPool } from "./pool";
import { encodeParallelism } from "./video";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves when `signal` aborts, after `stopMs` more (a child process that takes time to close). */
const untilAborted = (signal: AbortSignal, stopMs: number) =>
  new Promise<void>((_, reject) => {
    signal.addEventListener("abort", () => setTimeout(() => reject(new Error("stopped")), stopMs), { once: true });
  });

test("runPool runs every index once, at most `limit` at once", async () => {
  let running = 0;
  let peak = 0;
  const seen: number[] = [];
  await runPool(10, 3, async (i) => {
    running++;
    peak = Math.max(peak, running);
    seen.push(i);
    await sleep(5 + (i % 3) * 3);
    running--;
  });
  expect(peak).toBe(3);
  expect(seen.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("runPool: the first failure aborts the rest and is thrown once they have all ended", async () => {
  const x = new Error("x");
  const ended: number[] = [];
  const run = runPool(5, 3, async (i, signal) => {
    if (i === 2) {
      await sleep(10);
      throw x;
    }
    try {
      await untilAborted(signal, 50);
    } finally {
      ended.push(i);
    }
  });
  await expect(run).rejects.toBe(x);
  expect(ended.sort()).toEqual([0, 1]);
});

test("runPool: an outer abort throws its reason and starts no new job", async () => {
  const ac = new AbortController();
  const started: number[] = [];
  const reason = new Error("huỷ");
  const run = runPool(
    5,
    1,
    async (i, signal) => {
      started.push(i);
      await untilAborted(signal, 20);
    },
    ac.signal,
  );
  await sleep(10);
  ac.abort(reason);
  await expect(run).rejects.toBe(reason);
  expect(started).toEqual([0]);
  await expect(runPool(1, 1, async () => {}, ac.signal)).rejects.toBe(reason);
});

test("encodeParallelism keeps half the cores free, 1 to 8", () => {
  expect([1, 2, 4, 16, 64].map((n) => encodeParallelism(n))).toEqual([1, 1, 2, 8, 8]);
});
