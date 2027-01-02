import { describe, expect, test } from "vitest";
import { SourceLimited, SourceRefused, SourceTransient } from "./errors";
import { type CallResult, type Exit, FaultRules, type GateEvent, type GateQuery, type GateStep, HomeGate, RoutingGate, type SourceGate } from "./gate";
import { HOME_IP, SourceHistory } from "./history";
import { DEFAULT_LIMIT, type SourceLimit } from "./limits";

const T0 = 1_800_000_000_000;
const H = "a.test";
const MIN = 60_000;
const NO_LIMIT: SourceLimit = { perSecond: null, perMinute: null, perHour: null };

function mk(limit: SourceLimit = DEFAULT_LIMIT) {
  const clock = { t: T0 };
  const now = () => clock.t;
  const lim = { v: limit };
  const history = SourceHistory.load(null, { now });
  const events: GateEvent[] = [];
  const rules = new FaultRules({ history, limitOf: () => lim.v, now, onEvent: (e) => events.push(e) });
  const fetchFn = (async () => new Response("")) as typeof fetch;
  const gate = new HomeGate({ history, rules, limitOf: () => lim.v, nameOf: () => "Nguồn A", fetch: fetchFn, now });
  return { clock, lim, history, rules, gate, events, fetchFn };
}

const q = (o: Partial<GateQuery> = {}): GateQuery => ({ source: "a", use: "chapters", host: H, tried: new Set(), ...o });
const proxy: Exit = { ip: "1.2.3.4", faultKey: "1.2.3.4", fetch: (async () => new Response("")) as typeof fetch };

describe("FaultRules", () => {
  test("3 failed calls in a row on one (IP, host) make a fault; a success in between starts over", () => {
    const { rules, history, clock } = mk();
    const at = () => clock.t;
    expect(rules.apply(q(), proxy, at(), { status: 429, retryAt: null }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, at(), { status: 429, retryAt: null }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, at(), { status: 200, retryAt: null }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, at(), { status: 429, retryAt: null }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, at(), { status: 429, retryAt: null }, 1)).toBeNull();
    const f = rules.apply(q(), proxy, at(), { status: 429, retryAt: T0 + 90_000 }, 1);
    expect(f).toMatchObject({ ip: "1.2.3.4", host: H, source: "a", kind: "limited", until: T0 + 90_000 });
    expect(history.faultOf("1.2.3.4", H)).not.toBeNull();
    expect(history.faultOf("1.2.3.4", "b.test")).toBeNull();
  });

  test("a 429 fault with no Retry-After lasts 10 minutes", () => {
    const { rules } = mk();
    for (let i = 0; i < 2; i++) rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    expect(rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1)).toMatchObject({ until: T0 + 10 * MIN });
  });

  test("a Retry-After over 24 h is cut to 24 h (a fault never lasts longer)", () => {
    const { rules } = mk();
    for (let i = 0; i < 2; i++) rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    expect(rules.apply(q(), proxy, T0, { status: 429, retryAt: T0 + 48 * 60 * MIN }, 1)).toMatchObject({ until: T0 + 24 * 60 * MIN });
  });

  test("a 407 is counted under the line (lineKey), not the exit IP it shares with other lines", () => {
    const { rules, history } = mk();
    const line: Exit = { ...proxy, lineKey: "http://a.proxy.test:8000" };
    expect(rules.apply(q(), line, T0, { failed: "auth" }, 1)).toMatchObject({ ip: "http://a.proxy.test:8000", kind: "auth" });
    expect(history.faultOf("1.2.3.4", H)).toBeNull();
  });

  test("a retryAt already past counts as absent: 10 minutes", () => {
    const { rules } = mk();
    for (let i = 0; i < 2; i++) rules.apply(q(), proxy, T0, { status: 429, retryAt: T0 }, 1);
    expect(rules.apply(q(), proxy, T0, { status: 429, retryAt: T0 - 1 }, 1)).toMatchObject({ until: T0 + 10 * MIN });
  });

  test("401 and 403 mark the IP for 24 h on that host at once", () => {
    for (const status of [401, 403]) {
      const { rules } = mk();
      expect(rules.apply(q(), proxy, T0, { status, retryAt: null }, 1)).toMatchObject({ kind: "refused", host: H, until: T0 + 24 * 60 * MIN });
    }
  });

  test("connect and timeout of a proxy: 3 in a row, every host, 30 minutes; cert at once; auth until the line is edited", () => {
    const { rules } = mk();
    expect(rules.apply(q(), proxy, T0, { failed: "connect" }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, T0, { failed: "timeout" }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, T0, { failed: "connect" }, 1)).toMatchObject({ kind: "connect", host: null, until: T0 + 30 * MIN });
    const b = mk();
    expect(b.rules.apply(q(), proxy, T0, { failed: "cert" }, 1)).toMatchObject({ kind: "cert", host: null, until: T0 + 30 * MIN });
    const c = mk();
    expect(c.rules.apply(q(), proxy, T0, { failed: "auth" }, 1)).toMatchObject({ kind: "auth", host: null, until: null });
  });

  test("the home IP never gets a connect, timeout or cert fault", () => {
    const { rules, history } = mk();
    const home: Exit = { ip: HOME_IP, faultKey: HOME_IP, fetch: proxy.fetch };
    for (let i = 0; i < 5; i++) expect(rules.apply(q(), home, T0, { failed: "connect" }, 1)).toBeNull();
    expect(rules.apply(q(), home, T0, { failed: "cert" }, 1)).toBeNull();
    expect(history.faults()).toEqual([]);
    expect(history.calls(H, HOME_IP)).toHaveLength(6);
  });

  test("5xx and aborted calls neither count nor reset; 404 resets", () => {
    const { rules } = mk();
    rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    rules.apply(q(), proxy, T0, { status: 503, retryAt: null }, 1);
    rules.apply(q(), proxy, T0, { aborted: true }, 1);
    rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    rules.apply(q(), proxy, T0, { status: 404, retryAt: null }, 1);
    rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    expect(rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1)).toBeNull();
    expect(rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1)).not.toBeNull();
  });

  test("the block record is made at the first 429 of a run, and at every 401/403, with a suggestion", () => {
    const { rules, history, events } = mk();
    for (let i = 0; i < 20; i++) rules.apply(q(), proxy, T0 - 30_000 + i, { status: 200, retryAt: null }, 1);
    rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    expect(history.blockOf("a")).toMatchObject({ ip: "1.2.3.4", host: H, status: 429, at: T0, m: 20, h: 20, suggestion: { kind: "set", field: "perMinute", value: 16 }, dismissed: false });
    expect(events).toContainEqual({ type: "changed" });
    history.dismissBlock("a");
    rules.apply(q(), proxy, T0 + 1, { status: 429, retryAt: null }, 1);
    expect(history.blockOf("a")!.dismissed).toBe(true); // second 429 of the same run: no new record
    rules.apply(q(), proxy, T0 + 2, { status: 403, retryAt: null }, 1);
    expect(history.blockOf("a")).toMatchObject({ status: 403, suggestion: { kind: "keep", reason: "refused" }, dismissed: false });
  });

  test("a fault is told as ip-fault", () => {
    const { rules, events } = mk();
    const f = rules.apply(q(), proxy, T0, { status: 403, retryAt: null }, 1);
    expect(events).toContainEqual({ type: "ip-fault", fault: f });
  });

  test("forget zeroes the counters of one IP", () => {
    const { rules } = mk();
    rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1);
    rules.forget(proxy.faultKey);
    expect(rules.apply(q(), proxy, T0, { status: 429, retryAt: null }, 1)).toBeNull();
  });
});

