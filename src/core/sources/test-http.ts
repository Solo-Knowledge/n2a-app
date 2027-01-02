// For tests only: a client over a memory-only history and a HomeGate with no limit (all three fields empty), so a test
// never sleeps between calls. Never used by the app.
import { FaultRules, type GateEvent, HomeGate } from "./gate";
import { SourceHistory } from "./history";
import { PoliteClient, type SourceHttp } from "./http";
import type { SourceLimit } from "./limits";
import { guardedFetch } from "./net-guard";

const NO_LIMIT: SourceLimit = { perSecond: null, perMinute: null, perHour: null };

type TestNetOptions = {
  limit?: SourceLimit;
  /** Wins over `limit`: e.g. the user's config.json, as the app reads it. */
  limitOf?: (source: string) => SourceLimit;
  userAgent?: string;
  nameOf?: (source: string) => string;
  onEvent?: (e: GateEvent) => void;
};

/** The client with its gate and history, as the controller holds them (`ControllerDeps.net`). */
export function testNet(fetchFn: typeof fetch, o: TestNetOptions = {}): { http: PoliteClient; gate: HomeGate; history: SourceHistory } {
  const history = SourceHistory.load(null);
  const limitOf = o.limitOf ?? (() => o.limit ?? NO_LIMIT);
  const nameOf = o.nameOf ?? ((s: string) => s);
  const rules = new FaultRules({ history, limitOf, now: Date.now, onEvent: o.onEvent ?? (() => {}) });
  const gate = new HomeGate({ history, rules, limitOf, nameOf, fetch: fetchFn });
  return { http: new PoliteClient({ userAgent: o.userAgent ?? "n2a/test", gate, nameOf }), gate, history };
}

export function testClient(fetchFn: typeof fetch, o: { limit?: SourceLimit; userAgent?: string } = {}): PoliteClient {
  return testNet(fetchFn, o).http;
}

export const testHttp = (fetchFn: typeof fetch, source = "test"): SourceHttp => testClient(fetchFn).forSource(source);

/** For the `*.network.test.ts` files: the guarded real fetch, one call a second, as the network tests always were. */
export const networkTestHttp = (source: string): SourceHttp =>
  testClient(guardedFetch(), { limit: { perSecond: 1, perMinute: null, perHour: null }, userAgent: "n2a/network-test" }).forSource(source);

const unusedHttp = { as: () => unusedHttp } as unknown as SourceHttp;
/** A client for tests whose sources are fakes and never call `ctx.http`. */
export const unusedClient: Pick<PoliteClient, "forSource"> = { forSource: () => unusedHttp };
