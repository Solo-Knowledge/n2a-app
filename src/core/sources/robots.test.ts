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
});
