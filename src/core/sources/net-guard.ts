// The one gate for outside connections of the source and proxy code. On GitHub Actions (or with N2A_LOOPBACK_ONLY=1)
// only this machine may be reached, so a test or an e2e can never hit a real story site or proxy.
type Env = Record<string, string | undefined>;

export class OutsideBlocked extends Error {
  constructor(host: string) {
    super(`Không được nối ra ngoài máy này: ${host}`);
    this.name = "OutsideBlocked";
  }
}

/** False on GitHub Actions or with N2A_LOOPBACK_ONLY=1: story sites and proxies may then only be on this machine. */
export function outsideAllowed(env: Env = process.env): boolean {
  return env.GITHUB_ACTIONS !== "true" && env.N2A_LOOPBACK_ONLY !== "1";
}

/** True for localhost, ::1 and the whole 127.0.0.0/8 block (exact match only: `127.0.0.1.evil.test` is not loopback). */
export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "::1") return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  return m !== null && m.slice(1).every((p) => Number(p) <= 255);
}

/** Throws `OutsideBlocked` for a host that is not loopback while outside calls are not allowed. */
export function assertHostAllowed(host: string, env: Env = process.env): void {
  if (!outsideAllowed(env) && !isLoopbackHost(host)) throw new OutsideBlocked(host);
}

/** The global fetch behind that check: the only real fetch of the source and proxy code. */
export function guardedFetch(env: Env = process.env): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    assertHostAllowed(new URL(url).hostname, env);
    return fetch(input, init);
  };
}
