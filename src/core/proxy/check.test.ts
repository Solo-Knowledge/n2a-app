import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { CHECK_TIMEOUT_MS, CHECK_URL, type CheckResult, checkProxies, homeIp } from "./check";
import { closedPort, type FakeProxy, type FakeProxyOptions, type Meter, startFakeProxy } from "./fake-proxy";
import { parseProxies } from "./parse";

const HOME = "198.51.100.1";
const servers: http.Server[] = [];
const proxies: FakeProxy[] = [];
afterEach(async () => {
  for (const p of proxies.splice(0)) await p.close();
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

/** A trace page answering `body` (or a function of the call number). */
async function page(body: string | ((n: number) => string | null), status = 200): Promise<{ port: number; url: string; hits: () => number }> {
  let n = 0;
  const s = http.createServer((req, res) => {
    const b = typeof body === "string" ? body : body(++n);
    if (b === null) return void req.socket.destroy();
    res.writeHead(status, { "content-type": "text/plain" }).end(b);
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  servers.push(s);
  const port = (s.address() as AddressInfo).port;
  return { port, url: `http://127.0.0.1:${port}/cdn-cgi/trace`, hits: () => n };
}
const trace = (ip: string, loc = "VN") => `fl=1\nh=www.cloudflare.com\nip=${ip}\nts=1\nloc=${loc}\ntls=TLSv1.3\n`;

/** A proxy whose tunnels all land on `exitPort` (its own trace page). */
async function proxyTo(exitPort: number, o: Partial<FakeProxyOptions> = {}) {
  const p = await startFakeProxy({ scheme: "http", route: () => exitPort, ...o });
  proxies.push(p);
  return p;
}
async function run(lines: Parameters<typeof checkProxies>[0], o: Omit<Parameters<typeof checkProxies>[1], "onResult">) {
  const results = new Map<string, CheckResult>();
  const calls: string[] = [];
  const out = await checkProxies(lines, {
    ...o,
    onResult: (id, r) => {
      calls.push(id);
      results.set(id, r);
    },
  });
  return { out, results, calls };
}

test("constants", () => {
  expect(CHECK_URL).toBe("https://www.cloudflare.com/cdn-cgi/trace");
  expect(CHECK_TIMEOUT_MS).toBe(8000);
});

describe("homeIp", () => {
  test("reads ip= of the trace page", async () => {
    const home = await page(trace(HOME));
    expect(await homeIp({ url: home.url })).toBe(HOME);
  });
  test("null when the page cannot be reached or answers something else", async () => {
    expect(await homeIp({ url: `http://127.0.0.1:${await closedPort()}/` })).toBeNull();
    expect(await homeIp({ url: (await page("<html>cổng wifi</html>")).url })).toBeNull();
    expect(await homeIp({ url: (await page(trace(HOME), 500)).url })).toBeNull();
  });
  test("uses the given fetch", async () => {
    const seen: string[] = [];
    const f = (async (u: string) => {
      seen.push(String(u));
      return new Response(trace("203.0.113.4"));
    }) as typeof fetch;
    expect(await homeIp({ fetch: f })).toBe("203.0.113.4");
    expect(seen).toEqual([CHECK_URL]);
  });
});

describe("checkProxies", () => {
  test("reads ip= and loc=, the same IP as home is same-ip, a strange 200 page is bad-answer", async () => {
    const home = await page(trace(HOME));
    const good = await proxyTo((await page(trace("203.0.113.7", "SG"))).port, { scheme: "socks5" });
    const same = await proxyTo(home.port);
    const odd = await proxyTo((await page("<html>đăng nhập wifi</html>")).port);
    const { out, results } = await run([good.line(), same.line(), odd.line()], { url: home.url });
    expect(out).toEqual({ offline: false });
    const g = results.get(good.line().id)!;
    expect(g).toMatchObject({ ok: true, ip: "203.0.113.7", country: "SG" });
    expect(g.ok && g.ms >= 0 && g.at > 0).toBe(true);
    expect(results.get(same.line().id)).toMatchObject({ ok: false, kind: "same-ip" });
    expect(results.get(odd.line().id)).toMatchObject({ ok: false, kind: "bad-answer" });
  });

  test("tunnel failures keep their kind", async () => {
    const home = await page(trace(HOME));
    const exit = (await page(trace("203.0.113.8"))).port;
    const locked = await proxyTo(exit, { user: "u", pass: "p" });
    const refused = parseProxies(`http://127.0.0.1:${await closedPort()}`).lines[0]!;
    const { results } = await run([locked.line({ pass: "sai" }), refused], { url: home.url });
    expect(results.get(locked.line().id)).toMatchObject({ ok: false, kind: "auth" });
    expect(results.get(refused.id)).toMatchObject({ ok: false, kind: "connect" });
  });

  test("never more than 20 at a time", async () => {
    const home = await page(trace(HOME));
    const exit = (await page(trace("203.0.113.9"))).port;
    const meter: Meter = { active: 0, max: 0 };
    const lines = [];
    for (let i = 0; i < 25; i++) lines.push((await proxyTo(exit, { delayMs: 150, meter })).line());
    const { results, calls } = await run(lines, { url: home.url });
    expect(meter.max).toBe(20);
    expect(calls).toHaveLength(25);
    expect([...results.values()].every((r) => r.ok)).toBe(true);
  });

  test("a proxy over the time limit is timeout", async () => {
    const home = await page(trace(HOME));
    const slow = await proxyTo((await page(trace("203.0.113.10"))).port, { delayMs: 2000 });
    const t0 = Date.now();
    const { results } = await run([slow.line()], { url: home.url, timeoutMs: 300 });
    expect(results.get(slow.line().id)).toMatchObject({ ok: false, kind: "timeout" });
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  test("offline: no line is tested and onResult is never called", async () => {
    const down = `http://127.0.0.1:${await closedPort()}/cdn-cgi/trace`;
    const p = await proxyTo((await page(trace("203.0.113.11"))).port);
    const { out, calls } = await run([p.line()], { url: down });
    expect(out).toEqual({ offline: true });
    expect(calls).toEqual([]);
    expect(p.connections).toBe(0);
  });

  test("the network drops while checking: failed lines are not reported, offline", async () => {
    // Home answers once (the start), then the page is gone: the machine lost its connection.
    const home = await page((n) => (n === 1 ? trace(HOME) : null));
    const good = await proxyTo((await page(trace("203.0.113.12"))).port);
    const dead = parseProxies(`http://127.0.0.1:${await closedPort()}`).lines[0]!;
    const { out, results } = await run([good.line(), dead], { url: home.url });
    expect(out).toEqual({ offline: true });
    expect(results.has(dead.id)).toBe(false);
    // Checks still running stop: nothing but a pass could still be reported.
    expect([...results.values()].every((r) => r.ok)).toBe(true);
  });

  test("a home re-check made before a line failed is not reused for it", async () => {
    // Home answers the start and the re-check of the fast failure, then the machine loses its connection.
    const home = await page((n) => (n <= 2 ? trace(HOME) : null));
    const dead = parseProxies(`http://127.0.0.1:${await closedPort()}`).lines[0]!;
    const exit = (await page(trace("203.0.113.14"))).port;
    const slow = [];
    for (let i = 0; i < 3; i++) slow.push((await proxyTo(exit, { delayMs: 2000 })).line());
    const { out, results } = await run([dead, ...slow], { url: home.url, timeoutMs: 400 });
    expect(out).toEqual({ offline: true });
    expect(results.get(dead.id)).toMatchObject({ ok: false, kind: "connect" });
    for (const l of slow) expect(results.has(l.id)).toBe(false);
    expect(home.hits()).toBeGreaterThanOrEqual(3); // start, the fast failure's re-check, at least one fresh one
  });

  test("a stop before the end reports nothing more", async () => {
    const home = await page(trace(HOME));
    const slow = await proxyTo((await page(trace("203.0.113.13"))).port, { delayMs: 2000 });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    const { calls } = await run([slow.line()], { url: home.url, signal: ac.signal }).catch(() => ({ calls: [] as string[] }));
    expect(calls).toEqual([]);
  });
});
