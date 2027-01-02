import { describe, expect, test } from "vitest";
import { SourceBusy, SourceLimited, SourceNotFound, SourceRefused, SourceTransient } from "./errors";
import { FaultRules, type GateEvent, HomeGate } from "./gate";
import { HOME_IP, SourceHistory } from "./history";
import { PoliteClient } from "./http";
import { DEFAULT_LIMIT, type SourceLimit } from "./limits";
import type { SourceWait } from "./types";

type Call = { url: string; at: number; ua: string | null };
type Handler = (url: string, n: number, init?: RequestInit) => Response | Promise<Response>;
type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

const T0 = 1_800_000_000_000;
const NO_LIMIT: SourceLimit = { perSecond: null, perMinute: null, perHour: null };
const abortErr = () => Object.assign(new Error("x"), { name: "AbortError" });

/** A client over a real HomeGate and SourceHistory, a fake clock and a fake fetch (each call takes 10 ms). */
function rig(handler: Handler, o: { limit?: SourceLimit; sleep?: (clock: { t: number }) => Sleep; timeoutMs?: number } = {}) {
  const clock = { t: T0 };
  const now = () => clock.t;
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const counts = new Map<string, number>();
  const lim = { v: o.limit ?? DEFAULT_LIMIT };
  const limitAsked: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const n = (counts.get(url) ?? 0) + 1;
    counts.set(url, n);
    calls.push({ url, at: clock.t, ua: new Headers(init?.headers).get("user-agent") });
    clock.t += 10;
    return handler(url, n, init);
  }) as typeof fetch;
  const history = SourceHistory.load(null, { now });
  const events: GateEvent[] = [];
  const limitOf = (s: string) => (limitAsked.push(s), lim.v);
  const rules = new FaultRules({ history, limitOf, now, onEvent: (e) => events.push(e) });
  const gate = new HomeGate({ history, rules, limitOf, nameOf: () => "Nguồn A", fetch: fetchFn, now });
  const defaultSleep: Sleep = async (ms, signal) => {
    if (signal?.aborted) throw abortErr();
    sleeps.push(ms);
    clock.t += ms;
  };
  const client = new PoliteClient({ userAgent: "n2a/1.2.3", gate, nameOf: () => "Nguồn A", now, sleep: o.sleep?.(clock) ?? defaultSleep, timeoutMs: o.timeoutMs });
  const http = client.forSource("a");
  const pages = (u: string) => calls.filter((c) => c.url === u);
  return { http, client, gate, history, rules, events, calls, sleeps, clock, lim, limitAsked, pages };
}

const limited = (after?: string) => new Response("", { status: 429, headers: after ? { "retry-after": after } : {} });
const bg = { priority: "background" as const };
const ia = { priority: "interactive" as const };
const page = (url: string) => (url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("hi"));
const A = "https://a.test/x";
const robotsOk = (h: (u: string, n: number) => Response | Promise<Response>): Handler => (u, n) => (u.endsWith("/robots.txt") ? page(u) : h(u, n));
const failWith = (e: unknown) => () => Promise.reject(e);

