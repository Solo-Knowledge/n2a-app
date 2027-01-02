import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import net from "node:net";
import tls from "node:tls";
import { fetch as undiciFetch } from "undici";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { closedPort, type FakeProxy, startFakeProxy } from "./fake-proxy";
import { parseProxies } from "./parse";
import { faultKindOf, openTunnel, type Tunnel } from "./transport";

const PASS = "s3cr3t-Pa55";
const UA = "n2a/9.9";
const CERT = readFileSync(new URL("./fixtures/self-signed.crt", import.meta.url));
const KEY = readFileSync(new URL("./fixtures/self-signed.key", import.meta.url));

type Seen = { url: string; headers: http.IncomingHttpHeaders };
const seen: Seen[] = [];
let target: http.Server;
let targetPort: number;
let secure: https.Server;
let securePort: number;
let secureHits = 0;

function handler(req: http.IncomingMessage, res: http.ServerResponse) {
  seen.push({ url: req.url ?? "", headers: req.headers });
  if (req.url === "/429") return void res.writeHead(429, { "retry-after": "7" }).end("chậm lại");
  if (req.url === "/403") return void res.writeHead(403).end("cấm");
  if (req.url === "/302") return void res.writeHead(302, { location: "/khac" }).end();
  if (req.url === "/cut") {
    res.writeHead(200, { "content-length": "100000" });
    res.write("x".repeat(1000));
    setTimeout(() => res.socket?.destroy(), 20);
    return;
  }
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("chào");
}

const listen = async <T extends net.Server>(s: T) => {
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return (s.address() as AddressInfo).port;
};

beforeAll(async () => {
  target = http.createServer(handler);
  targetPort = await listen(target);
  secure = https.createServer({ key: KEY, cert: CERT }, (req, res) => {
    secureHits++;
    handler(req, res);
  });
  securePort = await listen(secure);
});
afterAll(async () => {
  target.closeAllConnections();
  secure.closeAllConnections();
  await new Promise((r) => target.close(r));
  await new Promise((r) => secure.close(r));
});

