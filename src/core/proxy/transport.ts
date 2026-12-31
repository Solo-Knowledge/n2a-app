// A fetch that goes out through one proxy line (HTTP CONNECT or SOCKS5). Not `undici.ProxyAgent`: when a proxy cuts the
// connection it sends CONNECT again in a loop and only reports a timeout. An `Agent` with our own `connect` makes exactly
// one connection per failure and says why. Certificates are always checked (`buildConnector` with Node's defaults).
// No error raised here holds the proxy's password: only kinds, hosts, ports and status codes.
import http from "node:http";
import net from "node:net";
import { Agent, buildConnector, fetch as undiciFetch } from "undici";
import { assertHostAllowed } from "../sources/net-guard";
import type { FaultKind } from "../sources/history";
import type { ProxyLine } from "./parse";

export type Tunnel = { fetch: typeof fetch; close(): Promise<void> };

/** Why a tunnel could not be set up. */
export class TunnelError extends Error {
  /** Read by `faultKindOf` in `sources/http.ts`. */
  readonly faultKind: FaultKind;
  constructor(
    readonly kind: FaultKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "TunnelError";
    this.faultKind = kind;
  }
}

const CERT_CODE = /^(CERT_|SELF_SIGNED_|UNABLE_TO_)|_SELF_SIGNED_|^ERR_TLS_CERT_ALTNAME_INVALID$/;
const TIMEOUT_CODE = new Set(["UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);

/** The fault of any error thrown by `Tunnel.fetch` or while reading its body. */
export function faultKindOf(e: unknown): FaultKind {
  for (let x: unknown = e, i = 0; x && typeof x === "object" && i < 8; x = (x as { cause?: unknown }).cause, i++) {
    if (x instanceof TunnelError) return x.kind;
    const { code, name } = x as { code?: unknown; name?: unknown };
    if (typeof code === "string" && CERT_CODE.test(code)) return "cert";
    if (name === "TimeoutError" || (typeof code === "string" && TIMEOUT_CODE.has(code))) return "timeout";
  }
  return "connect";
}

type ConnectOpts = { hostname: string; host?: string; protocol: string; port: string; servername?: string | null };
type Done = (err: Error | null, socket: net.Socket | null) => void;

const bare = (host: string) => host.replace(/^\[|\]$/g, "");

/** A socket error turned into a TunnelError. `cause` is kept only for its code: Node's socket errors name host and port, never a login. */
function lost(e: unknown, what: string): TunnelError {
  const code = (e as { code?: unknown })?.code;
  return new TunnelError("connect", `${what}${typeof code === "string" ? ` (${code})` : ""}`, { cause: e });
}

/** HTTP proxy: CONNECT host:port. */
function httpConnect(p: ProxyLine, host: string, port: number, ms: number, done: (e: TunnelError | null, s?: net.Socket) => void): () => void {
  const target = `${host.includes(":") ? `[${host}]` : host}:${port}`;
  const headers: Record<string, string> = { host: target };
  if (p.user || p.pass) headers["proxy-authorization"] = `Basic ${Buffer.from(`${p.user}:${p.pass}`).toString("base64")}`;
  const req = http.request({ host: p.host, port: p.port, method: "CONNECT", path: target, headers, agent: false });
  let settled = false;
  const finish = (e: TunnelError | null, s?: net.Socket) => {
    if (settled) return void s?.destroy();
    settled = true;
    clearTimeout(timer);
    done(e, s);
  };
  const timer = setTimeout(() => {
    finish(new TunnelError("timeout", `Proxy không trả lời sau ${ms} ms`));
    req.destroy();
  }, ms);
  const refused = (status: number | undefined) =>
    status === 407
      ? new TunnelError("auth", "Proxy đòi đăng nhập hoặc sai tài khoản (407)")
      : new TunnelError("connect", `Proxy không mở được đường tới trang (${status ?? "?"})`);
  req.once("connect", (res, socket, head) => {
    if (res.statusCode === 200) {
      if (head.length) socket.unshift(head);
      finish(null, socket);
    } else {
      socket.destroy();
      finish(refused(res.statusCode));
    }
  });
  req.once("response", (res) => {
    res.resume();
    finish(refused(res.statusCode));
    req.destroy();
  });
  req.once("error", (e) => finish(lost(e, "Không nối được tới proxy")));
  req.once("close", () => finish(new TunnelError("connect", "Proxy đóng kết nối")));
  req.end();
  return () => req.destroy();
}

/** SOCKS5 (RFC 1928, login RFC 1929), the target as a domain name (ATYP 3) so the proxy resolves it. */
function socksConnect(p: ProxyLine, host: string, port: number, ms: number, done: (e: TunnelError | null, s?: net.Socket) => void): () => void {
  const s = net.connect(p.port, p.host);
  let buf = Buffer.alloc(0);
  let step: "method" | "auth" | "reply" = "method";
  let settled = false;
  const finish = (e: TunnelError | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    s.removeListener("data", onData);
    if (e) {
      s.destroy();
      done(e);
    } else {
      if (buf.length) s.unshift(buf);
      done(null, s);
    }
  };
  const timer = setTimeout(() => finish(new TunnelError("timeout", `Proxy không trả lời sau ${ms} ms`)), ms);
  const login = !!(p.user || p.pass);
  const user = Buffer.from(p.user, "utf8");
  const pass = Buffer.from(p.pass, "utf8");
  const name = Buffer.from(bare(host), "utf8");
  if (user.length > 255 || pass.length > 255 || name.length > 255) {
    setImmediate(() => finish(new TunnelError(name.length > 255 ? "connect" : "auth", "Tài khoản hoặc tên trang quá dài cho SOCKS5")));
    return () => s.destroy();
  }
  const sendConnect = () => {
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(port);
    s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, portBuf]));
    step = "reply";
  };
  const onData = (d: Buffer) => {
    buf = Buffer.concat([buf, d]);
    if (step === "method") {
      if (buf.length < 2) return;
      const [ver, method] = buf;
      buf = buf.subarray(2);
      if (ver !== 5) return finish(new TunnelError("connect", "Proxy không nói SOCKS5"));
      if (method === 0xff) return finish(new TunnelError("auth", "Proxy SOCKS5 đòi đăng nhập hoặc không nhận cách đăng nhập"));
      if (method === 2) {
        if (!login) return finish(new TunnelError("auth", "Proxy SOCKS5 đòi đăng nhập"));
        s.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]));
        step = "auth";
      } else if (method === 0) sendConnect();
      else return finish(new TunnelError("connect", "Proxy SOCKS5 chọn cách đăng nhập lạ"));
    }
    if (step === "auth") {
      if (buf.length < 2) return;
      const status = buf[1];
      buf = buf.subarray(2);
      if (status !== 0) return finish(new TunnelError("auth", "Sai tài khoản proxy SOCKS5"));
      sendConnect();
    }
    if (step === "reply") {
      if (buf.length < 5) return;
      if (buf[0] !== 5) return finish(new TunnelError("connect", "Proxy không nói SOCKS5"));
      if (buf[1] !== 0) return finish(new TunnelError("connect", `Proxy không mở được đường tới trang (SOCKS5 ${buf[1]})`));
      const atyp = buf[3];
      const len = atyp === 1 ? 4 : atyp === 4 ? 16 : atyp === 3 ? 1 + buf[4]! : -1;
      if (len < 0) return finish(new TunnelError("connect", "Proxy SOCKS5 trả lời lạ"));
      if (buf.length < 4 + len + 2) return;
      buf = buf.subarray(4 + len + 2);
      finish(null);
    }
  };
  s.on("data", onData);
  s.once("connect", () => s.write(login ? Buffer.from([5, 2, 0, 2]) : Buffer.from([5, 1, 0])));
  s.once("error", (e) => finish(lost(e, "Không nối được tới proxy")));
  s.once("close", () => finish(new TunnelError("connect", "Proxy đóng kết nối")));
  return () => s.destroy();
}

