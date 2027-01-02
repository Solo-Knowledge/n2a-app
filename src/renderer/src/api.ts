import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "../../main/api";
import type { AppEvent, Bridge } from "../../shared/ipc";
import { liveDelay } from "./view";

declare global {
  interface Window {
    n2a: Bridge;
  }
}

type Remote = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> };

/** `api.name(...)` calls the main process; a failed call throws an Error with a Vietnamese message. */
export const api = new Proxy({} as Remote, {
  get: (_t, name: string) => async (...args: unknown[]) => {
    const r = await window.n2a.invoke(name, args);
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  },
});

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Provider id → the name the user gave it, for `voiceLabel` and `providerLabel` (reloads with the provider list). */
export function useProviderLabels(): Record<string, string> {
  const { data } = useLive(() => api.providers(), []);
  return useMemo(() => Object.fromEntries((data ?? []).map((p) => [p.id, p.label])), [data]);
}

/** Loads data and reloads it when the library changes (by this app, or its worker). */
export function useLive<T>(load: () => Promise<T>, deps: unknown[], o?: { queue?: boolean; keep?: boolean; every?: number }): { data: T | undefined; error: string | null; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    loadRef.current().then(
      (d) => n === seq.current && (setData(d), setError(null)),
      (e) => n === seq.current && setError(errorText(e)),
    );
  }, []);
  useEffect(() => {
    if (!o?.keep) setData(undefined); // `keep`: show the old answer until the new one is here (paging must not blink)
    reload();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = window.n2a.onEvent((e: AppEvent) => {
      // Progress events come every second or so: reload at most twice a second (or not at all for a screen that opted out).
      const wait = liveDelay(e, o);
      if (wait === null || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        reload();
      }, wait);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
      seq.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, reload };
}
