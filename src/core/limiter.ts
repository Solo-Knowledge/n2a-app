/**
 * Runs at most `n` tasks at once; the rest wait in arrival order. `n` may be a function read at every decision,
 * so the size can change while tasks run (a size below 1 counts as 1). A lowered size never stops a running task.
 */
export function limiter(n: number | (() => number)) {
  const size = () => Math.max(1, typeof n === "function" ? n() : n);
  let active = 0;
  const waiting: (() => void)[] = [];
  const admit = () => {
    // `active` is raised here, when the waiter is woken, so nobody arriving in between can slip past the limit.
    while (waiting.length > 0 && active < size()) {
      active++;
      waiting.shift()!();
    }
  };
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (waiting.length > 0 || active >= size()) {
      await new Promise<void>((resolve) => waiting.push(resolve)); // the slot is handed to us
      admit();
    } else active++;
    try {
      return await fn();
    } finally {
      active--;
      admit();
    }
  };
}
