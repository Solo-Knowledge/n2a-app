// Reading the proxy list (proxies.txt): one proxy per line. Pure, no I/O, no Electron.
// A password never leaves this module except inside a ProxyLine; ids and bad-line text carry none.
import { randomInt } from "node:crypto";

export type ProxyLine = {
  /** `scheme://user@host:port`, no password; also the value of `proxy.fixed`. */
  id: string;
  scheme: "http" | "socks5";
  host: string;
  port: number;
  user: string;
  pass: string;
  /** The user or password holds `{session}`. */
  session: boolean;
  lineNo: number;
};
/** `shown` never holds a password. */
export type BadLine = { lineNo: number; shown: string; why: string };

export const MAX_PROXIES = 500;
const SESSION = "{session}";
const HOST = /^[A-Za-z0-9._-]+$/;

/** The line with anything that could be a password hidden. */
export function maskLine(line: string): string {
  const m = /^([a-z0-9]+:\/\/)?(.*)$/i.exec(line)!;
  const scheme = m[1] ?? "";
  let rest = m[2]!;
  const at = rest.lastIndexOf("@");
  if (at >= 0) {
    const info = rest.slice(0, at);
    const colon = info.indexOf(":");
    rest = (colon >= 0 ? `${info.slice(0, colon)}:***` : info) + rest.slice(at);
  } else {
    const parts = rest.split(":");
    if (parts.length > 2) rest = `${parts[0]}:${parts[1]}:…`;
    else if (parts.length === 2 && !/^\d+$/.test(parts[1]!)) rest = `${parts[0]}:***`; // user:password, not host:port
  }
  const out = scheme + rest;
  return out.length > 100 ? `${out.slice(0, 100)}…` : out;
}

function decode(s: string): string | null {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

/** One line (already trimmed, not blank, not a comment): a proxy or the reason it is refused. */
function parseLine(line: string, lineNo: number): ProxyLine | string {
  const sm = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(line);
  let scheme: "http" | "socks5" = "http";
  let rest = line;
  if (sm) {
    const s = sm[1]!.toLowerCase();
    if (s === "socks4" || s === "socks4a") return "SOCKS4 không được hỗ trợ";
    if (s !== "http" && s !== "socks5") return `Giao thức ${s} không được hỗ trợ (chỉ http và socks5)`;
    scheme = s;
    rest = sm[2]!;
  }
  let user = "";
  let pass = "";
  const at = rest.lastIndexOf("@");
  if (at >= 0) {
    const info = rest.slice(0, at);
    rest = rest.slice(at + 1);
    const colon = info.indexOf(":");
    const u = decode(colon >= 0 ? info.slice(0, colon) : info);
    const p = colon >= 0 ? decode(info.slice(colon + 1)) : "";
    if (u === null || p === null) return "Tài khoản có ký tự mã hoá sai";
    user = u;
    pass = p;
  }
  rest = rest.replace(/\/+$/, "");
  const colon = rest.lastIndexOf(":");
  if (colon < 0) return HOST.test(rest) ? "Thiếu cổng" : "Không phải địa chỉ proxy";
  const host = rest.slice(0, colon);
  const portText = rest.slice(colon + 1);
  if (!HOST.test(host) || !/^\d+$/.test(portText)) return "Không phải địa chỉ proxy";
  const port = Number(portText);
  if (port < 1 || port > 65535) return "Cổng không hợp lệ";
  return {
    id: `${scheme}://${user ? `${user}@` : ""}${host}:${port}`,
    scheme,
    host,
    port,
    user,
    pass,
    session: user.includes(SESSION) || pass.includes(SESSION),
    lineNo,
  };
}

/** Reads the list. A repeated id counts once (`duplicate` says how many were left out). */
export function parseProxies(text: string): { lines: ProxyLine[]; bad: BadLine[]; duplicate: number } {
  const lines: ProxyLine[] = [];
  const bad: BadLine[] = [];
  const seen = new Set<string>();
  let duplicate = 0;
  const raw = text.replace(/^﻿/, "").split(/\r?\n/);
  raw.forEach((l, i) => {
    const line = l.trim();
    if (line === "" || line.startsWith("#")) return;
    const lineNo = i + 1;
    const r = parseLine(line, lineNo);
    if (typeof r === "string") {
      bad.push({ lineNo, shown: maskLine(line), why: r });
    } else if (seen.has(r.id)) {
      duplicate++;
    } else if (lines.length >= MAX_PROXIES) {
      bad.push({ lineNo, shown: maskLine(line), why: `Quá ${MAX_PROXIES} proxy` });
    } else {
      seen.add(r.id);
      lines.push(r);
    }
  });
  return { lines, bad, duplicate };
}

/** A copy with `{session}` replaced in the user and the password. The id stays the line's id. */
export function withSession(p: ProxyLine, code: string): ProxyLine {
  return { ...p, user: p.user.split(SESSION).join(code), pass: p.pass.split(SESSION).join(code) };
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** 8 random letters and digits. */
export function newSessionCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}
