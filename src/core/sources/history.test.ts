import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOME_IP, SourceHistory, type BlockRecord } from "./history";

const H = "a.test";
const MIN = 60_000, HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const mk = (now = T0) => {
  const clock = { t: now };
  return { clock, h: SourceHistory.load(null, { now: () => clock.t }) };
};
const block = (o: Partial<BlockRecord>): BlockRecord => ({
  source: "s", host: H, ip: "p1", status: 429, at: T0, m: 0, h: 0,
  suggestion: { kind: "keep", reason: "lowest" }, dismissed: false, ...o,
});

describe("SourceHistory", () => {
  it("a fault ending more than 24 h ahead counts as ended (the clock went back)", () => {
    const { clock, h } = mk();
    h.addFault({ ip: "p1", host: H, source: "s", kind: "refused", at: T0, until: T0 + 24 * HOUR });
    h.addFault({ ip: "p2", host: null, source: "s", kind: "auth", at: T0, until: null });
    expect(h.faults().map((f) => f.ip)).toEqual(["p1", "p2"]);
    clock.t = T0 - 2 * HOUR;
    expect(h.faults().map((f) => f.ip)).toEqual(["p2"]);
    expect(h.faultOf("p1", H)).toBeNull();
  });

  it("calls keeps 60 minutes, in order, apart per host and IP", () => {
    const { clock, h } = mk();
    h.recordCall(H, "p1", T0 - 2 * HOUR, true);
    h.recordCall(H, "p1", T0 - 30 * MIN, true);
    h.recordCall(H, "p1", T0 - 10 * MIN, false);
    h.recordCall(H, "p2", T0 - 5 * MIN, true);
    h.recordCall("b.test", "p1", T0 - 5 * MIN, true);
    h.recordCall(H, "p1", T0, true);
    expect(h.calls(H, "p1")).toEqual([T0 - 30 * MIN, T0 - 10 * MIN, T0]);
    expect(h.calls(H, "p2")).toEqual([T0 - 5 * MIN]);
    clock.t = T0 + 55 * MIN;
    expect(h.calls(H, "p1")).toEqual([T0]);
  });

  it("facts counts ok calls only", () => {
    const { h } = mk();
    for (let i = 0; i < 40; i++) h.recordCall(H, HOME_IP, T0 - 30 * MIN + i * 1000, true);
    for (let i = 0; i < 20; i++) h.recordCall(H, HOME_IP, T0 - 58_000 + i * 2900, true);
    for (let i = 0; i < 5; i++) h.recordCall(H, HOME_IP, T0 - 5000 + i, false);
    const f = h.facts(H, HOME_IP, T0);
    expect(f.m).toBe(20);
    expect(f.h).toBe(60);
    expect(f.last10).toBe(3); // the last three of the twenty
  });

  it("otherBestHour", () => {
    const { h } = mk();
    for (let i = 0; i < 30; i++) h.recordCall(H, "p2", T0 - 20 * HOUR + i * 1000, true);
    h.recordCall(H, "p2", T0 - 1000, true); // folds the old ones
    expect(h.facts(H, "p1", T0).otherBestHour).toBe(30);
    expect(h.facts(H, "p2", T0).otherBestHour).toBe(0); // never the asking IP
    expect(h.facts("b.test", "p1", T0).otherBestHour).toBe(0);
  });

  it("otherBestHour skips an hour with a block and forgets after 24 hours", () => {
    const a = mk();
    for (let i = 0; i < 30; i++) a.h.recordCall(H, "p2", T0 - 20 * HOUR + i * 1000, true);
    a.h.recordCall(H, "p2", T0, true);
    a.h.setBlock(block({ ip: "p2", at: T0 - 20 * HOUR + 10 * MIN }));
    expect(a.h.facts(H, "p1", T0).otherBestHour).toBe(1); // only the call at T0 is left
    const b = mk();
    for (let i = 0; i < 30; i++) b.h.recordCall(H, "p2", T0 - 25 * HOUR + i * 1000, true);
    b.h.recordCall(H, "p2", T0, true);
    expect(b.h.facts(H, "p1", T0).otherBestHour).toBe(1);
  });

  it("crowd counts distinct IPs blocked early", () => {
    const { h } = mk();
    h.setBlock(block({ ip: "a", at: T0 - 9 * MIN, h: 0 }));
    h.setBlock(block({ ip: "b", at: T0 - 5 * MIN, h: 2 }));
    h.setBlock(block({ ip: "c", at: T0 - 30_000, h: 3 }));
    h.setBlock(block({ ip: "d", at: T0 - 2 * MIN, h: 4 }));
    h.setBlock(block({ ip: "a", at: T0 - 4 * MIN, h: 0 }));
    expect(h.crowd(H, T0)).toEqual({ blockedEarly: 3, lastMinute: 1 });
    expect(h.crowd("b.test", T0)).toEqual({ blockedEarly: 0, lastMinute: 0 });
  });

  it("faultOf honours expiry and host", () => {
    const { clock, h } = mk();
    h.addFault({ ip: "p1", host: H, source: "s", kind: "limited", at: T0, until: T0 + MIN });
    h.addFault({ ip: "p2", host: null, source: "s", kind: "connect", at: T0, until: null });
    expect(h.faultOf("p1", H)?.kind).toBe("limited");
    expect(h.faultOf("p1", "b.test")).toBeNull();
    expect(h.faultOf("p2", "b.test")?.kind).toBe("connect");
    clock.t = T0 + 2 * MIN;
    expect(h.faultOf("p1", H)).toBeNull();
    expect(h.faults()).toHaveLength(1);
    h.removeFault(h.faults()[0]!);
    expect(h.faultOf("p2", H)).toBeNull();
  });

  it("survives flush and load; a broken file is empty", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hist-"));
    const file = join(dir, "h.json");
    const clock = { t: T0 };
    const h = SourceHistory.load(file, { now: () => clock.t, saveDelayMs: 10 });
    h.recordCall(H, "p1", T0 - 1000, true);
    h.recordCall(H, "p1", T0 - 500, false);
    h.addFault({ ip: "p1", host: H, source: "s", kind: "auth", at: T0, until: T0 + HOUR });
    h.setBlock(block({}));
    h.setBound("s", "px1");
    await h.flush();
    const g = SourceHistory.load(file, { now: () => clock.t });
    expect(g.calls(H, "p1")).toEqual(h.calls(H, "p1"));
    expect(g.faults()).toEqual(h.faults());
    expect(g.blockOf("s")).toEqual(h.blockOf("s"));
    expect(g.bound("s")).toBe("px1");
    expect(g.boundAll()).toEqual([["s", "px1"]]);
    g.dismissBlock("s");
    expect(g.blockOf("s")?.dismissed).toBe(true);
    writeFileSync(file, "{{ rubbish");
    const bad = SourceHistory.load(file, { now: () => clock.t });
    expect(bad.faults()).toEqual([]);
    expect(bad.calls(H, "p1")).toEqual([]);
    expect(SourceHistory.load(join(dir, "none.json")).bound("s")).toBeNull();
  });

  it("a day at 3 calls a second keeps the file under 1 MB", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hist-"));
    const file = join(dir, "h.json");
    const h = SourceHistory.load(file, { now: () => T0 + 24 * HOUR, saveDelayMs: 1e9 });
    for (let i = 0; i < 259_200; i++) h.recordCall(H, HOME_IP, T0 + Math.floor((i * 1000) / 3), true);
    await h.flush();
    expect(statSync(file).size).toBeLessThan(1_000_000);
    expect(readFileSync(file, "utf8").length).toBeGreaterThan(0);
  });
});
