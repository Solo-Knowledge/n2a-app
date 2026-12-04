/** How long quitting waits for the worker to stop before the app leaves anyway. */
export const SHUTDOWN_TIMEOUT_MS = 10_000;

/** Resolves with `p`'s result, or "timeout" after `ms`. Does not cancel `p`; the timer is cleared once `p` settles. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve("timeout"), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });
}
