/** Runs at most `n` tasks at once; the rest wait in arrival order. */
export function limiter(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((resolve) => waiting.push(resolve)); // the slot is handed to us
    else active++;
    try {
      return await fn();
    } finally {
      // Pass the slot straight to the next waiter, so `active` never dips below the real count and a caller
      // arriving in between cannot slip past the limit.
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
