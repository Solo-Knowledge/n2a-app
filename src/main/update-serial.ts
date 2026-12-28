// electron-updater's downloadUpdate hands back the still-running previous promise (ignoring the new token): wait for it first.
export function createSerial(): <T>(run: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> | null = null;
  return async (run) => {
    await last?.catch(() => {});
    const p = run();
    last = p;
    return p;
  };
}
