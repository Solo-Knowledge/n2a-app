/**
 * "New work was asked for", sent to a running `runDownloads`. Counted, not only signalled: a wake that comes while the
 * run is busy with a step is seen when it next reads its work list, so none is lost between two waits.
 */
export class WakeSignal {
  private n = 0;
  private waiting: { promise: Promise<void>; resolve: () => void } | null = null;

  /** How many times it was fired. */
  get count(): number {
    return this.n;
  }

  fire(): void {
    this.n++;
    const w = this.waiting;
    this.waiting = null;
    w?.resolve();
  }

  /** Resolves once `count` differs from `seen`: at once when it was fired since. */
  after(seen: number): Promise<void> {
    if (this.n !== seen) return Promise.resolve();
    if (!this.waiting) {
      let resolve!: () => void;
      const promise = new Promise<void>((r) => (resolve = r));
      this.waiting = { promise, resolve };
    }
    return this.waiting.promise;
  }
}
