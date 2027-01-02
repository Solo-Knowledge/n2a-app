// Runs a fixed number of jobs with bounded concurrency. Never imports core/library.

/**
 * Runs `job` over 0..count-1, at most `limit` at once. On the first failure aborts the rest, waits for all to settle,
 * then throws that first error. An outer abort starts no new job and throws `signal.reason` once every job has settled.
 */
export async function runPool(
  count: number,
  limit: number,
  job: (i: number, signal: AbortSignal) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const inner = new AbortController();
  let failed = false;
  let first: unknown;
  const fail = (e: unknown) => {
    if (failed) return;
    failed = true;
    first = e;
    inner.abort(e);
  };
  const onAbort = () => fail(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  let next = 0;
  const lane = async () => {
    while (!failed && next < count) {
      const i = next++;
      try {
        await job(i, inner.signal);
      } catch (e) {
        fail(e);
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), count) }, lane));
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  if (failed) throw first;
}
