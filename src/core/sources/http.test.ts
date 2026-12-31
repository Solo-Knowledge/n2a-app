import { describe, expect, test, vi } from "vitest";
import { SourceLimited, SourceNotFound, SourceRefused, SourceTransient } from "./errors";
import { PoliteClient } from "./http";
import type { SourceWait } from "./types";

type Call = { url: string; at: number; ua: string | null };
type Handler = (url: string, n: number) => Response | Promise<Response>;

function rig(handler: Handler, extra: Partial<ConstructorParameters<typeof PoliteClient>[0]> = {}) {
  let clock = 0;
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const counts = new Map<string, number>();
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const n = (counts.get(url) ?? 0) + 1;
    counts.set(url, n);
    calls.push({ url, at: clock, ua: new Headers(init?.headers).get("user-agent") });
    clock += 10;
    return handler(url, n);
  }) as typeof fetch;
  const client = new PoliteClient({
    userAgent: "n2a/1.2.3",
    fetch: fetchFn,
    now: () => clock,
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw Object.assign(new Error("x"), { name: "AbortError" });
      sleeps.push(ms);
      clock += ms;
    },
    ...extra,
  });
  return { client, calls, sleeps };
}

const limited = (after?: string) => new Response("", { status: 429, headers: after ? { "retry-after": after } : {} });
const bg = { priority: "background" as const };
const page = (url: string) => (url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("hi"));
const A = "https://a.test/x";