describe("HomeGate", () => {
  test("goes with the home exit and its fetch", () => {
    const { gate, fetchFn } = mk();
    const s = gate.next(q());
    expect(s).toEqual({ kind: "go", exit: { ip: HOME_IP, faultKey: HOME_IP, fetch: fetchFn } });
  });

  test("waits for the limit; a retry is held only by the second limit", () => {
    const { gate, history, lim } = mk({ perSecond: 5, perMinute: 1, perHour: null });
    history.recordCall(H, HOME_IP, T0 - 100, true);
    expect(gate.next(q())).toEqual({ kind: "wait", why: "limit", until: T0 - 100 + MIN });
    expect(gate.next(q({ tried: new Set([HOME_IP]) }))).toEqual({ kind: "wait", why: "limit", until: T0 + 100 });
    lim.v = { perSecond: null, perMinute: null, perHour: null };
    expect(gate.next(q()).kind).toBe("go");
  });

  test("a fault stops with the error of its kind", async () => {
    const { gate } = mk();
    const home = (gate.next(q()) as { exit: Exit }).exit;
    for (let i = 0; i < 3; i++) await gate.report(q(), home, T0, { status: 429, retryAt: T0 + 5 * MIN });
    const s = gate.next(q());
    expect(s.kind).toBe("stop");
    const e = (s as { error: Error }).error as SourceLimited;
    expect(e).toBeInstanceOf(SourceLimited);
    expect(e.retryAt).toBe(T0 + 5 * MIN);
    expect(e.ip).toBe(HOME_IP);
    expect(gate.next(q({ host: "b.test" })).kind).toBe("go");

    const r = mk();
    await r.gate.report(q(), home, T0, { status: 403, retryAt: null });
    const s2 = r.gate.next(q());
    expect((s2 as { error: Error }).error).toBeInstanceOf(SourceRefused);
    expect(((s2 as { error: Error }).error as SourceRefused).ip).toBe(HOME_IP);
  });

  test("three home network failures in a row stop the next ask once with SourceTransient, no fault", async () => {
    const { gate, history } = mk(NO_LIMIT);
    const home = (gate.next(q()) as { exit: Exit }).exit;
    for (let i = 0; i < 3; i++) await gate.report(q(), home, T0, { failed: "connect" });
    const s = gate.next(q());
    expect((s as { error: Error }).error).toBeInstanceOf(SourceTransient);
    expect(history.faults()).toEqual([]);
    expect(gate.next(q()).kind).toBe("go");
  });

  test("resumeEarly drops the home fault of that source that ends soonest", async () => {
    const { gate, history } = mk(NO_LIMIT);
    const home = (gate.next(q()) as { exit: Exit }).exit;
    await gate.report(q(), home, T0, { status: 403, retryAt: null });
    for (let i = 0; i < 3; i++) await gate.report(q({ host: "c.test" }), home, T0, { status: 429, retryAt: T0 + MIN });
    gate.resumeEarly("other");
    expect(history.faults()).toHaveLength(2);
    gate.resumeEarly("a");
    expect(history.faults().map((f) => f.host)).toEqual([H]);
    expect(gate.next(q({ host: "c.test" })).kind).toBe("go");
  });

  test("changed() resolves at touch()", async () => {
    const { gate } = mk();
    let done = false;
    const p = gate.changed().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    gate.touch();
    await p;
    expect(done).toBe(true);
  });
});