describe("PoliteClient", () => {
  test("sends User-Agent n2a/<version> and nothing browser-like", async () => {
    const { http, calls } = rig(page);
    await http.getText(A, ia);
    expect(calls.every((c) => c.ua === "n2a/1.2.3")).toBe(true);
    expect(calls.every((c) => !/mozilla|chrome/i.test(c.ua ?? ""))).toBe(true);
  });

  test("one request at a time per host, calls 200 ms apart by the default limit", async () => {
    const { http, calls } = rig(page);
    await Promise.all([1, 2, 3].map((i) => http.getText(`${A}${i}`, bg)));
    expect(calls.filter((c) => !c.url.endsWith("robots.txt"))).toHaveLength(3);
    for (let i = 1; i < calls.length; i++) expect(calls[i]!.at - calls[i - 1]!.at).toBe(200);
  });

  test("two hosts do not wait for each other", async () => {
    const { http, calls } = rig(page);
    await Promise.all([http.getText("https://a.test/1", bg), http.getText("https://b.test/1", bg)]);
    const urls = calls.map((c) => c.url);
    expect(urls.indexOf("https://b.test/robots.txt")).toBeLessThan(urls.indexOf("https://a.test/1"));
  });

  test("interactive requests jump the background queue", async () => {
    const { http, calls } = rig(page);
    const ps = [http.getText(`${A}1`, bg), http.getText(`${A}2`, bg), http.getText(`${A}3`, bg), http.getText(`${A}9`, ia)];
    await Promise.all(ps);
    expect(calls.map((c) => c.url).filter((u) => !u.endsWith("robots.txt"))).toEqual([`${A}1`, `${A}9`, `${A}2`, `${A}3`]);
  });

  test("covers come last: a search and a download go before the covers already waiting", async () => {
    const { http, calls } = rig(page);
    const cover = (n: number) => http.getText(`${A}cover${n}`, { priority: "cover" });
    await Promise.all([cover(1), cover(2), cover(3), http.getText(`${A}dl`, bg), http.getText(`${A}search`, ia)]);
    expect(calls.map((c) => c.url.slice(A.length)).filter((u) => !calls[0]!.url.endsWith(u))).toEqual(["cover1", "search", "dl", "cover2", "cover3"]);
  });

  describe("results", () => {
    test("429 three times: calls 200 ms apart, Retry-After not waited, then SourceLimited", async () => {
      const r = rig(robotsOk(() => limited("60")));
      const e = await r.http.getText(A, bg).catch((x) => x);
      expect(e).toBeInstanceOf(SourceLimited);
      expect(e.ip).toBe(HOME_IP);
      const sent = r.pages(A);
      expect(sent).toHaveLength(3);
      expect(sent[1]!.at - sent[0]!.at).toBe(200);
      expect(sent[2]!.at - sent[1]!.at).toBe(200);
      expect(r.sleeps.reduce((a, b) => a + b, 0)).toBeLessThan(1000);
      expect(e.retryAt).toBe(sent[2]!.at + 10 + 60_000);

      const none = rig(robotsOk(() => limited()));
      const n = await none.http.getText(A, bg).catch((x) => x);
      expect(n.retryAt).toBe(none.pages(A)[2]!.at + 10 + 600_000);
    });

    test("Retry-After as an HTTP date sets retryAt; garbage or a negative number counts as absent", async () => {
      const date = new Date(T0 + 3_600_000).toUTCString();
      const d = rig(robotsOk(() => limited(date)));
      expect((await d.http.getText(A, bg).catch((x) => x)).retryAt).toBe(T0 + 3_600_000);
      for (const bad of ["abc", "-5"]) {
        const r = rig(robotsOk(() => limited(bad)));
        const e = await r.http.getText(A, bg).catch((x) => x);
        expect(e.retryAt).toBe(r.pages(A)[2]!.at + 10 + 600_000);
      }
    });

    test("Retry-After 0 or a past HTTP date: stopped after 3 calls, the fault lasts 10 minutes", async () => {
      for (const after of ["0", new Date(T0 - 3_600_000).toUTCString()]) {
        const r = rig(robotsOk(() => limited(after)));
        const e = await r.http.getText(A, bg).catch((x) => x);
        expect(e).toBeInstanceOf(SourceLimited);
        expect(r.pages(A)).toHaveLength(3);
        const end = r.pages(A)[2]!.at + 10 + 600_000;
        expect(e.retryAt).toBe(end);
        expect(r.history.faultOf(HOME_IP, "a.test")).toMatchObject({ kind: "limited", until: end });
        await expect(r.http.getText(`${A}2`, bg)).rejects.toBeInstanceOf(SourceLimited);
        expect(r.pages(`${A}2`)).toHaveLength(0);
      }
    });

    test("429, 429, 200, 429, 429, 200: no IP fault", async () => {
      const seq = [429, 429, 200, 429, 429, 200];
      let i = 0;
      const r = rig(robotsOk(() => (seq[i++] === 429 ? limited() : new Response("ok"))));
      expect((await r.http.getText(`${A}1`, bg)).text).toBe("ok");
      expect((await r.http.getText(`${A}2`, bg)).text).toBe("ok");
      expect(r.history.faults()).toEqual([]);
    });

    test("failures of two requests on one IP add up", async () => {
      const ctl = new AbortController();
      let n = 0;
      const r = rig(robotsOk(() => {
        n++;
        if (n === 3) {
          ctl.abort();
          return Promise.reject(abortErr());
        }
        return limited();
      }));
      await expect(r.http.getText(`${A}1`, { ...bg, signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
      const e = await r.http.getText(`${A}2`, bg).catch((x) => x);
      expect(e).toBeInstanceOf(SourceLimited);
      expect(r.pages(`${A}2`)).toHaveLength(1);
      expect(r.history.faultOf(HOME_IP, "a.test")).toMatchObject({ kind: "limited" });
    });

    test("403 calls once and marks 24 h; 401 the same", async () => {
      for (const status of [403, 401]) {
        const r = rig(robotsOk(() => new Response("", { status })));
        const e = await r.http.getText(A, bg).catch((x) => x);
        expect(e).toBeInstanceOf(SourceRefused);
        expect(e.ip).toBe(HOME_IP);
        expect(r.pages(A)).toHaveLength(1);
        expect(r.history.faultOf(HOME_IP, "a.test")).toMatchObject({ kind: "refused", until: r.clock.t + 24 * 3_600_000 });
      }
    });

    test("503 calls three times, SourceTransient status 503, no fault", async () => {
      const r = rig(robotsOk(() => new Response("", { status: 503 })));
      const e = await r.http.getText(A, bg).catch((x) => x);
      expect(e).toBeInstanceOf(SourceTransient);
      expect(e.status).toBe(503);
      expect(r.pages(A)).toHaveLength(3);
      expect(r.history.faults()).toEqual([]);
      expect(r.sleeps.reduce((a, b) => a + b, 0)).toBeLessThan(1000);
    });

    test("robots disallow and a login redirect call once, no fault", async () => {
      const r = rig((u) => {
        if (u.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /pub/\n");
        if (u.endsWith("/login")) return new Response("", { status: 302, headers: { location: "/dang-nhap?next=1" } });
        return new Response("x");
      });
      const e = await r.http.getText("https://a.test/pub/1", ia).catch((x) => x);
      expect(e).toBeInstanceOf(SourceRefused);
      expect(e.ip).toBeNull();
      expect(r.calls.map((c) => c.url)).toEqual(["https://a.test/robots.txt"]);
      await expect(r.http.getText("https://a.test/login", ia)).rejects.toBeInstanceOf(SourceRefused);
      expect(r.pages("https://a.test/login")).toHaveLength(1);
      expect(r.history.faults()).toEqual([]);
    });

    test("404 is not a failure and resets the count", async () => {
      let n = 0;
      const r = rig(robotsOk(() => (++n % 3 === 0 ? new Response("", { status: 404 }) : limited())));
      await expect(r.http.getText(`${A}1`, bg)).rejects.toBeInstanceOf(SourceNotFound);
      await expect(r.http.getText(`${A}2`, bg)).rejects.toBeInstanceOf(SourceNotFound);
      expect(r.history.faults()).toEqual([]);
    });

    test("home network error: three calls, SourceTransient, no fault", async () => {
      const r = rig(robotsOk(failWith(new TypeError("fetch failed"))));
      const e = await r.http.getText(A, bg).catch((x) => x);
      expect(e).toBeInstanceOf(SourceTransient);
      expect(e.status).toBeNull();
      expect(r.pages(A)).toHaveLength(3);
      expect(r.history.faults()).toEqual([]);
      // the next request tries again
      expect(r.pages(`${A}2`)).toHaveLength(0);
      await r.http.getText(`${A}2`, bg).catch(() => undefined);
      expect(r.pages(`${A}2`)).toHaveLength(3);
    });

    test("a network error then success is fine", async () => {
      let fails = 2;
      const r = rig(robotsOk(() => (fails-- > 0 ? Promise.reject(new TypeError("fetch failed")) : new Response("ok"))));
      expect((await r.http.getText(A, ia)).text).toBe("ok");
    });

    test("a hung request times out; three timeouts are SourceTransient", async () => {
      const r = rig(
        (u, _n, init) =>
          u.endsWith("robots.txt") ? page(u) : new Promise((_, rej) => init!.signal!.addEventListener("abort", () => rej(abortErr()))),
        { timeoutMs: 30, limit: NO_LIMIT },
      );
      const e = await r.http.getText(A, ia).catch((x) => x);
      expect(e).toBeInstanceOf(SourceTransient);
      expect(e.message).toMatch(/không trả lời/);
      expect(r.pages(A)).toHaveLength(3);
      expect(r.history.faults()).toEqual([]);
    });

    test("an aborted call is in the history but not a failure", async () => {
      const ctl = { c: new AbortController(), abort: true };
      const r = rig(robotsOk(() => {
        if (!ctl.abort) return new Response("ok");
        ctl.c.abort();
        return Promise.reject(abortErr());
      }));
      for (let i = 0; i < 3; i++) {
        ctl.c = new AbortController();
        await expect(r.http.getText(`${A}${i}`, { ...bg, signal: ctl.c.signal })).rejects.toMatchObject({ name: "AbortError" });
      }
      expect(r.history.calls("a.test", HOME_IP)).toHaveLength(4); // robots + 3 aborted pages
      expect(r.history.faults()).toEqual([]);
      ctl.abort = false;
      expect((await r.http.getText(`${A}9`, bg)).text).toBe("ok");
    });

    test("the block record is made at the first 429, even when the retry succeeds", async () => {
      let n = 0;
      const r = rig(robotsOk(() => (++n === 4 ? limited() : new Response("ok"))));
      for (let i = 1; i <= 4; i++) await r.http.getText(`${A}${i}`, bg);
      // robots + 3 pages were ok before the 429; the 429 is not counted
      expect(r.history.blockOf("a")).toMatchObject({ host: "a.test", ip: HOME_IP, status: 429, m: 4, h: 4, suggestion: { kind: "set", field: "perMinute", value: 3 } });
      expect(r.history.faults()).toEqual([]);
    });
  });

  describe("faults", () => {
    const blocked = () => rig((u) => (u.endsWith("/robots.txt") ? page(u) : u.startsWith("https://a.test/") ? limited("120") : new Response("ok")));

    test("after a fault the next request makes no call; another host still works", async () => {
      const r = blocked();
      await r.http.getText(A, bg).catch(() => undefined);
      const before = r.calls.length;
      await expect(r.http.getText(`${A}2`, ia)).rejects.toBeInstanceOf(SourceLimited);
      await expect(r.http.getText(`${A}3`, bg)).rejects.toBeInstanceOf(SourceLimited);
      expect(r.calls).toHaveLength(before);
      expect((await r.http.getText("https://b.test/1", bg)).text).toBe("ok");
    });

    test("after the fault ends the IP is used again", async () => {
      const r = blocked();
      await r.http.getText(A, bg).catch(() => undefined);
      r.clock.t += 121_000;
      const before = r.pages(`${A}2`).length;
      await r.http.getText(`${A}2`, bg).catch(() => undefined);
      expect(r.pages(`${A}2`).length).toBe(before + 3);
    });

    test("resumeEarly lets one IP through before that", async () => {
      const r = blocked();
      await r.http.getText(A, bg).catch(() => undefined);
      r.gate.resumeEarly("a");
      await r.http.getText(`${A}2`, bg).catch(() => undefined);
      expect(r.pages(`${A}2`)).toHaveLength(3);
    });
  });

  describe("limits", () => {
    /** Sleeps over 1 s hang until abort; shorter ones pass the clock. */
    const hanging = (clock: { t: number }): Sleep => async (ms, signal) => {
      if (signal?.aborted) throw abortErr();
      if (ms <= 1000) {
        clock.t += ms;
        return;
      }
      await new Promise<void>((_, rej) => signal?.addEventListener("abort", () => rej(abortErr()), { once: true }));
    };

    test("perMinute 2: the third call waits until second 60; other hosts and an interactive SourceBusy meanwhile", async () => {
      const r = rig(page, { limit: { perSecond: 5, perMinute: 2, perHour: null }, sleep: hanging });
      await r.http.getText(`${A}1`, bg); // robots + page
      const waits: SourceWait[] = [];
      const ctl = new AbortController();
      const waiting = r.http.getText(`${A}2`, { ...bg, signal: ctl.signal, onWait: (w) => waits.push(w) });
      await new Promise((res) => setTimeout(res, 5));
      expect(waits).toEqual([{ why: "limit", until: T0 + 60_000 }]);
      expect((await r.http.getText("https://b.test/1", ia)).text).toBe("hi");
      const busy = await r.http.getText(`${A}3`, ia).catch((x) => x);
      expect(busy).toBeInstanceOf(SourceBusy);
      expect(busy.retryAt).toBe(T0 + 60_000);
      expect(r.pages(`${A}2`)).toHaveLength(0);
      expect(r.pages(`${A}3`)).toHaveLength(0);
      ctl.abort();
      await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    });

    test("raising the limit and touch() wakes a waiting request at once", async () => {
      const r = rig(page, { limit: { perSecond: 5, perMinute: null, perHour: 2 }, sleep: hanging });
      await r.http.getText(`${A}1`, bg);
      const waits: SourceWait[] = [];
      const p = r.http.getText(`${A}2`, { ...bg, onWait: (w) => waits.push(w) });
      await new Promise((res) => setTimeout(res, 5));
      expect(waits).toEqual([{ why: "limit", until: T0 + 3_600_000 }]);
      r.lim.v = { perSecond: 5, perMinute: null, perHour: 100 };
      r.gate.touch();
      expect((await p).text).toBe("hi");
    });

    test("a wait of 1 s or less keeps the lane", async () => {
      const r = rig(page, { limit: { perSecond: 1, perMinute: null, perHour: null } });
      const waits: SourceWait[] = [];
      await Promise.all([r.http.getText(`${A}1`, bg), r.http.getText(`${A}2`, { ...bg, onWait: (w) => waits.push(w) })]);
      expect(waits).toEqual([]);
      const at = r.calls.map((c) => c.at);
      expect(at[1]! - at[0]!).toBe(1000);
    });

    test("robots.txt, redirect hops and covers on another host are counted, under the same source limit", async () => {
      const r = rig((u) => {
        if (u.endsWith("/robots.txt")) return page(u);
        if (u.endsWith("/r")) return new Response("", { status: 301, headers: { location: "/final" } });
        return new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } });
      });
      await r.http.getText("https://a.test/r", bg);
      await r.http.getBytes("https://cdn.test/c.png", ia);
      expect(r.history.calls("a.test", HOME_IP)).toHaveLength(3);
      expect(r.history.calls("cdn.test", HOME_IP)).toHaveLength(2);
      expect(new Set(r.limitAsked)).toEqual(new Set(["a"]));
    });
  });

  test("abort while waiting for the limit rejects at once", async () => {
    const r = rig(page, {
      limit: { perSecond: null, perMinute: 2, perHour: null },
      sleep: () => async (_ms, signal) => {
        if (signal?.aborted) throw abortErr();
        await new Promise<void>((_, rej) => signal?.addEventListener("abort", () => rej(abortErr()), { once: true }));
      },
    });
    await r.http.getText(`${A}1`, { priority: "background" }).catch(() => undefined);
    const ctl = new AbortController();
    const p = r.http.getText(`${A}2`, { ...bg, signal: ctl.signal });
    await new Promise((res) => setTimeout(res, 5));
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  test("robots.txt is fetched once per host per 24 h; 404 robots allows all", async () => {
    const r = rig(page);
    await r.http.getText(`${A}1`, ia);
    await r.http.getText(`${A}2`, ia);
    expect(r.calls.filter((c) => c.url.endsWith("robots.txt"))).toHaveLength(1);
    r.clock.t += 24 * 3600 * 1000;
    await r.http.getText(`${A}3`, ia);
    expect(r.calls.filter((c) => c.url.endsWith("robots.txt"))).toHaveLength(2);
  });

  test("404 gives SourceNotFound; a redirect to another host gives SourceRefused; a same-host one is followed", async () => {
    const { http } = rig((u) => {
      if (u.endsWith("robots.txt")) return page(u);
      if (u.endsWith("/404")) return new Response("", { status: 404 });
      if (u.endsWith("/away")) return new Response("", { status: 302, headers: { location: "https://other.test/" } });
      if (u.endsWith("/same")) return new Response("", { status: 301, headers: { location: "/final" } });
      return new Response("done");
    });
    const get = (p: string) => http.getText(`https://a.test${p}`, ia);
    await expect(get("/404")).rejects.toBeInstanceOf(SourceNotFound);
    await expect(get("/away")).rejects.toBeInstanceOf(SourceRefused);
    expect((await get("/same")).text).toBe("done");
  });

  test("robots.txt answers: 403 refuses, a network error and 503 are SourceTransient after 3 calls, a 429 is retried at once", async () => {
    const withRobots = (h: () => Response | Promise<Response>) => rig((u) => (u.endsWith("robots.txt") ? h() : new Response("x")));
    const a = withRobots(() => new Response("", { status: 403 }));
    await expect(a.http.getText(A, ia)).rejects.toBeInstanceOf(SourceRefused);
    expect(a.calls.map((c) => c.url)).toEqual(["https://a.test/robots.txt"]);

    const b = withRobots(failWith(new TypeError("fetch failed")));
    await expect(b.http.getText(A, ia)).rejects.toBeInstanceOf(SourceTransient);
    expect(b.calls).toHaveLength(3);

    const c = withRobots(() => new Response("", { status: 503 }));
    await expect(c.http.getText(A, ia)).rejects.toBeInstanceOf(SourceTransient);
    expect(c.calls).toHaveLength(3);

    let n = 0;
    const d = withRobots(() => (++n === 1 ? limited("7") : new Response("")));
    await d.http.getText(A, ia);
    expect(d.sleeps.every((ms) => ms <= 200)).toBe(true);
  });

  describe("ignoreRobots", () => {
    const robots = "User-agent: *\nDisallow: /?s=*\nDisallow: /w/\n";

    test("ignoreRobots lets that one request through; the next one still follows robots.txt", async () => {
      const { http } = rig((u) => (u.endsWith("/robots.txt") ? new Response(robots) : new Response("hi")));
      expect((await http.getText("https://a.test/?s=x", { ...ia, ignoreRobots: true })).text).toBe("hi");
      await expect(http.getText("https://a.test/?s=x", ia)).rejects.toBeInstanceOf(SourceRefused);
    });

    test("ignoreRobots keeps the limit and the User-Agent", async () => {
      const { http, calls } = rig((u) => (u.endsWith("/robots.txt") ? new Response(robots) : new Response("hi")));
      await http.getText("https://a.test/?s=1", { ...ia, ignoreRobots: true });
      await http.getText("https://a.test/?s=2", { ...ia, ignoreRobots: true });
      const pages = calls.filter((c) => c.url.includes("?s="));
      expect(pages).toHaveLength(2);
      expect(pages[1]!.at - pages[0]!.at).toBeGreaterThanOrEqual(200);
      expect(calls.every((c) => c.ua === "n2a/1.2.3")).toBe(true);
    });

    test("ignoreRobots does not follow a redirect into a disallowed path", async () => {
      const { http, calls } = rig((u) => {
        if (u.endsWith("/robots.txt")) return new Response(robots);
        if (u.includes("/?s=x")) return new Response("", { status: 302, headers: { location: "/w/x" } });
        return new Response("hi");
      });
      await expect(http.getText("https://a.test/?s=x", { ...ia, ignoreRobots: true })).rejects.toBeInstanceOf(SourceRefused);
      expect(calls.some((c) => c.url === "https://a.test/w/x")).toBe(false);
    });
  });

  test("abort while waiting in the queue rejects with AbortError and sends nothing", async () => {
    const { http, calls } = rig(page);
    const first = http.getText(`${A}1`, bg);
    const ctl = new AbortController();
    const second = http.getText(`${A}2`, { ...bg, signal: ctl.signal });
    ctl.abort();
    await expect(second).rejects.toMatchObject({ name: "AbortError" });
    await first;
    expect(calls.some((c) => c.url === `${A}2`)).toBe(false);
  });

  describe("getBytes limits", () => {
    const img = (body: BodyInit, headers: Record<string, string> = { "content-type": "image/png" }) => (url: string) =>
      url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(body, { headers });

    test("a refused content-type is rejected before the body is read", async () => {
      let pulled = false;
      const body = new ReadableStream({ pull(c) { pulled = true; c.enqueue(new Uint8Array(10)); c.close(); } }, { highWaterMark: 0 });
      const { http } = rig(img(body, { "content-type": "text/html" }));
      await expect(http.getBytes(A, { ...ia, accept: (t) => t.startsWith("image/") })).rejects.toMatchObject({ name: "InputError" });
      expect(pulled).toBe(false);
    });

    test("a Content-Length over maxBytes is refused without reading the body", async () => {
      let pulled = false;
      const body = new ReadableStream({ pull(c) { pulled = true; c.enqueue(new Uint8Array(10)); c.close(); } }, { highWaterMark: 0 });
      const { http } = rig(img(body, { "content-type": "image/png", "content-length": "5000" }));
      await expect(http.getBytes(A, { ...ia, maxBytes: 1000 })).rejects.toMatchObject({ name: "InputError" });
      expect(pulled).toBe(false);
    });

    test("a streamed body over maxBytes (no Content-Length) is cut off while reading", async () => {
      let chunks = 0;
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          chunks++;
          c.enqueue(new Uint8Array(400));
          if (chunks > 100) c.close();
        },
        cancel() { cancelled = true; },
      }, { highWaterMark: 0 });
      const { http } = rig(img(body));
      await expect(http.getBytes(A, { ...ia, maxBytes: 1000 })).rejects.toMatchObject({ name: "InputError" });
      expect(cancelled).toBe(true);
      expect(chunks).toBeLessThan(10);
    });

    test("a body within the limit comes back whole", async () => {
      const { http } = rig(img(new Uint8Array([1, 2, 3, 4])));
      const r = await http.getBytes(A, { ...ia, maxBytes: 10, accept: (t) => t === "image/png" });
      expect([...r.bytes]).toEqual([1, 2, 3, 4]);
      expect(r.contentType).toBe("image/png");
    });
  });
});