describe("PoliteClient", () => {
  test("sends User-Agent n2a/<version> and nothing browser-like", async () => {
    const { client, calls } = rig(page);
    await client.getText(A, { priority: "interactive" });
    expect(calls.every((c) => c.ua === "n2a/1.2.3")).toBe(true);
    expect(calls.every((c) => !/mozilla|chrome/i.test(c.ua ?? ""))).toBe(true);
  });

  test("one request at a time per host, at least 1000 ms apart", async () => {
    const { client, calls } = rig(page);
    await Promise.all([1, 2, 3].map((i) => client.getText(`${A}${i}`, { priority: "background" })));
    const pages = calls.filter((c) => !c.url.endsWith("robots.txt"));
    expect(pages).toHaveLength(3);
    for (let i = 1; i < calls.length; i++) expect(calls[i]!.at - (calls[i - 1]!.at + 10)).toBeGreaterThanOrEqual(1000 - 0);
  });

  test("two hosts do not wait for each other", async () => {
    const { client, calls } = rig(page);
    await Promise.all([client.getText("https://a.test/1", { priority: "background" }), client.getText("https://b.test/1", { priority: "background" })]);
    const urls = calls.map((c) => c.url);
    // b's robots.txt goes out before a's page: b never queued behind a's gap
    expect(urls.indexOf("https://b.test/robots.txt")).toBeLessThan(urls.indexOf("https://a.test/1"));
  });

  test("interactive requests jump the background queue", async () => {
    const { client, calls } = rig(page);
    const ps = [
      client.getText(`${A}1`, { priority: "background" }),
      client.getText(`${A}2`, { priority: "background" }),
      client.getText(`${A}3`, { priority: "background" }),
      client.getText(`${A}9`, { priority: "interactive" }),
    ];
    await Promise.all(ps);
    expect(calls.map((c) => c.url).filter((u) => !u.endsWith("robots.txt"))).toEqual([`${A}1`, `${A}9`, `${A}2`, `${A}3`]);
  });

  test("429 with Retry-After waits that long, then succeeds", async () => {
    const r = rig((u, n) => (u.endsWith("robots.txt") ? page(u) : n === 1 ? limited("7") : new Response("ok")));
    await r.client.getText(A, { priority: "interactive" });
    expect(r.sleeps).toContain(7000);
  });

  test("429: three requests in all, waiting what the site asks", async () => {
    const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("60")));
    const waits: SourceWait[] = [];
    const e = await r.client.getText(A, { ...bg, onWait: (w) => waits.push(w) }).catch((x) => x);
    expect(e).toBeInstanceOf(SourceLimited);
    expect(r.calls.filter((c) => c.url === A)).toHaveLength(3);
    expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([60_000, 60_000]);
    expect(waits.map((w) => [w.attempt, w.status])).toEqual([[1, 429], [2, 429]]);
  });

  test("429 without Retry-After waits 30 then 60 s and names no time", async () => {
    const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited()));
    const e = await r.client.getText(A, bg).catch((x) => x);
    expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([30_000, 60_000]);
    expect(e.retryAt).toBeNull();
  });

  test("Retry-After over 120 s: one request, no sleep, retryAt set", async () => {
    const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("240")));
    const e = await r.client.getText(A, bg).catch((x) => x);
    expect(r.calls.filter((c) => c.url === A)).toHaveLength(1);
    expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([]);
    expect(e.retryAt).toBeGreaterThanOrEqual(240_000);
  });

  test("5xx and network errors wait 5 then 15 s, then SourceTransient with the status", async () => {
    const down = rig((u) => (u.endsWith("robots.txt") ? page(u) : new Response("", { status: 503 })));
    const e = await down.client.getText(A, bg).catch((x) => x);
    expect(e).toBeInstanceOf(SourceTransient);
    expect(e.status).toBe(503);
    expect(down.calls.filter((c) => c.url === A)).toHaveLength(3);
    expect(down.sleeps.filter((s) => s >= 5000)).toEqual([5000, 15000]);

    const net = rig((u) => {
      if (u.endsWith("robots.txt")) return page(u);
      throw new TypeError("fetch failed");
    });
    const n = await net.client.getText(A, bg).catch((x) => x);
    expect(n).toBeInstanceOf(SourceTransient);
    expect(n.status).toBeNull();
    expect(net.calls.filter((c) => c.url === A)).toHaveLength(3);
  });

  test("Retry-After as an HTTP date is honoured; garbage or a negative number counts as absent", async () => {
    const date = new Date(60_000).toUTCString();
    const d = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited(date)));
    await d.client.getText(A, bg).catch(() => undefined);
    expect(d.sleeps.filter((ms) => ms > 1000)[0]).toBeGreaterThan(55_000);
    expect(d.sleeps.filter((ms) => ms > 1000)[0]).toBeLessThanOrEqual(60_000);
    for (const bad of ["abc", "-5"]) {
      const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited(bad)));
      await r.client.getText(A, bg).catch(() => undefined);
      expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([30_000, 60_000]);
    }
  });

  test("robots.txt follows the same two retries", async () => {
    const r = rig((u) => (u.endsWith("robots.txt") ? limited() : page(u)));
    const e = await r.client.getText(A, bg).catch((x) => x);
    expect(e).toBeInstanceOf(SourceLimited);
    expect(r.calls.filter((c) => c.url.endsWith("robots.txt"))).toHaveLength(3);
    expect(r.calls.filter((c) => c.url === A)).toHaveLength(0);
  });

  test("an interactive request asked to wait over 10 s fails at once; 10 s or less is waited", async () => {
    const over = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("11")));
    const e = await over.client.getText(A, { priority: "interactive" }).catch((x) => x);
    expect(e).toBeInstanceOf(SourceLimited);
    expect(over.calls.filter((c) => c.url === A)).toHaveLength(1);
    const ok = rig((u, n) => (u.endsWith("robots.txt") ? page(u) : n === 1 ? limited("10") : new Response("ok")));
    expect((await ok.client.getText(A, { priority: "interactive" })).text).toBe("ok");
    expect(ok.sleeps).toContain(10_000);
  });

  test("a waiting background request does not hold the lane", async () => {
    const gate: { release?: () => void } = {};
    const waiting = new Promise<void>((res) => (gate.release = res));
    let clock = 0;
    const calls: string[] = [];
    const client = new PoliteClient({
      userAgent: "n2a/1",
      now: () => clock,
      fetch: (async (u: string | URL | Request) => {
        const url = String(u);
        calls.push(url);
        clock += 10;
        if (url.endsWith("robots.txt")) return page(url);
        return url === `${A}1` && calls.filter((c) => c === url).length === 1 ? new Response("", { status: 503 }) : new Response("ok");
      }) as typeof fetch,
      sleep: async (ms) => {
        if (ms >= 5000) await waiting;
        clock += ms;
      },
    });
    const bgP = client.getText(`${A}1`, bg);
    await vi.waitFor(() => expect(calls).toContain(`${A}1`));
    await new Promise((r) => setTimeout(r, 5));
    await client.getText(`${A}2`, { priority: "interactive" });
    expect(calls.filter((c) => c === `${A}1`)).toHaveLength(1);
    gate.release!();
    await bgP;
    expect(calls.filter((c) => c === `${A}1`)).toHaveLength(2);
  });

  test("while the site's Retry-After is running, an interactive request fails without a request", async () => {
    const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : limited("60")));
    await r.client.getText(A, { ...bg, onWait: () => undefined }).catch(() => undefined);
    const before = r.calls.length;
    const e = await r.client.getText(`${A}2`, { priority: "interactive" }).catch((x) => x);
    expect(e).toBeInstanceOf(SourceLimited);
    expect(r.calls).toHaveLength(before);
    const b = await r.client.getText(`${A}3`, bg).catch((x) => x);
    expect(r.calls.length).toBeGreaterThan(before);
    expect(b).toBeInstanceOf(SourceLimited);
  });

  test("a background request made while the site's Retry-After runs waits it out before sending", async () => {
    let clock = 0;
    const calls: { url: string; at: number }[] = [];
    const ctl = new AbortController();
    const client = new PoliteClient({
      userAgent: "n2a/1",
      now: () => clock,
      fetch: (async (u: string | URL | Request) => {
        const url = String(u);
        calls.push({ url, at: clock });
        clock += 10;
        if (url.endsWith("robots.txt")) return page(url);
        return calls.filter((c) => c.url === A).length === 1 ? limited("60") : new Response("ok");
      }) as typeof fetch,
      sleep: async (ms, signal) => {
        if (signal?.aborted) throw Object.assign(new Error("x"), { name: "AbortError" });
        if (ms === 60_000) {
          // the run is stopped (another story paused) while this request waits for the site
          clock += 1000;
          ctl.abort();
          throw Object.assign(new Error("x"), { name: "AbortError" });
        }
        clock += ms;
      },
    });
    await expect(client.getText(A, { ...bg, signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
    const restUntil = calls.find((c) => c.url === A)!.at + 10 + 60_000;
    await client.getText(A, bg);
    const sent = calls.filter((c) => c.url === A);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.at).toBeGreaterThanOrEqual(restUntil);
  });

  test("once a background request gave up, the next one is sent at once, whatever Retry-After said", async () => {
    // "Tiếp tục" before the suggested time is allowed (spec, "Dừng và tiếp tục").
    for (const after of ["3600", "60"]) {
      let open = false;
      const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : open ? new Response("ok") : limited(after)));
      await expect(r.client.getText(A, bg)).rejects.toBeInstanceOf(SourceLimited);
      open = true;
      r.sleeps.length = 0;
      expect((await r.client.getText(A, bg)).text).toBe("ok");
      expect(r.sleeps.filter((ms) => ms > 1000)).toEqual([]);
    }
  });

  test("a background request held by the Retry-After of another one reports the wait", async () => {
    let n = 0;
    const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : ++n === 1 ? limited("60") : new Response("ok")));
    await expect(r.client.getText(A, { priority: "interactive" })).rejects.toBeInstanceOf(SourceLimited);
    const waits: SourceWait[] = [];
    await r.client.getText(`${A}2`, { ...bg, onWait: (w) => waits.push(w) });
    expect(waits).toEqual([{ attempt: 1, until: expect.any(Number), status: 429 }]);
    expect(r.sleeps).toContain(60_000);
  });

  test("abort while waiting rejects at once with AbortError", async () => {
    const ctl = new AbortController();
    let clock = 0;
    const client = new PoliteClient({
      userAgent: "n2a/1",
      now: () => clock,
      fetch: (async (u: string | URL | Request) => (String(u).endsWith("robots.txt") ? page(String(u)) : new Response("", { status: 503 }))) as typeof fetch,
      sleep: async (ms, signal) => {
        if (ms >= 5000) {
          ctl.abort();
          throw Object.assign(new Error("x"), { name: "AbortError" });
        }
        if (signal?.aborted) throw Object.assign(new Error("x"), { name: "AbortError" });
        clock += ms;
      },
    });
    await expect(client.getText(A, { ...bg, signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  test("an interactive 5xx still retries after 5 then 15 s", async () => {
    const r = rig((u) => (u.endsWith("robots.txt") ? page(u) : new Response("", { status: 503 })));
    const e = await r.client.getText(A, { priority: "interactive" }).catch((x) => x);
    expect(e).toBeInstanceOf(SourceTransient);
    expect(r.calls.filter((c) => c.url === A)).toHaveLength(3);
    expect(r.sleeps.filter((ms) => ms >= 5000)).toEqual([5000, 15000]);
  });

  test("robots disallow gives SourceRefused without sending the request", async () => {
    const { client, calls } = rig((u) => (u.endsWith("robots.txt") ? new Response("User-agent: *\nDisallow: /pub/\n") : new Response("x")));
    await expect(client.getText("https://a.test/pub/1", { priority: "interactive" })).rejects.toBeInstanceOf(SourceRefused);
    expect(calls.map((c) => c.url)).toEqual(["https://a.test/robots.txt"]);
  });

  test("robots.txt is fetched once per host per 24 h; 404 robots allows all", async () => {
    let t = 0;
    const fetched: string[] = [];
    const c2 = new PoliteClient({
      userAgent: "n2a/1",
      now: () => t,
      sleep: async (ms) => void (t += ms),
      fetch: (async (u: string | URL | Request) => {
        fetched.push(String(u));
        return page(String(u));
      }) as typeof fetch,
    });
    await c2.getText(`${A}1`, { priority: "interactive" });
    await c2.getText(`${A}2`, { priority: "interactive" });
    expect(fetched.filter((u) => u.endsWith("robots.txt"))).toHaveLength(1);
    t += 24 * 3600 * 1000;
    await c2.getText(`${A}3`, { priority: "interactive" });
    expect(fetched.filter((u) => u.endsWith("robots.txt"))).toHaveLength(2);
  });

  test("403 gives SourceRefused; 404 SourceNotFound; redirect to another host or a login path gives SourceRefused", async () => {
    const h: Handler = (u) => {
      if (u.endsWith("robots.txt")) return page(u);
      if (u.endsWith("/403")) return new Response("", { status: 403 });
      if (u.endsWith("/404")) return new Response("", { status: 404 });
      if (u.endsWith("/away")) return new Response("", { status: 302, headers: { location: "https://other.test/" } });
      if (u.endsWith("/login")) return new Response("", { status: 302, headers: { location: "/dang-nhap?next=1" } });
      if (u.endsWith("/same")) return new Response("", { status: 301, headers: { location: "/final" } });
      return new Response("done");
    };
    const { client } = rig(h);
    const get = (p: string) => client.getText(`https://a.test${p}`, { priority: "interactive" });
    await expect(get("/403")).rejects.toBeInstanceOf(SourceRefused);
    await expect(get("/404")).rejects.toBeInstanceOf(SourceNotFound);
    await expect(get("/away")).rejects.toBeInstanceOf(SourceRefused);
    await expect(get("/login")).rejects.toBeInstanceOf(SourceRefused);
    expect((await get("/same")).text).toBe("done");
  });

  describe("ignoreRobots", () => {
    const robots = "User-agent: *\nDisallow: /?s=*\nDisallow: /w/\n";
    const h: Handler = (u) => {
      if (u.endsWith("/robots.txt")) return new Response(robots);
      if (u.includes("/?s=x")) return new Response("", { status: 302, headers: { location: "/w/x" } });
      return new Response("hi");
    };

    test("ignoreRobots lets that one request through; the next one still follows robots.txt", async () => {
      const { client } = rig((u) => (u.endsWith("/robots.txt") ? new Response(robots) : new Response("hi")));
      const r = await client.getText("https://a.test/?s=x", { priority: "interactive", ignoreRobots: true });
      expect(r.text).toBe("hi");
      await expect(client.getText("https://a.test/?s=x", { priority: "interactive" })).rejects.toBeInstanceOf(SourceRefused);
    });

    test("ignoreRobots keeps the gap and the User-Agent", async () => {
      const { client, calls } = rig((u) => (u.endsWith("/robots.txt") ? new Response(robots) : new Response("hi")));
      await client.getText("https://a.test/?s=1", { priority: "interactive", ignoreRobots: true });
      await client.getText("https://a.test/?s=2", { priority: "interactive", ignoreRobots: true });
      const pages = calls.filter((c) => c.url.includes("?s="));
      expect(pages).toHaveLength(2);
      expect(pages[1]!.at - pages[0]!.at).toBeGreaterThanOrEqual(1000);
      expect(calls.every((c) => c.ua === "n2a/1.2.3")).toBe(true);
    });

    test("ignoreRobots does not follow a redirect into a disallowed path", async () => {
      const { client, calls } = rig(h);
      await expect(client.getText("https://a.test/?s=x", { priority: "interactive", ignoreRobots: true })).rejects.toBeInstanceOf(SourceRefused);
      expect(calls.some((c) => c.url === "https://a.test/w/x")).toBe(false);
    });
  });

  test("a hung request times out as SourceTransient", async () => {
    const c = new PoliteClient({
      userAgent: "n2a/1",
      timeoutMs: 30,
      sleep: async () => undefined,
      fetch: ((u: string | URL | Request, init?: RequestInit) =>
        String(u).endsWith("robots.txt")
          ? Promise.resolve(page(String(u)))
          : new Promise((_, rej) => init!.signal!.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))))) as typeof fetch,
    });
    await expect(c.getText(A, { priority: "interactive" })).rejects.toBeInstanceOf(SourceTransient);
  });

  test("a network error or timeout is retried with the backoff, then SourceTransient; an abort is not retried", async () => {
    let fails = 2;
    const flaky = rig((u) => {
      if (u.endsWith("robots.txt")) return page(u);
      if (fails-- > 0) throw new TypeError("fetch failed");
      return new Response("ok");
    });
    expect((await flaky.client.getText(A, { priority: "interactive" })).text).toBe("ok");
    expect(flaky.sleeps.filter((s) => s >= 5000)).toEqual([5000, 15000]);

    const down = rig((u) => {
      if (u.endsWith("robots.txt")) return page(u);
      throw new TypeError("fetch failed");
    });
    await expect(down.client.getText(A, { priority: "interactive" })).rejects.toBeInstanceOf(SourceTransient);
    expect(down.calls.filter((c) => c.url === A)).toHaveLength(3);
    expect(down.sleeps.filter((s) => s >= 5000)).toEqual([5000, 15000]);

    const ctl = new AbortController();
    const aborted = rig((u) => {
      if (u.endsWith("robots.txt")) return page(u);
      ctl.abort();
      throw Object.assign(new Error("a"), { name: "AbortError" });
    });
    await expect(aborted.client.getText(A, { priority: "interactive", signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(aborted.calls.filter((c) => c.url === A)).toHaveLength(1);
  });

  test("robots.txt failures do not fail open", async () => {
    const withRobots = (r: () => Response | Promise<Response>) => rig((u) => (u.endsWith("robots.txt") ? r() : new Response("x")));
    const a = withRobots(() => new Response("", { status: 403 }));
    await expect(a.client.getText(A, { priority: "interactive" })).rejects.toBeInstanceOf(SourceRefused);
    expect(a.calls.map((c) => c.url)).toEqual(["https://a.test/robots.txt"]);

    const b = withRobots(() => Promise.reject(new TypeError("fetch failed")));
    await expect(b.client.getText(A, { priority: "interactive" })).rejects.toBeInstanceOf(SourceTransient);
    expect(b.calls.every((c) => c.url.endsWith("robots.txt"))).toBe(true);
    expect(b.calls).toHaveLength(3);

    const c = withRobots(() => new Response("", { status: 503 }));
    await expect(c.client.getText(A, { priority: "interactive" })).rejects.toBeInstanceOf(SourceTransient);
    expect(c.calls).toHaveLength(3);
    expect(c.sleeps.filter((s) => s >= 5000)).toEqual([5000, 15000]);

    let n = 0;
    const d = withRobots(() => (++n === 1 ? new Response("", { status: 429, headers: { "retry-after": "7" } }) : new Response("")));
    await d.client.getText(A, { priority: "interactive" });
    expect(d.sleeps).toContain(7000);
  });

  test("abort while waiting in the queue rejects with AbortError and sends nothing", async () => {
    const { client, calls } = rig(page);
    const first = client.getText(`${A}1`, { priority: "background" });
    const ctl = new AbortController();
    const second = client.getText(`${A}2`, { priority: "background", signal: ctl.signal });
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
      const { client } = rig(img(body, { "content-type": "text/html" }));
      await expect(client.getBytes(A, { priority: "interactive", accept: (t) => t.startsWith("image/") })).rejects.toMatchObject({ name: "InputError" });
      expect(pulled).toBe(false);
    });

    test("a Content-Length over maxBytes is refused without reading the body", async () => {
      let pulled = false;
      const body = new ReadableStream({ pull(c) { pulled = true; c.enqueue(new Uint8Array(10)); c.close(); } }, { highWaterMark: 0 });
      const { client } = rig(img(body, { "content-type": "image/png", "content-length": "5000" }));
      await expect(client.getBytes(A, { priority: "interactive", maxBytes: 1000 })).rejects.toMatchObject({ name: "InputError" });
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
      const { client } = rig(img(body));
      await expect(client.getBytes(A, { priority: "interactive", maxBytes: 1000 })).rejects.toMatchObject({ name: "InputError" });
      expect(cancelled).toBe(true);
      expect(chunks).toBeLessThan(10);
    });

    test("a body within the limit comes back whole", async () => {
      const { client } = rig(img(new Uint8Array([1, 2, 3, 4])));
      const r = await client.getBytes(A, { priority: "interactive", maxBytes: 10, accept: (t) => t === "image/png" });
      expect([...r.bytes]).toEqual([1, 2, 3, 4]);
      expect(r.contentType).toBe("image/png");
    });
  });
});
