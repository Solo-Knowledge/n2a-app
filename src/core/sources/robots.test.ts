import { describe, expect, test } from "vitest";
import { parseRobots } from "./robots";

const WEBNOVEL = `User-agent: *
Disallow: /pub/
Disallow: /app/

User-agent: ClaudeBot
Disallow: /
`;

describe("parseRobots", () => {
  test("webnovel.vn rules allow chapters for n2a and block /pub/", () => {
    const ok = parseRobots(WEBNOVEL, "n2a");
    expect(ok("/truyen/abc/chuong-1")).toBe(true);
    expect(ok("/pub/x")).toBe(false);
    expect(ok("/app/x")).toBe(false);
    expect(parseRobots(WEBNOVEL, "claudebot")("/truyen/abc")).toBe(false);
  });

  test("a group naming n2a wins over *", () => {
    const t = `User-agent: *\nDisallow: /\n\nUser-agent: N2A\nDisallow: /secret\n`;
    const ok = parseRobots(t, "n2a");
    expect(ok("/a")).toBe(true);
    expect(ok("/secret/x")).toBe(false);
  });

  test("Allow longer than Disallow wins", () => {
    const ok = parseRobots(`User-agent: *\nDisallow: /pub/\nAllow: /pub/open/\n`, "n2a");
    expect(ok("/pub/open/1")).toBe(true);
    expect(ok("/pub/closed")).toBe(false);
  });

  test("* matches any run of characters, $ anchors the end, other characters are literal", () => {
    const ok = parseRobots("User-agent: *\nAllow: /wp-content/uploads/\nDisallow: /?s=*\nDisallow: *?replytocom\nDisallow: */attachment/*\nDisallow: /*.pdf$\n", "n2a");
    expect(ok("/?s=abc")).toBe(false);
    expect(ok("/xs=abc")).toBe(true); // "?" is not a wildcard
    expect(ok("/a/?replytocom=1")).toBe(false);
    expect(ok("/a/attachment/b")).toBe(false);
    expect(ok("/a/b.pdf")).toBe(false);
    expect(ok("/a/b.pdf?x=1")).toBe(true);
    expect(ok("/truyen/a/?tc=2")).toBe(true);
    expect(ok("/wp-content/uploads/a.jpg")).toBe(true);
  });
});
