// A proxy on this machine for tests: HTTP (CONNECT) or SOCKS5 (RFC 1928/1929), with the failures a real one shows.
// Listens on 127.0.0.1 only and only ever connects to 127.0.0.1, whatever host the client asked for.
import net from "node:net";
import { type ProxyLine, parseProxies } from "./parse";

export type FakeBehavior =
  | "ok"
  | "deny" // HTTP: CONNECT answered 403; SOCKS5: reply "connection not allowed"
  | "cut" // closes the socket as soon as the request arrives
  | "silent"; // reads and never answers

/** Counts tunnels being set up across proxies (`active`), and the highest number seen. */
export type Meter = { active: number; max: number };

export type FakeProxyOptions = {
  scheme: "http" | "socks5";
  user?: string;
  pass?: string;
  behavior?: FakeBehavior;
  /** Waits this long before answering a CONNECT. */
  delayMs?: number;
  /** The port really reached for a requested (host, port): lets each proxy show its own "exit". Default: the port asked. */
  route?: (host: string, port: number) => number;
  meter?: Meter;
};

export type FakeProxy = {
  port: number;
  /** Connections accepted so far. */
  readonly connections: number;
  /** The hosts asked for (CONNECT target or SOCKS5 domain). */
  readonly asked: string[];
  /** A list line for this proxy; `user`/`pass` default to the proxy's own. */
  line(o?: { user?: string; pass?: string }): ProxyLine;
  close(): Promise<void>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads exact byte counts from a socket. */
class Reader {
  private buf = Buffer.alloc(0);
  private wake: (() => void) | null = null;
  private ended = false;
  constructor(socket: net.Socket) {
    socket.on("data", (d: Buffer) => {
      this.buf = Buffer.concat([this.buf, d]);
      this.wake?.();
    });
    const end = () => {
      this.ended = true;
      this.wake?.();
    };
    socket.on("end", end);
    socket.on("close", end);
    socket.on("error", end);
  }
  async take(n: number): Promise<Buffer> {
    while (this.buf.length < n) {
      if (this.ended) throw new Error("ended");
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }
  async line(): Promise<string> {
    for (;;) {
      const i = this.buf.indexOf("\r\n\r\n");
      if (i >= 0) {
        const head = this.buf.subarray(0, i).toString("latin1");
        this.buf = this.buf.subarray(i + 4);
        return head;
      }
      if (this.ended) throw new Error("ended");
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }
  rest(): Buffer {
    return this.buf;
  }
}

export async function startFakeProxy(o: FakeProxyOptions): Promise<FakeProxy> {
  const behavior = o.behavior ?? "ok";
  const sockets = new Set<net.Socket>();
  const asked: string[] = [];
  let connections = 0;

  const pipeTo = (client: net.Socket, reader: Reader, host: string, port: number, ok: () => void, fail: () => void) => {
    const up = net.connect(o.route ? o.route(host, port) : port, "127.0.0.1");
    sockets.add(up);
    up.on("close", () => sockets.delete(up));
    up.once("error", () => {
      fail();
      client.destroy();
    });
    up.once("connect", () => {
      ok();
      const rest = reader.rest();
      if (rest.length) up.write(rest);
      client.removeAllListeners("data");
      client.pipe(up);
      up.pipe(client);
      client.on("error", () => up.destroy());
      client.on("close", () => up.destroy());
      up.on("close", () => client.destroy());
    });
  };

  const handleHttp = async (c: net.Socket, r: Reader) => {
    const head = await r.line();
    if (behavior === "cut") return void c.destroy();
    if (behavior === "silent") return;
    const [first, ...hdrs] = head.split("\r\n");
    const target = first!.split(" ")[1] ?? "";
    asked.push(target);
    if (o.user !== undefined) {
      const auth = hdrs.find((h) => h.toLowerCase().startsWith("proxy-authorization:"));
      const want = `Basic ${Buffer.from(`${o.user}:${o.pass ?? ""}`).toString("base64")}`;
      if (!auth || auth.slice(auth.indexOf(":") + 1).trim() !== want) {
        c.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n");
        return;
      }
    }
    if (o.delayMs) await sleep(o.delayMs);
    if (behavior === "deny") return void c.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    const colon = target.lastIndexOf(":");
    pipeTo(
      c,
      r,
      target.slice(0, colon).replace(/^\[|\]$/g, ""),
      Number(target.slice(colon + 1)),
      () => c.write("HTTP/1.1 200 Connection Established\r\n\r\n"),
      () => c.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n"),
    );
  };

  const handleSocks = async (c: net.Socket, r: Reader) => {
    const [ver, n] = await r.take(2);
    const methods = [...(await r.take(n!))];
    if (behavior === "cut") return void c.destroy();
    if (behavior === "silent") return;
    if (ver !== 5) return void c.destroy();
    const needAuth = o.user !== undefined;
    const method = needAuth ? 2 : 0;
    if (!methods.includes(method)) return void c.end(Buffer.from([5, 0xff]));
    c.write(Buffer.from([5, method]));
    if (needAuth) {
      const [, ulen] = await r.take(2);
      const user = (await r.take(ulen!)).toString("utf8");
      const [plen] = await r.take(1);
      const pass = (await r.take(plen!)).toString("utf8");
      if (user !== o.user || pass !== (o.pass ?? "")) return void c.end(Buffer.from([1, 1]));
      c.write(Buffer.from([1, 0]));
    }
    const [, cmd, , atyp] = await r.take(4);
    let host: string;
    if (atyp === 3) host = (await r.take((await r.take(1))[0]!)).toString("utf8");
    else if (atyp === 1) host = [...(await r.take(4))].join(".");
    else return void c.destroy();
    const port = (await r.take(2)).readUInt16BE(0);
    asked.push(host);
    const reply = (rep: number) => Buffer.from([5, rep, 0, 1, 0, 0, 0, 0, 0, 0]);
    if (o.delayMs) await sleep(o.delayMs);
    if (cmd !== 1) return void c.end(reply(7));
    if (behavior === "deny") return void c.end(reply(2));
    pipeTo(c, r, host, port, () => c.write(reply(0)), () => c.end(reply(5)));
  };

  const server = net.createServer((c) => {
    connections++;
    sockets.add(c);
    c.on("close", () => sockets.delete(c));
    c.on("error", () => {});
    const r = new Reader(c);
    if (o.meter) {
      o.meter.active++;
      o.meter.max = Math.max(o.meter.max, o.meter.active);
      let done = false;
      const leave = () => {
        if (!done) (done = true), o.meter!.active--;
      };
      c.once("close", leave);
      // A tunnel counts as "being set up" until the proxy has answered.
      const write = c.write.bind(c);
      c.write = ((...a: Parameters<typeof write>) => {
        leave();
        return write(...a);
      }) as typeof c.write;
    }
    (o.scheme === "http" ? handleHttp(c, r) : handleSocks(c, r)).catch(() => c.destroy());
  });
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    get connections() {
      return connections;
    },
    asked,
    line(l = {}) {
      const user = l.user ?? o.user;
      const pass = l.pass ?? o.pass;
      const auth = user !== undefined ? `${encodeURIComponent(user)}:${encodeURIComponent(pass ?? "")}@` : "";
      return parseProxies(`${o.scheme}://${auth}127.0.0.1:${port}`).lines[0]!;
    },
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((res) => server.close(() => res()));
    },
  };
}

/** A port nothing listens on (taken, then freed). */
export async function closedPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((res) => s.listen(0, "127.0.0.1", res));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((res) => s.close(() => res()));
  return port;
}
