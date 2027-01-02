import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ProxyMode } from "../sources/config";
import { SourceLimited, SourceNoExit, SourceRefused, SourceTransient } from "../sources/errors";
import { FaultRules, type GateEvent } from "../sources/gate";
import { SourceHistory } from "../sources/history";
import { PoliteClient } from "../sources/http";
import { DEFAULT_LIMIT, type SourceLimit } from "../sources/limits";
import type { CheckResult } from "./check";
import { startFakeProxy } from "./fake-proxy";
import { type ProxyLine, parseProxies } from "./parse";
import { ProxyPool } from "./pool";
import { openTunnel, TunnelError } from "./transport";

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const NO_LIMIT: SourceLimit = { perSecond: null, perMinute: null, perHour: null };
const PASS = "Mk-b1-mat-9x";
const bg = { priority: "background" as const, ignoreRobots: true as const };

/** Exit IP of each letter line `http://<letter>.proxy.test:8000`. */
const IP: Record<string, string> = { A: "5.0.0.1", B: "5.0.0.2", C: "5.0.0.3", D: "5.0.0.4" };
const lineText = (w: string) => `http://${w.toLowerCase()}.proxy.test:8000`;
const idOf = (w: string) => lineText(w);
const SESSION_LINE = `http://u-{session}:${PASS}@gate.test:7000`;
const SESSION_ID = "http://u-{session}@gate.test:7000";
const whoOf = (l: ProxyLine) => (l.session ? "S" : l.host.split(".")[0]!.toUpperCase());

type Reply = Response | Error;
type Site = (who: string, url: string, line: ProxyLine, init?: RequestInit) => Reply | Promise<Reply>;
type Call = { who: string; url: string; user: string; at: number };
type Deferred = { promise: Promise<void>; resolve: () => void };
const deferred = (): Deferred => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

const status = (s: number, after?: number) => () => new Response(s === 200 ? "ok" : "", { status: s, headers: after ? { "retry-after": String(after) } : {} });
const connectFail = () => new TypeError("fetch failed", { cause: new TunnelError("connect", "Không nối được tới proxy") });

type RigOptions = {
  lines?: string[]; // letters, or SESSION_LINE
  mode?: ProxyMode;
  fixed?: string | null;
  limit?: SourceLimit;
  site?: Site;
  /** Exit IP of a letter (default IP). */
  ip?: (who: string) => string;
  /** The check of one line; default ok with its exit IP. */
  verdict?: (line: ProxyLine) => CheckResult | Promise<CheckResult>;
  checkOffline?: boolean;
  home?: () => string | null;
  real?: boolean; // the real openTunnel
};