describe("RoutingGate", () => {
  /** A gate that records what it was asked and goes with its own exit. */
  function fakeGate(name: string) {
    const exit: Exit = { ip: name, faultKey: name, fetch: (async () => new Response(name)) as typeof fetch };
    const log: string[] = [];
    let wake: (() => void) | null = null;
    const g: SourceGate & { log: string[]; exit: Exit } = {
      log,
      exit,
      next: (q): GateStep => (log.push(`next ${q.source}`), { kind: "go", exit }),
      report: async (q, _e, _t, _r: CallResult) => void log.push(`report ${q.source}`),
      resumeEarly: (s) => void log.push(`resume ${s}`),
      changed: () => new Promise<void>((r) => (wake = r)),
      touch: () => {
        log.push("touch");
        wake?.();
      },
    };
    return g;
  }

  test("asks usesProxy before every call; the report goes to the gate that gave the exit", async () => {
    const home = fakeGate("home");
    const pool = fakeGate("pool");
    const on = new Set<string>(["a"]);
    const gate = new RoutingGate({ home, pool, usesProxy: (s) => on.has(s) });
    const a1 = gate.next(q());
    expect(a1).toEqual({ kind: "go", exit: pool.exit });
    expect(gate.next(q({ source: "b" }))).toEqual({ kind: "go", exit: home.exit });
    on.delete("a"); // switched off while the call runs: the call ends on the pool, the next one goes home
    await gate.report(q(), (a1 as { exit: Exit }).exit, T0, { status: 200, retryAt: null });
    expect(pool.log).toEqual(["next a", "report a"]);
    expect(gate.next(q())).toEqual({ kind: "go", exit: home.exit });
    gate.resumeEarly("a");
    on.add("a");
    gate.resumeEarly("a");
    expect(home.log).toEqual(["next b", "next a", "resume a"]);
    expect(pool.log).toEqual(["next a", "report a", "resume a"]);
  });

  test("the use of a call picks the gate; resumeEarly frees the ways of the downloads, or only the one asked for", () => {
    const home = fakeGate("home");
    const pool = fakeGate("pool");
    const gate = new RoutingGate({ home, pool, usesProxy: (_s, use) => use === "chapters" });
    expect(gate.next(q({ use: "chapters" }))).toEqual({ kind: "go", exit: pool.exit });
    expect(gate.next(q({ use: "toc" }))).toEqual({ kind: "go", exit: home.exit });
    expect(gate.next(q({ use: "discover" }))).toEqual({ kind: "go", exit: home.exit });
    home.log.length = pool.log.length = 0;
    gate.resumeEarly("a");
    expect([home.log, pool.log]).toEqual([["resume a"], ["resume a"]]);
    gate.resumeEarly("a", "discover");
    expect([home.log, pool.log]).toEqual([["resume a", "resume a"], ["resume a"]]);
  });

  test("changed() resolves at a change of either gate; touch() wakes both", async () => {
    const home = fakeGate("home");
    const pool = fakeGate("pool");
    const gate = new RoutingGate({ home, pool, usesProxy: () => true });
    let done = false;
    const p = gate.changed().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    pool.touch();
    await p;
    expect(done).toBe(true);
    gate.touch();
    expect(home.log).toContain("touch");
  });
});
