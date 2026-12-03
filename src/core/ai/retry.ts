// Retrying an AI call only when it surely cost nothing: the service refused it (HTTP 429) or it never got
// through (connection refused, name not found). A timeout or 5xx may already have been billed, so it is never retried.
import { TransientProviderError } from "../providers/base";

/**
 * Marks a transient error as safe to resend. Providers set it for 429 and for a connection that never opened
 * (ECONNREFUSED, ENOTFOUND, EAI_AGAIN). Any error carrying `retrySafe: true` counts, so `http.ts` may set the
 * flag itself later.
 */
export function retrySafe<E extends TransientProviderError>(e: E): E & { retrySafe: true } {
  return Object.assign(e, { retrySafe: true as const });
}

export function isRetrySafe(e: unknown): boolean {
  return e instanceof TransientProviderError && (e as { retrySafe?: unknown }).retrySafe === true;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function withSafeRetry<T>(
  fn: () => Promise<T>,
  o: { retries?: number; backoffMs?: number; signal?: AbortSignal; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const retries = o.retries ?? 2;
  let delay = o.backoffMs ?? 1000;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= retries || !isRetrySafe(e) || o.signal?.aborted) throw e;
    }
    await (o.sleep ? o.sleep(delay) : wait(delay, o.signal));
    o.signal?.throwIfAborted();
    delay *= 2;
  }
}