function rig(o: RigOptions = {}) {
  const clock = { t: T0 };
  const now = () => clock.t;
  const calls: Call[] = [];
  const closed: string[] = [];
  const checks: string[][] = [];
  const homeAsked: number[] = [];
  const events: GateEvent[] = [];
  const settings = { mode: o.mode ?? "perRequest", fixed: o.fixed ?? null } as { mode: ProxyMode; fixed: string | null };
  const lim = { v: o.limit ?? NO_LIMIT };
  const state = { site: o.site ?? status(200) };
  const ipOf = o.ip ?? ((w: string) => IP[w] ?? "9.9.9.9");
  const history = SourceHistory.load(null, { now });
  const limitOf = () => lim.v;
  const nameOf = (s: string) => `nguồn ${s}`;
  let onEvent = (e: GateEvent) => void events.push(e);
  const rules = new FaultRules({ history, limitOf, now, onEvent: (e) => onEvent(e) });
  const fakeTunnel = ((line: ProxyLine) => ({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const who = whoOf(line);
      calls.push({ who, url: String(input), user: line.user, at: clock.t });
      clock.t += 10;
      const r = await state.site(who, String(input), line, init);
      if (r instanceof Error) throw r;
      return r;
    }) as typeof fetch,
    close: async () => void closed.push(whoOf(line)),
  })) as unknown as typeof openTunnel;
  const pool = new ProxyPool({
    history,
    rules,
    now,
    limitOf,
    nameOf,
    settings: () => settings,
    onEvent: (e) => onEvent(e),
    openTunnel: o.real ? openTunnel : fakeTunnel,
    checkProxies: async (lines, c) => {
      checks.push(lines.map(whoOf));
      if (o.checkOffline) return { offline: true };
      for (const l of lines) {
        const r = o.verdict ? await o.verdict(l) : ({ ok: true, ip: l.session ? "6.6.6.6" : ipOf(whoOf(l)), country: "VN", ms: 100, at: clock.t } as const);
        c.onResult(l.id, r);
      }
      return { offline: false };
    },
    homeIp: async () => {
      homeAsked.push(clock.t);
      return o.home ? o.home() : "8.8.8.8";
    },
  });
  onEvent = (e) => void events.push(e);
  const text = (o.lines ?? ["A", "B", "C"]).map((w) => (w.length === 1 ? lineText(w) : w)).join("\n");
  pool.setLines(parseProxies(text).lines);
  const client = new PoliteClient({
    userAgent: "n2a/test",
    gate: pool,
    nameOf,
    now,
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw Object.assign(new Error("x"), { name: "AbortError" });
      clock.t += ms;
    },
  });
  const a = client.forSource("a");
  const b = client.forSource("b");
  const get = (u = "https://a.test/x") => a.getText(u, bg);
  const fail = (u?: string) => get(u).then(() => null, (e: unknown) => e as Error);
  const who = () => calls.map((c) => c.who).join(" ");
  const setLines = (ws: string[]) => pool.setLines(parseProxies(ws.map((w) => (w.length === 1 ? lineText(w) : w)).join("\n")).lines);
  return { pool, history, rules, clock, calls, closed, checks, homeAsked, events, settings, lim, state, a, b, get, fail, who, setLines };
}

let pools: ProxyPool[] = [];
const track = <T extends { pool: ProxyPool }>(r: T): T => (pools.push(r.pool), r);
afterEach(async () => {
  for (const p of pools) await p.close();
  pools = [];
  vi.restoreAllMocks();
});

const AFTER: Record<string, number> = { A: 300, B: 100, C: 200 }; // Retry-After per exit, seconds

describe("calls per IP until the stop", () => {
  test.each([
    ["fixed", 1, "A A A"],
    ["fixed", 2, "A A A"],
    ["fixed", 3, "A A A"],
    ["sequential", 1, "A A A"],
    ["sequential", 2, "A A A B B B"],
    ["sequential", 3, "A A A B B B C C C"],
    ["perRequest", 1, "A A A"],
    ["perRequest", 2, "A B A B A B"],
    ["perRequest", 3, "A B C A B C A B C"],
  ] as const)("%s with %i IPs: %s", async (mode, n, expected) => {
    const r = track(rig({ mode, fixed: idOf("A"), lines: ["A", "B", "C"].slice(0, n), limit: DEFAULT_LIMIT, site: (w) => status(429, AFTER[w])() }));
    const e = await r.fail();
    expect(r.who()).toBe(expected);
    expect(e).toBeInstanceOf(SourceLimited);
    const ends = r.pool.rows().flatMap((row) => row.faults.map((f) => f.until!));
    expect((e as SourceLimited).retryAt).toBe(Math.min(...ends));
    if (mode !== "fixed" && n === 3) expect((e as SourceLimited).retryAt).toBe(r.pool.rows().find((x) => x.id === idOf("B"))!.faults[0]!.until);
    // Stopped: the next request calls nothing.
    const before = r.calls.length;
    expect(await r.fail()).toBeInstanceOf(SourceLimited);
    expect(r.calls).toHaveLength(before);
  });
});

