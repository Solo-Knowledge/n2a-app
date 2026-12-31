// For tests only: a client over a memory-only history and a HomeGate with no limit (all three fields empty), so a test
// never sleeps between calls. Never used by the app.
import { FaultRules, HomeGate } from "./gate";
import { SourceHistory } from "./history";
import { PoliteClient, type SourceHttp } from "./http";
import type { SourceLimit } from "./limits";
import { guardedFetch } from "./net-guard";

const NO_LIMIT: SourceLimit = { perSecond: null, perMinute: null, perHour: null };

export function testClient(fetchFn: typeof fetch, o: { limit?: SourceLimit; userAgent?: string } = {}): PoliteClient {
  const history = SourceHistory.load(null);
  const limitOf = () => o.limit ?? NO_LIMIT;
  const rules = new FaultRules({ history, limitOf, now: Date.now, onEvent: () => {} });
  const gate = new HomeGate({ history, rules, limitOf, nameOf: (s) => s, fetch: fetchFn });
  return new PoliteClient({ userAgent: o.userAgent ?? "n2a/test", gate, nameOf: (s) => s });
}

export const testHttp = (fetchFn: typeof fetch, source = "test"): SourceHttp => testClient(fetchFn).forSource(source);

/** For the `*.network.test.ts` files: the guarded real fetch, one call a second, as the network tests always were. */
export const networkTestHttp = (source: string): SourceHttp =>
  testClient(guardedFetch(), { limit: { perSecond: 1, perMinute: null, perHour: null }, userAgent: "n2a/network-test" }).forSource(source);

/** A client for tests whose sources are fakes and never call `ctx.http`. */
export const unusedClient: Pick<PoliteClient, "forSource"> = { forSource: () => ({}) as SourceHttp };
