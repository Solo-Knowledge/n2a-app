// Fake HTTP proxies for the e2e (spec docs/superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md): each one answers
// CONNECT (with an optional Basic login) and opens the tunnel to the asked host from its own loopback address
// 127.0.0.(10+i) (`localAddress`), so a fake site sees every proxy as a different IP. Linux routes the whole 127.0.0.0/8
// block to loopback; this file is for the Linux e2e only. Everything listens on and connects to loopback only.
// `checkUrl` plays the IP check page (`N2A_PROXY_CHECK_URL`): `ip=<remote address>` and `loc=VN`.
import { createServer as createHttp } from "node:http";
import net from "node:net";

const LOOPBACK = /^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost)$/;

/** The address the i-th proxy connects from. */
export const exitOf = (i) => `127.0.0.${10 + i}`;

/**
 * Starts `n` proxies and the check page. `user`/`pass` make every proxy ask for that login (407 otherwise).
 * `lines[i]` is the proxies.txt line of proxy i; `kill(i)` closes it and cuts its open tunnels; `connects[i]` counts the
 * tunnels it opened.
 * @returns {Promise<{ lines: string[]; exits: string[]; checkUrl: string; connects: number[]; kill(i: number): void; close(): Promise<void> }>}
 */
export async function startProxies(n, { user, pass } = {}) {
  const check = createHttp((req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end(`fl=e2e\nip=${req.socket.remoteAddress}\nloc=VN\n`);
  });
  await new Promise((r) => check.listen(0, "127.0.0.1", r));
  const checkUrl = `http://127.0.0.1:${check.address().port}/cdn-cgi/trace`;
  const want = user === undefined ? null : `Basic ${Buffer.from(`${user}:${pass ?? ""}`).toString("base64")}`;
  const proxies = [];
  const connects = [];
  for (let i = 0; i < n; i++) {
    const sockets = new Set();
    const track = (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); s.on("error", () => {}); };
    connects.push(0);
    const server = net.createServer((c) => {
      track(c);
      let buf = Buffer.alloc(0);
      const onData = (d) => {
        buf = Buffer.concat([buf, d]);
        const end = buf.indexOf("\r\n\r\n");
        if (end < 0) return;
        c.off("data", onData);
        const [first, ...hdrs] = buf.subarray(0, end).toString("latin1").split("\r\n");
        const rest = buf.subarray(end + 4);
        const [method, target] = first.split(" ");
        if (method !== "CONNECT") return void c.end("HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n");
        const auth = hdrs.find((h) => h.toLowerCase().startsWith("proxy-authorization:"));
        if (want && (!auth || auth.slice(auth.indexOf(":") + 1).trim() !== want)) {
          return void c.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n");
        }
        const colon = target.lastIndexOf(":");
        const host = target.slice(0, colon).replace(/^\[|\]$/g, "");
        if (!LOOPBACK.test(host)) return void c.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
        const up = net.connect({ host: host === "localhost" ? "127.0.0.1" : host, port: Number(target.slice(colon + 1)), localAddress: exitOf(i) });
        track(up);
        up.once("error", () => c.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n"));
        up.once("connect", () => {
          connects[i]++;
          c.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (rest.length) up.write(rest);
          c.pipe(up);
          up.pipe(c);
          c.on("close", () => up.destroy());
          up.on("close", () => c.destroy());
        });
      };
      c.on("data", onData);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const login = user === undefined ? "" : `${encodeURIComponent(user)}:${encodeURIComponent(pass ?? "")}@`;
    proxies.push({ server, sockets, line: `http://${login}127.0.0.1:${port}` });
  }
  const kill = (i) => {
    const p = proxies[i];
    p.server.close();
    for (const s of p.sockets) s.destroy();
  };
  return {
    lines: proxies.map((p) => p.line),
    exits: proxies.map((_p, i) => exitOf(i)),
    checkUrl,
    connects,
    kill,
    close: async () => {
      proxies.forEach((_p, i) => kill(i));
      check.closeAllConnections?.();
      await new Promise((r) => check.close(() => r()));
    },
  };
}