describe("perRequest", () => {
  test("perRequest: an IP blocked while the others answer is dropped after 3 calls in all", async () => {
    const r = track(rig({ site: (w) => (w === "B" ? status(429)() : status(200)()) }));
    for (let i = 0; i < 8; i++) expect((await r.get(`https://a.test/${i}`)).status).toBe(200);
    expect(r.calls.filter((c) => c.who === "B")).toHaveLength(3);
    expect(r.pool.rows().find((x) => x.id === idOf("B"))!.faults).toEqual([{ source: "a", kind: "limited", until: expect.any(Number) }]);
  });

  test("a 403 in the first round is not tried in the next ones", async () => {
    const r = track(rig({ site: (w) => (w === "A" ? status(403)() : status(429)()) }));
    const e = await r.fail();
    expect(r.who()).toBe("A B C B C B C");
    expect(e).toBeInstanceOf(SourceLimited);
  });

  test("5xx stops after 3 calls and marks no IP", async () => {
    const r = track(rig({ site: status(503) }));
    const e = await r.fail();
    expect(r.who()).toBe("A B C");
    expect(e).toBeInstanceOf(SourceTransient);
    expect((e as SourceTransient).status).toBe(503);
    expect(r.pool.rows().every((x) => x.faults.length === 0)).toBe(true);
  });
});