const opened: { tunnels: Tunnel[]; proxies: FakeProxy[] } = { tunnels: [], proxies: [] };
afterEach(async () => {
  for (const t of opened.tunnels.splice(0)) await t.close();
  for (const p of opened.proxies.splice(0)) await p.close();
  seen.length = 0;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const proxy = async (o: Parameters<typeof startFakeProxy>[0]) => {
  const p = await startFakeProxy(o);
  opened.proxies.push(p);
  return p;
};
const tunnel = (...a: Parameters<typeof openTunnel>) => {
  const t = openTunnel(...a);
  opened.tunnels.push(t);
  return t;
};
const url = (path = "/") => `http://127.0.0.1:${targetPort}${path}`;

/** Every message, name, code and stack along the cause chain. */
function errorText(e: unknown): string {
  const parts: string[] = [];
  for (let x: unknown = e, i = 0; x && i < 10; x = (x as { cause?: unknown }).cause, i++) {
    const o = x as Record<string, unknown>;
    parts.push(String(o.message), String(o.name), String(o.code), String(o.stack), JSON.stringify(o, Object.getOwnPropertyNames(o)));
  }
  return parts.join("\n");
}
async function failure(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a failure");
}

for (const scheme of ["http", "socks5"] as const) {
  describe(`${scheme} tunnel`, () => {
    test("without a password: the target gets the user-agent and no added header", async () => {
      const p = await proxy({ scheme });
      const res = await tunnel(p.line()).fetch(url("/a"), { headers: { "user-agent": UA } });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("chào");
      const direct = await undiciFetch(url("/b"), { headers: { "user-agent": UA } });
      await direct.text();
      const [via, plain] = seen;
      expect(via!.headers["user-agent"]).toBe(UA);
      expect(Object.keys(via!.headers).sort()).toEqual(Object.keys(plain!.headers).sort());
      expect(p.asked).toEqual([scheme === "http" ? `127.0.0.1:${targetPort}` : "127.0.0.1"]);
    });

    test("with a password: works, and nothing of the login reaches the target", async () => {
      const p = await proxy({ scheme, user: "khach", pass: PASS });
      const res = await tunnel(p.line()).fetch(url(), { headers: { "user-agent": UA } });
      expect(res.status).toBe(200);
      await res.text();
      expect(Object.keys(seen[0]!.headers).some((h) => h.startsWith("proxy"))).toBe(false);
      expect(JSON.stringify(seen[0]!.headers)).not.toContain(PASS);
    });

    test("429 and 403 of the target come back as answers, redirect manual gives 302 with location", async () => {
      const t = tunnel((await proxy({ scheme })).line());
      const a = await t.fetch(url("/429"));
      expect([a.status, a.headers.get("retry-after"), await a.text()]).toEqual([429, "7", "chậm lại"]);
      const b = await t.fetch(url("/403"));
      expect([b.status, await b.text()]).toEqual([403, "cấm"]);
      const c = await t.fetch(url("/302"), { redirect: "manual" });
      expect([c.status, c.headers.get("location")]).toEqual([302, "/khac"]);
    });

    test("each failure makes one connection to the proxy", async () => {
      // Refused: nothing listens.
      const port = await closedPort();
      const line = parseProxies(`${scheme}://127.0.0.1:${port}`).lines[0]!;
      expect(faultKindOf(await failure(tunnel(line).fetch(url())))).toBe("connect");

      // Wrong login: auth.
      const locked = await proxy({ scheme, user: "khach", pass: PASS });
      expect(faultKindOf(await failure(tunnel(locked.line({ pass: "sai" })).fetch(url())))).toBe("auth");
      expect(locked.connections).toBe(1);
      // No login at all to a proxy that wants one: auth.
      const anon = parseProxies(`${scheme}://127.0.0.1:${locked.port}`).lines[0]!;
      expect(faultKindOf(await failure(tunnel(anon).fetch(url())))).toBe("auth");
      expect(locked.connections).toBe(2);

      // The proxy refuses the target: connect.
      const deny = await proxy({ scheme, behavior: "deny" });
      expect(faultKindOf(await failure(tunnel(deny.line()).fetch(url())))).toBe("connect");
      expect(deny.connections).toBe(1);

      // Cut as soon as the request arrives: connect.
      const cut = await proxy({ scheme, behavior: "cut" });
      expect(faultKindOf(await failure(tunnel(cut.line()).fetch(url())))).toBe("connect");
      expect(cut.connections).toBe(1);

      // Silent: timeout after connectTimeoutMs.
      const silent = await proxy({ scheme, behavior: "silent" });
      const t0 = Date.now();
      expect(faultKindOf(await failure(tunnel(silent.line(), { connectTimeoutMs: 300 }).fetch(url())))).toBe("timeout");
      expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
      expect(Date.now() - t0).toBeLessThan(3000);
      expect(silent.connections).toBe(1);
    });

    test("a body cut in the middle is connect", async () => {
      const res = await tunnel((await proxy({ scheme })).line()).fetch(url("/cut"));
      expect(res.status).toBe(200);
      expect(faultKindOf(await failure(res.text()))).toBe("connect");
    });

    test("a self-signed certificate is cert and the target gets no request", async () => {
      const p = await proxy({ scheme });
      const e = await failure(tunnel(p.line()).fetch(`https://localhost:${securePort}/`));
      expect(faultKindOf(e)).toBe("cert");
      expect(secureHits).toBe(0);
      expect(p.connections).toBe(1);
    });

    test("https with a certificate the machine trusts goes through", async () => {
      const before = tls.getCACertificates("default");
      tls.setDefaultCACertificates([...before, CERT.toString()]);
      try {
        const res = await tunnel((await proxy({ scheme })).line()).fetch(`https://localhost:${securePort}/ok`, { headers: { "user-agent": UA } });
        expect([res.status, await res.text()]).toEqual([200, "chào"]);
        expect(seen.at(-1)!.headers["user-agent"]).toBe(UA);
      } finally {
        tls.setDefaultCACertificates(before);
        secureHits = 0;
      }
    });

    test("no error text contains the password", async () => {
      const locked = await proxy({ scheme, user: "khach", pass: PASS });
      const silent = await proxy({ scheme, behavior: "silent", user: "khach", pass: PASS });
      const cut = await proxy({ scheme, behavior: "cut", user: "khach", pass: PASS });
      const errors = [
        await failure(tunnel(locked.line({ pass: `${PASS}x` })).fetch(url())),
        await failure(tunnel(silent.line(), { connectTimeoutMs: 200 }).fetch(url())),
        await failure(tunnel(cut.line()).fetch(url())),
        await failure(tunnel(parseProxies(`${scheme}://khach:${PASS}@127.0.0.1:${await closedPort()}`).lines[0]!).fetch(url())),
      ];
      for (const e of errors) expect(errorText(e)).not.toContain(PASS);
    });

    test("an outside proxy or target is refused under N2A_LOOPBACK_ONLY=1", async () => {
      vi.stubEnv("N2A_LOOPBACK_ONLY", "1");
      const connect = vi.spyOn(net.Socket.prototype, "connect");
      const outside = parseProxies(`${scheme}://u:${PASS}@203.0.113.9:8080`).lines[0]!;
      const e1 = await failure(tunnel(outside).fetch(url()));
      expect(faultKindOf(e1)).toBe("connect");
      expect(errorText(e1)).toContain("OutsideBlocked");
      expect(errorText(e1)).not.toContain(PASS);
      const p = await proxy({ scheme });
      const e2 = await failure(tunnel(p.line()).fetch("http://example.com/"));
      expect(errorText(e2)).toContain("OutsideBlocked");
      expect(connect).not.toHaveBeenCalled();
      expect(p.connections).toBe(0);
    });
  });
}

test("faultKindOf sorts errors by their cause chain", () => {
  const wrap = (cause: unknown) => new TypeError("fetch failed", { cause });
  const coded = (code: string) => Object.assign(new Error(code), { code });
  for (const code of ["CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID"])
    expect(faultKindOf(wrap(coded(code)))).toBe("cert");
  expect(faultKindOf(wrap(new DOMException("t", "TimeoutError")))).toBe("timeout");
  expect(faultKindOf(new DOMException("t", "TimeoutError"))).toBe("timeout");
  expect(faultKindOf(wrap(coded("ECONNRESET")))).toBe("connect");
  expect(faultKindOf(wrap(coded("ERR_TLS_HANDSHAKE_TIMEOUT_X")))).toBe("connect");
  expect(faultKindOf("x")).toBe("connect");
});
