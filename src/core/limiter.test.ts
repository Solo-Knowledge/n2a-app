import { expect, test } from "vitest";
import { limiter } from "./limiter";

// Small seeded PRNG so a failure is reproducible.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ticks = async (n: number) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

test.each([1, 2, 3])("never runs more than %i tasks at once, whenever callers arrive", async (n) => {
  const rng = mulberry32(n);
  const limit = limiter(n);
  let running = 0;
  let max = 0;
  let finished = 0;
  const all: Promise<void>[] = [];
  for (let i = 0; i < 400; i++) {
    all.push(
      (async () => {
        await ticks(Math.floor(rng() * 6)); // callers show up at different microtask depths
        await limit(async () => {
          running++;
          max = Math.max(max, running);
          await ticks(Math.floor(rng() * 6));
          running--;
          finished++;
        });
      })(),
    );
  }
  await Promise.all(all);
  expect(finished).toBe(400);
  expect(max).toBeLessThanOrEqual(n);
});

test("tasks start in arrival order", async () => {
  const limit = limiter(1);
  const order: number[] = [];
  await Promise.all([0, 1, 2, 3].map((i) => limit(async () => void order.push(i))));
  expect(order).toEqual([0, 1, 2, 3]);
});

test("a failing task frees its slot", async () => {
  const limit = limiter(1);
  await expect(limit(async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
  await expect(limit(async () => 42)).resolves.toBe(42);
});

function gated(limit: ReturnType<typeof limiter>, count: number) {
  const started: number[] = [];
  const open: (() => void)[] = [];
  const all = Array.from({ length: count }, (_, i) =>
    limit(async () => {
      started.push(i);
      await new Promise<void>((r) => (open[i] = r));
    }),
  );
  return { started, open, all };
}

test("a raised size lets more in when a task ends", async () => {
  let n = 1;
  const g = gated(limiter(() => n), 4);
  await ticks(10);
  expect(g.started).toEqual([0]);
  n = 3;
  g.open[0]!();
  await ticks(10);
  expect(g.started).toEqual([0, 1, 2, 3]); // task 0 ended, 1..3 run
  for (const o of g.open) o?.();
  await Promise.all(g.all);
});

test("a lowered size lets the running ones end and starts no new one", async () => {
  let n = 3;
  const g = gated(limiter(() => n), 5);
  await ticks(10);
  expect(g.started).toEqual([0, 1, 2]);
  n = 1;
  g.open[0]!();
  g.open[1]!();
  await ticks(10);
  expect(g.started).toEqual([0, 1, 2]);
  g.open[2]!();
  await ticks(10);
  expect(g.started).toEqual([0, 1, 2, 3]);
  g.open[3]!();
  await ticks(10);
  g.open[4]!();
  await Promise.all(g.all);
});

test("a size below 1 counts as 1", async () => {
  const limit = limiter(() => 0);
  await expect(Promise.all([limit(async () => 1), limit(async () => 2)])).resolves.toEqual([1, 2]);
});