describe("stop errors, never a direct call", () => {
  test("the last failure is a 403: SourceRefused", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = track(rig({ site: status(403) }));
    const e = await r.fail();
    expect(r.who()).toBe("A B C");
    expect(e).toBeInstanceOf(SourceRefused);
    expect((e as SourceRefused).ip).toBe(IP.C);
    expect(spy).not.toHaveBeenCalled();
  });

  test("no line connects: SourceNoExit dead", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = track(rig({ site: () => connectFail() }));
    const e = await r.fail();
    expect(r.who()).toBe("A B C A B C A B C");
    expect(e).toBeInstanceOf(SourceNoExit);
    expect((e as SourceNoExit).reason).toBe("dead");
    expect((e as SourceNoExit).retryAt).toBe(Math.min(...r.pool.rows().flatMap((x) => x.faults.map((f) => f.until!))));
    expect(r.pool.rows().every((x) => x.faults.some((f) => f.kind === "connect"))).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  test("an empty list: empty; fixed with no line chosen: not-chosen", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const empty = track(rig({ lines: [] }));
    expect(await empty.fail()).toMatchObject({ reason: "empty" });
    expect(await empty.fail()).toBeInstanceOf(SourceNoExit);
    const none = track(rig({ mode: "fixed", fixed: null }));
    expect(await none.fail()).toMatchObject({ reason: "not-chosen" });
    expect(none.calls).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("a line that gave no answer", () => {
  test("goes after the others for 10 minutes, then takes its turn again", async () => {
    const r = track(rig({ site: (w) => (w === "A" ? connectFail() : status(200)()) }));
    for (let i = 0; i < 4; i++) await r.get();
    expect(r.who()).toBe("A B C B C");
    r.clock.t += 11 * MIN;
    r.state.site = status(200);
    for (let i = 0; i < 3; i++) await r.get();
    expect(r.who()).toBe("A B C B C A B C");
  });

  test("a passed check puts it back at once", async () => {
    const r = track(rig({ site: (w) => (w === "A" ? connectFail() : status(200)()) }));
    await r.get();
    r.state.site = status(200);
    await r.pool.check([idOf("A")]);
    for (let i = 0; i < 2; i++) await r.get();
    expect(r.who()).toBe("A B C A");
  });
});

describe("sequential", () => {
  test("switching IP sends `switched` and moves rows().sources; a freed IP does not take the source back", async () => {
    const r = track(rig({ mode: "sequential", site: (w) => (w === "A" ? status(429, 60)() : status(200)()) }));
    expect((await r.get()).status).toBe(200);
    expect(r.who()).toBe("A A A B");
    expect(r.events).toContainEqual({ type: "switched", source: "a", from: IP.A, to: IP.B, kind: "limited" });
    const rows = r.pool.rows();
    expect(rows.find((x) => x.id === idOf("B"))!.sources).toEqual(["a"]);
    expect(rows.find((x) => x.id === idOf("A"))!.sources).toEqual([]);
    r.clock.t += 2 * MIN;
    r.state.site = status(200);
    await r.get();
    expect(r.calls.at(-1)!.who).toBe("B");
  });

  test("around the circle: A is used again once its fault has ended", async () => {
    const r = track(rig({ mode: "sequential", lines: ["A", "B"], site: (w) => (w === "A" ? status(429, 60)() : status(200)()) }));
    await r.get();
    expect(r.who()).toBe("A A A B");
    r.clock.t += 2 * MIN;
    r.state.site = (w) => (w === "B" ? status(429, 600)() : status(200)());
    await r.get();
    expect(r.who()).toBe("A A A B B B B A");
    expect(r.pool.rows().find((x) => x.id === idOf("A"))!.sources).toEqual(["a"]);
  });

  test("assign applies from the next call; the call under way ends on its IP", async () => {
    const r = track(rig({ mode: "sequential" }));
    await r.get();
    const hold = deferred();
    r.state.site = async () => {
      await hold.promise;
      return status(200)();
    };
    const running = r.get();
    await vi.waitFor(() => expect(r.calls).toHaveLength(2));
    r.pool.assign("a", idOf("C"));
    hold.resolve();
    await running;
    r.state.site = status(200);
    await r.get();
    expect(r.who()).toBe("A A C");
    expect(r.pool.rows().find((x) => x.id === idOf("C"))!.sources).toEqual(["a"]);
  });

  test("assign refuses a dead line and one blocked for this source; moveOn goes to the next line", async () => {
    const r = track(rig({ mode: "sequential", site: (w) => (w === "A" ? status(429)() : status(200)()) }));
    await r.get(); // A blocked for a, bound to B
    expect(() => r.pool.assign("a", idOf("A"))).toThrow(/chặn/);
    r.pool.assign("b", idOf("A")); // another source may use it
    r.history.addFault({ ip: IP.C, host: null, source: "b", kind: "connect", at: r.clock.t, until: r.clock.t + 30 * MIN });
    expect(() => r.pool.assign("a", idOf("C"))).toThrow(/hỏng/);
    expect(() => r.pool.assign("a", "http://khong.co:1")).toThrow();
    r.history.removeFault(r.history.faults().find((f) => f.ip === IP.C)!);
    r.pool.moveOn("a");
    await r.get();
    expect(r.calls.at(-1)!.who).toBe("C");
    expect(r.pool.rows().find((x) => x.id === idOf("C"))!.sources).toEqual(["a"]);
  });
});

describe("mode changes", () => {
  test("to perRequest and back to sequential: still bound to the old IP", async () => {
    const r = track(rig({ mode: "sequential" }));
    await r.get();
    r.pool.assign("a", idOf("B"));
    r.settings.mode = "perRequest";
    await r.get("https://a.test/1");
    await r.get("https://a.test/2");
    expect(r.pool.rows().every((x) => x.sources.length === 0)).toBe(true);
    r.settings.mode = "sequential";
    await r.get("https://a.test/3");
    expect(r.calls.at(-1)!.who).toBe("B");
  });

  test("never bound: the IP called last", async () => {
    const r = track(rig({ mode: "perRequest" }));
    await r.get("https://a.test/1");
    await r.get("https://a.test/2");
    expect(r.who()).toBe("A B");
    r.settings.mode = "sequential";
    await r.get("https://a.test/3");
    expect(r.who()).toBe("A B B");
  });

  test("removing the bound line moves to the next line; removing the fixed line: not-chosen", async () => {
    const r = track(rig({ mode: "sequential" }));
    r.pool.assign("a", idOf("B"));
    await r.get();
    r.setLines(["A", "C", "D"]);
    expect(r.closed).toContain("B");
    await r.get();
    expect(r.who()).toBe("B C");
    expect(r.pool.rows().find((x) => x.id === idOf("C"))!.sources).toEqual(["a"]);

    r.settings.mode = "fixed";
    r.settings.fixed = idOf("A");
    await r.get();
    expect(r.calls.at(-1)!.who).toBe("A");
    r.setLines(["C", "D"]);
    expect(await r.fail()).toMatchObject({ reason: "not-chosen" });
  });
});

describe("exit IPs", () => {
  test("two lines with one exit IP share one limit count and one fault", async () => {
    const r = track(rig({ lines: ["A", "B", "C"], ip: (w) => (w === "C" ? IP.C : "5.5.5.5"), site: (w) => (w === "C" ? status(200)() : status(429)()) }));
    await r.get("https://a.test/1"); // A 429, B 429, C ok
    await r.get("https://a.test/2"); // A 429: third on 5.5.5.5 -> A and B at fault; then C
    expect(r.who()).toBe("A B C A C");
    const rows = r.pool.rows();
    expect(rows.find((x) => x.id === idOf("A"))!.faults).toHaveLength(1);
    expect(rows.find((x) => x.id === idOf("B"))!.faults).toHaveLength(1);
    await r.get("https://a.test/3");
    expect(r.calls.at(-1)!.who).toBe("C");
  });

  test("an IP blocked by one source is still used for another; a connect fault holds for every source", async () => {
    const r = track(rig({ lines: ["A"], site: (_w, url) => (url.includes("a.test") ? status(429)() : status(200)()) }));
    expect(await r.fail()).toBeInstanceOf(SourceLimited);
    expect((await r.b.getText("https://b.test/x", bg)).status).toBe(200);

    const c = track(rig({ lines: ["A", "B"], site: (w) => (w === "A" ? connectFail() : status(200)()) }));
    for (let i = 1; i <= 3; i++) {
      await c.get(`https://a.test/${i}`);
      c.clock.t += 11 * MIN; // A's turn comes again
    }
    expect(c.who()).toBe("A B A B A B");
    await c.b.getText("https://b.test/1", bg);
    await c.b.getText("https://b.test/2", bg);
    expect(c.who()).toBe("A B A B A B B B");
  });
});

describe("407", () => {
  test("never called again even after 30 minutes; fixing the line's password brings it back", async () => {
    const site = http.createServer((_q, s) => void s.end("ok"));
    await new Promise<void>((res) => site.listen(0, "127.0.0.1", res));
    const port = (site.address() as AddressInfo).port;
    const proxy = await startFakeProxy({ scheme: "http", user: "u", pass: PASS, route: () => port });
    try {
      const wrong = `http://u:sai@127.0.0.1:${proxy.port}`;
      const r = track(rig({ real: true, lines: [wrong], ip: () => "7.7.7.7", verdict: () => ({ ok: true, ip: "7.7.7.7", country: "VN", ms: 1, at: 0 }) }));
      const url = `http://127.0.0.1:${port}/x`;
      const e = await r.fail(url);
      expect(e).toBeInstanceOf(SourceNoExit);
      expect(proxy.connections).toBe(1);
      expect(r.pool.rows()[0]!.faults).toEqual([{ source: "a", kind: "auth", until: null }]);
      r.clock.t += 31 * MIN;
      expect(await r.fail(url)).toBeInstanceOf(SourceNoExit);
      expect(proxy.connections).toBe(1);
      r.setLines([`http://u:${PASS}@127.0.0.1:${proxy.port}`]);
      expect((await r.get(url)).text).toBe("ok");
      expect(JSON.stringify(r.pool.rows())).not.toContain(PASS);
    } finally {
      await proxy.close();
      site.closeAllConnections();
      await new Promise((res) => site.close(res));
    }
  });
});

describe("407 keyed by line", () => {
  test("a wrong login on one line never marks another line that goes out through the same IP", async () => {
    const auth = () => new TypeError("fetch failed", { cause: new TunnelError("auth", "Proxy đòi đăng nhập") });
    const r = track(rig({ lines: ["A", "B"], ip: () => "7.7.7.7", site: (w) => (w === "A" ? auth() : status(200)()) }));
    expect((await r.get("https://a.test/1")).status).toBe(200);
    expect(r.who()).toBe("A B");
    const rows = r.pool.rows();
    expect(rows.find((x) => x.id === idOf("A"))!.faults).toEqual([{ source: "a", kind: "auth", until: null }]);
    expect(rows.find((x) => x.id === idOf("B"))!.faults).toEqual([]);
    expect(r.history.faults()[0]!.ip).toBe(idOf("A"));
    expect((await r.get("https://a.test/2")).status).toBe(200);
    expect(r.who()).toBe("A B B");
  });

  test("sequential: after a wrong login the source goes on with the next line, also when it shares the exit IP", async () => {
    const auth = () => new TypeError("fetch failed", { cause: new TunnelError("auth", "Proxy đòi đăng nhập") });
    const r = track(rig({ mode: "sequential", lines: ["A", "B"], ip: () => "7.7.7.7", site: (w) => (w === "A" ? auth() : status(200)()) }));
    expect((await r.get("https://a.test/1")).status).toBe(200);
    expect(r.who()).toBe("A B");
    expect(r.pool.rows().find((x) => x.id === idOf("B"))!.sources).toEqual(["a"]);
  });

  test("sequential: an IP blocked by the site is not called again through another line", async () => {
    const r = track(rig({ mode: "sequential", ip: (w) => (w === "C" ? "7.7.7.8" : "7.7.7.7"), site: (w) => (w === "C" ? status(200)() : status(403)()) }));
    expect((await r.get("https://a.test/1")).status).toBe(200);
    expect(r.who()).toBe("A C");
  });
});

describe("clock set back", () => {
  test("onlineUntil and autoCheckAfter far ahead of now count as passed", async () => {
    const r = track(rig({ lines: ["A", "B"], checkOffline: true }));
    // A check finds the network down: no automatic check for 30 s.
    await r.pool.check();
    const n = r.checks.length;
    r.clock.t -= 10 * MIN; // the clock goes back 10 minutes: the 30 s pause must not become 10 min 30 s
    await r.fail();
    expect(r.checks.length).toBeGreaterThan(n);
  });
});

describe("{session}", () => {
  test("sequential keeps one code while it works; each try after a failure takes a new one; 3 failing codes fault the line", async () => {
    const r = track(rig({ mode: "sequential", lines: [SESSION_LINE] }));
    await r.get("https://a.test/1");
    await r.get("https://a.test/2");
    const users = () => r.calls.map((c) => c.user);
    expect(users()[0]).toMatch(/^u-[a-z0-9]{8}$/);
    expect(users()[1]).toBe(users()[0]);
    r.state.site = status(429);
    expect(await r.fail("https://a.test/3")).toBeInstanceOf(SourceLimited);
    const failing = users().slice(2);
    expect(failing).toHaveLength(3);
    expect(failing[0]).toBe(users()[0]); // the code that worked is kept until it fails
    expect(new Set(failing).size).toBe(3);
    expect(r.pool.rows()[0]!.faults).toEqual([{ source: "a", kind: "limited", until: expect.any(Number) }]);
    expect(r.closed.length).toBeGreaterThanOrEqual(3);
  });

  test("perRequest takes a new code every call", async () => {
    const r = track(rig({ lines: [SESSION_LINE] }));
    for (let i = 0; i < 3; i++) await r.get(`https://a.test/${i}`);
    expect(new Set(r.calls.map((c) => c.user)).size).toBe(3);
  });
});

describe("network down", () => {
  test("two proxies in a row fail to connect, home is offline → SourceTransient \"Mất kết nối mạng\", no fault left", async () => {
    const r = track(rig({ lines: ["A", "B"], site: () => connectFail(), home: () => null }));
    const e = await r.fail();
    expect(e).toBeInstanceOf(SourceTransient);
    expect(e!.message).toMatch(/mất kết nối mạng/i);
    expect(r.who()).toBe("A B");
    expect(r.history.faults()).toEqual([]);
    expect(r.pool.rows().every((x) => x.faults.length === 0)).toBe(true);
    // The network is back: no count was left from before.
    r.state.site = status(200);
    expect((await r.get()).status).toBe(200);
  });

  test("the network is up: the faults stay, and the answer is kept 30 s", async () => {
    const r = track(rig({ lines: ["A", "B"], site: () => connectFail() }));
    const e = await r.fail();
    expect(e).toBeInstanceOf(SourceNoExit);
    expect(r.history.faults()).toHaveLength(2);
    expect(r.homeAsked).toHaveLength(1);
  });

  test("the only proxy fails and home is offline → no fault", async () => {
    const r = track(rig({ lines: ["A"], site: () => connectFail(), home: () => null }));
    const e = await r.fail();
    expect(e).toBeInstanceOf(SourceTransient);
    expect(e!.message).toMatch(/mất kết nối mạng/i);
    expect(r.who()).toBe("A A A");
    expect(r.history.faults()).toEqual([]);
  });
});

describe("calls cut by n2a", () => {
  test("a call aborted by the user (Stop) leaves no fault, no chain entry, no count, and frees its tunnel", async () => {
    const r = track(rig({ lines: ["A", "B"], site: (w) => (w === "A" ? connectFail() : status(200)()) }));
    await r.get("https://a.test/1"); // A: connect failure (chain: A), then B answers (chain cleared)
    r.clock.t += 11 * MIN; // A takes its turn again
    r.state.site = (w, _u, _l, init) =>
      w === "B"
        ? new Promise<Reply>((_res, rej) => init!.signal!.addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" }))))
        : connectFail();
    // A fails once more (chain: A), then B hangs until the user stops it.
    const ctl = new AbortController();
    const running = r.a.getText("https://a.test/2", { ...bg, signal: ctl.signal }).catch((e: Error) => e);
    await vi.waitFor(() => expect(r.who()).toBe("A B A B"));
    ctl.abort();
    expect((await running as Error).name).toBe("AbortError");
    expect(r.homeAsked).toEqual([]); // B's cut call joined no chain
    expect(r.history.faults()).toEqual([]);
    // A cut call frees its tunnel at once.
    r.setLines(["A", "C"]);
    expect(r.closed).toEqual(["B"]);
    r.setLines(["A", "B"]);
    // The cut call counted as no failure: B takes two 429s (not three) and still answers.
    let n = 0;
    r.state.site = (w) => (w === "B" ? (++n <= 2 ? status(429)() : status(200)()) : connectFail());
    r.clock.t += 11 * MIN; // A takes its turn again
    expect((await r.get("https://a.test/3")).status).toBe(200);
    expect(r.who().split(" ").slice(-4).join(" ")).toBe("A B B B");
    expect(r.history.faults().map((f) => f.ip)).toEqual([IP.A]); // A's third connect failure, a real one
    r.setLines(["C"]);
    expect(r.closed).toEqual(["B", "A", "B"]);
  });

  test("a body refused for its size (over maxBytes) frees the tunnel", async () => {
    const r = track(rig({ lines: ["A"], site: () => new Response("x".repeat(100)) }));
    await expect(r.a.getBytes("https://a.test/big", { ...bg, maxBytes: 10 })).rejects.toThrow(/quá lớn/);
    expect(r.history.faults()).toEqual([]);
    r.setLines(["B"]);
    expect(r.closed).toEqual(["A"]);
  });
});

describe("checks", () => {
  test("the first need checks by itself and calls as soon as one line has passed", async () => {
    const gateB = deferred();
    const r = track(
      rig({
        verdict: async (l) => {
          if (whoOf(l) !== "A") await gateB.promise;
          return { ok: true, ip: IP[whoOf(l)]!, country: "VN", ms: 1, at: 0 };
        },
      }),
    );
    expect(r.pool.rows().every((x) => x.check === "unchecked")).toBe(true);
    await r.get();
    expect(r.who()).toBe("A");
    expect(r.checks).toEqual([["A", "B", "C"]]);
    expect(r.pool.rows().map((x) => (typeof x.check === "string" ? x.check : "ok"))).toEqual(["ok", "checking", "checking"]);
    gateB.resolve();
    await vi.waitFor(() => expect(r.pool.rows().every((x) => typeof x.check === "object")).toBe(true));
  });

  test("a passed check drops connect/timeout/cert marks, keeps limited/refused", async () => {
    const r = track(rig());
    await r.pool.check();
    const t = r.clock.t;
    for (const kind of ["connect", "limited"] as const) {
      r.history.addFault({ ip: IP.A, host: kind === "connect" ? null : "a.test", source: "a", kind, at: t, until: t + 30 * MIN });
    }
    r.history.addFault({ ip: IP.B, host: "a.test", source: "a", kind: "refused", at: t, until: t + 30 * MIN });
    await r.pool.check([idOf("A"), idOf("B")]);
    expect(r.history.faults().map((f) => `${f.ip} ${f.kind}`).sort()).toEqual([`${IP.A} limited`, `${IP.B} refused`]);
  });

  test("after a 30-minute network fault the line is checked again before use", async () => {
    const r = track(rig({ lines: ["A", "B"], site: (w) => (w === "A" ? connectFail() : status(200)()) }));
    for (let i = 0; i < 3; i++) {
      r.clock.t += 11 * MIN; // A takes its turn again
      await r.get(`https://a.test/${i}`);
    }
    expect(r.history.faults()).toHaveLength(1);
    expect(r.checks).toEqual([["A", "B"]]);
    r.clock.t += 31 * MIN;
    r.state.site = status(200);
    await r.get("https://a.test/9");
    expect(r.checks).toEqual([["A", "B"], ["A"]]);
  });

  test("an offline check marks no line", async () => {
    const r = track(rig({ checkOffline: true }));
    expect(await r.pool.check()).toEqual({ offline: true });
    expect(r.pool.rows().map((x) => x.check)).toEqual(["unchecked", "unchecked", "unchecked"]);
    expect(r.history.faults()).toEqual([]);
    // A request then stops on the network, it does not loop on checks.
    const e = await r.fail();
    expect(e).toBeInstanceOf(SourceTransient);
    expect(r.calls).toHaveLength(0);
  });
});

describe("resumeEarly", () => {
  test("every IP at fault: the one that ends soonest is used; an IP still usable: nothing changes", async () => {
    const r = track(rig({ lines: ["A", "B"], site: (w) => status(429, w === "A" ? 600 : 300)() }));
    expect(await r.fail()).toBeInstanceOf(SourceLimited);
    r.pool.resumeEarly("a");
    expect(r.history.faults().map((f) => f.ip)).toEqual([IP.A]);
    r.state.site = status(200);
    await r.get();
    expect(r.calls.at(-1)!.who).toBe("B");
    r.pool.resumeEarly("a");
    expect(r.history.faults().map((f) => f.ip)).toEqual([IP.A]);
  });
});

test("rows() has no password", async () => {
  const r = track(rig({ lines: ["A", `http://user:${PASS}@1.2.3.4:8000`, `socks5://x:${PASS}@1.2.3.5:1080`, SESSION_LINE] }));
  await r.pool.check();
  const rows = r.pool.rows();
  expect(JSON.stringify(rows)).not.toContain(PASS);
  expect(rows.map((x) => x.shown)).toEqual([lineText("A"), "http://user:•••@1.2.3.4:8000", "socks5://x:•••@1.2.3.5:1080", "http://u-{session}:•••@gate.test:7000"]);
  expect(rows.map((x) => x.session)).toEqual([false, false, false, true]);
  expect(rows[3]!.id).toBe(SESSION_ID);
});

test("same history, same suggestion in every mode", async () => {
  const seen: unknown[] = [];
  for (const mode of ["fixed", "sequential", "perRequest"] as const) {
    const r = track(rig({ mode, fixed: idOf("A"), lines: ["A", "B"], site: (w) => (w === "A" ? status(429)() : status(200)()) }));
    for (let i = 0; i < 20; i++) r.history.recordCall("a.test", IP.A, r.clock.t - 40_000 + i * 1000, true);
    r.pool.assign("a", idOf("A"));
    if (mode === "perRequest") {
      // The pointer is on B, so A comes next.
      r.settings.mode = "sequential";
      r.pool.assign("a", idOf("B"));
      await r.get("https://a.test/0");
      r.settings.mode = "perRequest";
    }
    await r.get().catch(() => null);
    const b = r.history.blockOf("a");
    expect(b?.ip).toBe(IP.A);
    seen.push({ ...b!.suggestion, m: b!.m, h: b!.h });
  }
  expect(seen[1]).toEqual(seen[0]);
  expect(seen[2]).toEqual(seen[0]);
  expect(seen[0]).toMatchObject({ kind: "set", field: "perMinute" });
});
