import { describe, expect, it } from "vitest";
import { MAX_PROXIES, newSessionCode, parseProxies, withSession } from "./parse";

describe("parseProxies", () => {
  it("reads the four line forms", () => {
    const { lines, bad } = parseProxies(
      [
        "http://user:pass@1.2.3.4:8000",
        "socks5://1.2.3.4:1080",
        "1.2.3.4:8080",
        "http://user-session-{session}:pass@gate.example.com:7000",
      ].join("\n"),
    );
    expect(bad).toEqual([]);
    expect(lines.map((l) => [l.scheme, l.host, l.port, l.user, l.pass, l.session, l.lineNo])).toEqual([
      ["http", "1.2.3.4", 8000, "user", "pass", false, 1],
      ["socks5", "1.2.3.4", 1080, "", "", false, 2],
      ["http", "1.2.3.4", 8080, "", "", false, 3],
      ["http", "gate.example.com", 7000, "user-session-{session}", "pass", true, 4],
    ]);
    expect(lines.map((l) => l.id)).toEqual([
      "http://user@1.2.3.4:8000",
      "socks5://1.2.3.4:1080",
      "http://1.2.3.4:8080",
      "http://user-session-{session}@gate.example.com:7000",
    ]);
  });

  it("decodes percent escapes in the account", () => {
    const [p] = parseProxies("http://a%40b.com:p%3Aw@1.2.3.4:80").lines;
    expect(p!.user).toBe("a@b.com");
    expect(p!.pass).toBe("p:w");
  });

  it("skips blank lines and comments, handles CRLF and a BOM", () => {
    const { lines, bad } = parseProxies("﻿# note\r\n\r\n1.1.1.1:80\r\n  # more\r\n2.2.2.2:81\r\n");
    expect(bad).toEqual([]);
    expect(lines.map((l) => [l.host, l.lineNo])).toEqual([["1.1.1.1", 3], ["2.2.2.2", 5]]);
  });

  it("reports bad lines with line number and reason", () => {
    const { lines, bad } = parseProxies(
      ["socks4://1.2.3.4:1080", "https://1.2.3.4:443", "1.2.3.4", "1.2.3.4:70000", "xin chào", "5.5.5.5:1"].join("\n"),
    );
    expect(lines.map((l) => l.host)).toEqual(["5.5.5.5"]);
    expect(bad.map((b) => [b.lineNo, b.why])).toEqual([
      [1, "SOCKS4 không được hỗ trợ"],
      [2, expect.stringContaining("https")],
      [3, "Thiếu cổng"],
      [4, "Cổng không hợp lệ"],
      [5, "Không phải địa chỉ proxy"],
    ]);
  });

  it("counts a repeated id once", () => {
    const r = parseProxies("1.1.1.1:80\nhttp://1.1.1.1:80\n");
    expect(r.lines).toHaveLength(1);
    expect(r.bad).toEqual([]);
    expect(r.duplicate).toBe(1);
  });

  it("puts lines past the limit in bad", () => {
    const text = Array.from({ length: MAX_PROXIES + 1 }, (_, i) => `10.0.${i >> 8}.${i & 255}:80`).join("\n");
    const { lines, bad } = parseProxies(text);
    expect(lines).toHaveLength(MAX_PROXIES);
    expect(bad).toEqual([{ lineNo: 501, shown: "10.0.1.244:80", why: "Quá 500 proxy" }]);
  });

  it("never leaves a password in id, bad lines or reasons", () => {
    const text = [
      "http://u:SECRET1@1.2.3.4:80",
      "socks4://u:SECRET2@1.2.3.4:80",
      "https://u:SECRET3@1.2.3.4:80",
      "u:SECRET4@1.2.3.4",
      "http://u:SECRET5@1.2.3.4:70000",
      "1.2.3.4:80:u:SECRET6",
      "u:SECRET7@",
      "u:SECRET8",
      "http://u:SECRET8",
    ].join("\n");
    const r = parseProxies(text);
    const out = JSON.stringify({ ids: r.lines.map((l) => l.id), bad: r.bad });
    for (let i = 1; i <= 8; i++) expect(out).not.toContain(`SECRET${i}`);
  });
});

describe("withSession", () => {
  it("fills {session} in user and pass, keeps the id", () => {
    const [p] = parseProxies("http://u-{session}:p{session}@gate.example.com:7000").lines;
    const q = withSession(p!, "abc12345");
    expect(q.user).toBe("u-abc12345");
    expect(q.pass).toBe("pabc12345");
    expect(q.id).toBe(p!.id);
  });
  it("makes 8 letters and digits", () => {
    expect(newSessionCode()).toMatch(/^[a-z0-9]{8}$/);
    expect(newSessionCode()).not.toBe(newSessionCode());
  });
});
