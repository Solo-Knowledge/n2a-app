// Runs before every unit test file: no test may open a connection to anything but this machine.
// The check sits on the socket, before any DNS lookup, so it also catches code that never goes through `guardedFetch`.
import net from "node:net";
import { OutsideBlocked, isLoopbackHost } from "./src/core/sources/net-guard";

const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  let host: string | undefined;
  if (typeof first === "number" || (typeof first === "string" && /^\d+$/.test(first))) host = typeof args[1] === "string" ? args[1] : "localhost";
  else if (typeof first === "string") host = undefined; // local socket path
  else if (first && typeof first === "object") {
    const o = first as { path?: string; host?: string };
    host = o.path ? undefined : (o.host ?? "localhost");
  }
  if (host !== undefined && !isLoopbackHost(host)) throw new OutsideBlocked(host);
  return (original as (...a: unknown[]) => net.Socket).apply(this, args);
} as typeof net.Socket.prototype.connect;
