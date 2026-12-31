import net from "node:net";
import { describe, expect, test } from "vitest";
import { OutsideBlocked, assertHostAllowed, guardedFetch, outsideAllowed } from "./net-guard";

const locked = { N2A_LOOPBACK_ONLY: "1" };

describe("net-guard", () => {
  test("outsideAllowed", () => {
    expect(outsideAllowed({})).toBe(true);
    expect(outsideAllowed({ GITHUB_ACTIONS: "true" })).toBe(false);
    expect(outsideAllowed({ N2A_LOOPBACK_ONLY: "1" })).toBe(false);
  });

  test("a locked guard lets loopback through", () => {
    for (const h of ["127.0.0.1", "127.0.0.12", "localhost", "::1", "[::1]"]) expect(() => assertHostAllowed(h, locked)).not.toThrow();
  });

  test("a locked guard refuses everything else", () => {
    for (const h of ["truyenhh.com", "1.2.3.4", "127.0.0.1.evil.test"]) expect(() => assertHostAllowed(h, locked)).toThrow(OutsideBlocked);
  });

  test("an unlocked guard allows any host", () => {
    expect(() => assertHostAllowed("truyenhh.com", {})).not.toThrow();
  });

  test("guardedFetch refuses an outside address before any socket", async () => {
    await expect(guardedFetch(locked)("https://truyenhh.com/")).rejects.toThrow(OutsideBlocked);
  });

  test("a unit test cannot open an outside connection", async () => {
    await expect(fetch("https://example.invalid/")).rejects.toThrow();
    expect(() => net.connect(80, "1.2.3.4")).toThrow(OutsideBlocked);
  });
});