/** A fetch through `p`. Each connection to a site opens its own tunnel; `close` ends them all. */
export function openTunnel(p: ProxyLine, o: { connectTimeoutMs?: number } = {}): Tunnel {
  const ms = o.connectTimeoutMs ?? 5000;
  const tls = buildConnector({ timeout: ms });
  const pending = new Set<() => void>();
  let closed = false;
  const connect = (opts: ConnectOpts, cb: Done) => {
    const host = bare(opts.hostname);
    const https = opts.protocol === "https:";
    const port = Number(opts.port) || (https ? 443 : 80);
    try {
      assertHostAllowed(p.host);
      assertHostAllowed(host);
    } catch (e) {
      return void cb(e as Error, null);
    }
    if (closed) return void cb(new TunnelError("connect", "Đường hầm đã đóng"), null);
    const open = p.scheme === "socks5" ? socksConnect : httpConnect;
    const cancel = open(p, host, port, ms, (e, socket) => {
      pending.delete(cancel);
      if (e || !socket) return void cb(e, null);
      if (!https) return void cb(null, socket);
      // TLS to the target inside the tunnel: Node's normal certificate checks, nothing turned off.
      tls({ ...opts, httpSocket: socket } as Parameters<typeof tls>[0], (err, tlsSocket) => {
        if (err) socket.destroy();
        cb(err, tlsSocket as net.Socket | null);
      });
    });
    pending.add(cancel);
  };
  const agent = new Agent({ connect: connect as unknown as buildConnector.connector });
  return {
    fetch: ((input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      undiciFetch(input as Parameters<typeof undiciFetch>[0], { ...(init as object), dispatcher: agent })) as unknown as typeof fetch,
    close: async () => {
      closed = true;
      for (const cancel of pending) cancel();
      pending.clear();
      await agent.destroy();
    },
  };
}
