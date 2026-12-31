import { describe, expect, test } from "vitest";
import type { ProxyMode } from "../../sources/config";
import { SourceLimited, SourceNoExit, SourceRefused, SourceTransient } from "../../sources/errors";
import { DEFAULT_LIMIT, type SourceLimit } from "../../sources/limits";
import { Sim, type SimOptions, simulate } from "./sim-client";
import { FREE_LIST, HOME_CALL_IP, prng, type SimProxy, type SiteModel, TRUYENHH } from "./world";

const SEC = 1000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const ips = (n: number, ms = 100): SimProxy[] => Array.from({ length: n }, (_, i) => ({ ip: `9.0.0.${i + 1}`, ms, state: "ok" }));

/** Most calls of one IP inside any window of `ms` (half-open, as the site and the limits count). */
function busiest(calls: { at: number; ip: string }[], ms: number): number {
  const by = new Map<string, number[]>();
  for (const c of calls) by.set(c.ip, [...(by.get(c.ip) ?? []), c.at]);
  let best = 0;
  for (const ts of by.values()) {
    let lo = 0;
    for (let hi = 0; hi < ts.length; hi++) {
      while (ts[lo]! <= ts[hi]! - ms) lo++;
      best = Math.max(best, hi - lo + 1);
    }
  }
  return best;
}

/** Runs to the end (closes the pool) and fails on any rule broken inside. */
async function finish(sim: Sim) {
  const r = await sim.run();
  expect(sim.violations).toEqual([]);
  return r;
}

describe("mô phỏng tải qua pool", () => {
  test("1.000 chương, 15 IP, mỗi lượt gọi, 15 lượt/phút: xong, không 429, không IP nào quá 15 lượt trong 60 giây", async () => {
    const r = await simulate({ site: TRUYENHH, proxies: ips(15), mode: "perRequest", limit: { ...DEFAULT_LIMIT, perMinute: 15 }, chapters: 1000 });
    expect(r.stopped).toBeNull();
    expect(r.done).toBe(1000);
    expect(r.calls.filter((c) => c.status !== 200)).toEqual([]);
    expect(busiest(r.calls, MIN)).toBeLessThanOrEqual(15);
    expect(new Set(r.calls.map((c) => c.ip)).size).toBe(15);
  });

  test("300 chương, 1 IP, cố định, mặc định: dừng ở lần chặn đầu, đề xuất 16 lượt/phút; áp dụng rồi tiếp tục thì xong", async () => {
    const sim = new Sim({ site: TRUYENHH, proxies: ips(1), mode: "fixed", limit: DEFAULT_LIMIT, chapters: 300 });
    const r1 = await finish(sim);
    expect(r1.stopped).toBeInstanceOf(SourceLimited);
    expect(r1.done).toBe(20);
    expect(r1.calls.filter((c) => c.status === 429)).toHaveLength(3);
    expect(r1.suggestion).toEqual({ kind: "set", field: "perMinute", value: 16, wholeSource: false });
    const retryAt = (r1.stopped as SourceLimited).retryAt!;
    // The fault lasts as the site's penalty says (counted from the answer), no longer than a minute past the block.
    const blockedAt = r1.calls.find((c) => c.status === 429)!.at;
    expect(retryAt).toBeGreaterThanOrEqual(blockedAt + 60 * SEC);
    expect(retryAt).toBeLessThan(blockedAt + 62 * SEC);

    sim.limit = { ...DEFAULT_LIMIT, perMinute: 16 };
    await sim.idle(retryAt - sim.world.now());
    const before = r1.calls.length;
    const r2 = await finish(sim);
    expect(r2.stopped).toBeNull();
    expect(r2.done).toBe(300);
    expect(r2.calls.slice(before).filter((c) => c.status !== 200)).toEqual([]);
    expect(busiest(r2.calls.slice(before), MIN)).toBeLessThanOrEqual(16);
    await sim.close();
  });

  test("300 chương, 3 IP, lần lượt, mặc định: nhảy A, B, C rồi dừng vì A còn bị phạt", async () => {
    const sim = new Sim({ site: TRUYENHH, proxies: ips(3), mode: "sequential", limit: DEFAULT_LIMIT, chapters: 300 });
    const r = await finish(sim);
    expect(r.stopped).toBeInstanceOf(SourceLimited);
    expect(r.done).toBe(60);
    expect(runsOf(r.calls)).toEqual(["9.0.0.1", "9.0.0.2", "9.0.0.3"]);
    expect(sim.events.filter((e) => e.type === "switched")).toHaveLength(2);
    await sim.close();
  });

  test("lần lượt với proxy chậm: A hết phạt trước khi C bị chặn thì được dùng lại", async () => {
    const sim = new Sim({ site: TRUYENHH, proxies: ips(3, 1500), mode: "sequential", limit: DEFAULT_LIMIT, chapters: 300 });
    const r = await finish(sim);
    const runs = runsOf(r.calls);
    expect(runs.slice(0, 4)).toEqual(["9.0.0.1", "9.0.0.2", "9.0.0.3", "9.0.0.1"]);
    expect(r.stopped).toBeInstanceOf(SourceLimited);
    expect(r.done).toBeGreaterThan(60);
    expect(r.done).toBeLessThan(300);
    await sim.close();
  });

  test("trang chặn theo cả nguồn, 15 IP: đề xuất cho cả nguồn, dừng, mỗi IP tối đa 3 lượt lỗi", async () => {
    const r = await simulate({ site: { ...TRUYENHH, perSource: true } as SiteModel, proxies: ips(15), mode: "perRequest", limit: DEFAULT_LIMIT, chapters: 300 });
    expect(r.stopped).toBeInstanceOf(SourceLimited);
    expect(r.suggestion).toMatchObject({ kind: "set", wholeSource: true });
    const fails = new Map<string, number>();
    for (const c of r.calls) if (c.status !== 200) fails.set(c.ip, (fails.get(c.ip) ?? 0) + 1);
    expect(Math.max(...fails.values())).toBeLessThanOrEqual(3);
  });

  test("FREE_LIST, mỗi lượt gọi, 10 lượt/phút, 300 chương: xong; proxy hỏng nhận tối đa 3 lượt gọi trang trong 30 phút", async () => {
    // One live line dies after 2 minutes: it may take at most 3 calls once dead.
    const list = FREE_LIST.map((p) => (p.ip === "10.0.0.7" ? { ...p, diesAt: 2 * MIN } : p));
    expect(list.filter((p) => p.state === "ok")).toHaveLength(10);
    expect(new Set(list.filter((p) => p.state === "ok").map((p) => p.ip)).size).toBe(7);
    expect(list.filter((p) => p.state === "bad-cert")).toHaveLength(2);
    const sim = new Sim({ site: TRUYENHH, proxies: list, mode: "perRequest", limit: { ...DEFAULT_LIMIT, perMinute: 10 }, chapters: 300 });
    const r = await finish(sim);
    expect(r.stopped).toBeNull();
    expect(r.done).toBe(300);
    expect(r.minutes).toBeLessThan(30);
    for (const p of list) {
      const bad = r.calls.filter((c) => c.ip === p.ip && (p.state !== "ok" || c.at - sim.world.start >= p.diesAt!));
      if (p.state !== "ok" || p.diesAt !== undefined) expect(bad.length, p.ip).toBeLessThanOrEqual(3);
    }
    expect(r.calls.filter((c) => c.ip === "10.0.0.7" && c.status === null).length).toBeGreaterThan(0);
    expect(busiest(r.calls, MIN)).toBeLessThanOrEqual(10);
    await sim.close();
  });

  test("trang trả 403 cho mọi IP, 15 IP: đúng 15 lượt gọi rồi dừng", async () => {
    const r = await simulate({ site: { kind: "refuse", status: 403 }, proxies: ips(15), mode: "perRequest", limit: DEFAULT_LIMIT, chapters: 300 });
    expect(r.stopped).toBeInstanceOf(SourceRefused);
    expect(r.calls).toHaveLength(15);
    expect(new Set(r.calls.map((c) => c.ip)).size).toBe(15);
  });

  test("mất mạng 30 giây giữa chừng: dừng vì mất kết nối mạng, không dòng nào bị loại; tiếp tục thì xong", async () => {
    const sim = new Sim({
      site: TRUYENHH, proxies: ips(5), mode: "perRequest", limit: { ...DEFAULT_LIMIT, perMinute: 15 }, chapters: 300, offline: [60 * SEC, 90 * SEC],
    });
    const r1 = await finish(sim);
    expect(r1.stopped).toBeInstanceOf(SourceTransient);
    expect(r1.stopped!.message).toContain("mất kết nối mạng");
    expect(r1.done).toBeGreaterThan(0);
    expect(r1.done).toBeLessThan(300);
    for (const row of sim.rows()) {
      expect(row.faults).toEqual([]);
      expect(row.check).toMatchObject({ ok: true });
    }
    await sim.idle(90 * SEC - (sim.world.now() - sim.world.start));
    const r2 = await finish(sim);
    expect(r2.stopped).toBeNull();
    expect(r2.done).toBe(300);
    await sim.close();
  });
});

/** The IPs in the order they were used, each run of calls counted once. */
function runsOf(calls: { ip: string }[]): string[] {
  const out: string[] = [];
  for (const c of calls) if (out.at(-1) !== c.ip) out.push(c.ip);
  return out;
}

const MODES: ProxyMode[] = ["fixed", "sequential", "perRequest"];
const STATES: SimProxy["state"][] = ["ok", "ok", "ok", "ok", "dead", "slow", "bad-cert", "auth"];

/** A random configuration from `seed`. */
function randomConfig(seed: number): SimOptions {
  const r = prng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]) => xs[int(0, xs.length - 1)]!;
  const site: SiteModel =
    r() < 0.15
      ? { kind: "refuse", status: 403 }
      : {
          kind: "window",
          calls: int(3, 30),
          windowMs: pick([10 * SEC, 60 * SEC, 5 * MIN]),
          penaltiesMs: Array.from({ length: int(1, 4) }, () => int(10, 600) * SEC),
          perSource: r() < 0.2,
        };
  const nIps = int(1, 6);
  const proxies: SimProxy[] = Array.from({ length: int(1, 8) }, () => {
    const p: SimProxy = { ip: `9.0.0.${int(1, nIps)}`, ms: int(20, 2000), state: pick(STATES) };
    if (p.state === "ok" && r() < 0.15) p.diesAt = int(0, 10) * MIN;
    return p;
  });
  const limit: SourceLimit = {
    perSecond: r() < 0.3 ? null : int(1, 10),
    perMinute: r() < 0.4 ? null : int(1, 40),
    perHour: r() < 0.7 ? null : int(5, 500),
  };
  const from = int(0, 5 * 60) * SEC;
  return {
    site, proxies, mode: pick(MODES), limit, chapters: int(5, 60), seed,
    offline: r() < 0.2 ? [from, from + int(5, 120) * SEC] : undefined,
  };
}

/** Calls of one IP that break the limit: perSecond always, minute and hour only for a first call of the request on that IP. */
function overLimit(calls: { at: number; ip: string; retry: boolean }[], limit: SourceLimit): string[] {
  const out: string[] = [];
  const by = new Map<string, { at: number; ip: string; retry: boolean }[]>();
  for (const c of calls) by.set(c.ip, [...(by.get(c.ip) ?? []), c]);
  for (const [ip, cs] of by) {
    cs.forEach((c, i) => {
      const before = cs.slice(0, i);
      const prev = before.at(-1);
      if (limit.perSecond !== null && prev && c.at - prev.at < Math.ceil(1000 / limit.perSecond)) out.push(`${ip} ${c.at}: quá ${limit.perSecond}/giây`);
      if (c.retry) return;
      if (limit.perMinute !== null && before.filter((p) => p.at > c.at - MIN).length >= limit.perMinute) out.push(`${ip} ${c.at}: quá ${limit.perMinute}/phút`);
      if (limit.perHour !== null && before.filter((p) => p.at > c.at - HOUR).length >= limit.perHour) out.push(`${ip} ${c.at}: quá ${limit.perHour}/giờ`);
    });
  }
  return out;
}

describe("bất biến của pool trên 200 cấu hình ngẫu nhiên", () => {
  test("không gọi từ IP nhà, không quá một lượt mỗi trang, không gọi IP đang lỗi, giữ giới hạn, dừng hẳn, luôn kết thúc", async () => {
    for (let seed = 1; seed <= 200; seed++) {
      const o = randomConfig(seed);
      const sim = new Sim(o);
      let r;
      try {
        r = await sim.run();
        await sim.close();
      } catch (e) {
        throw new Error(`seed ${seed}: ${(e as Error).message}`);
      }
      const where = `seed ${seed} (${JSON.stringify({ mode: o.mode, limit: o.limit, site: o.site.kind })})`;
      expect(sim.violations, where).toEqual([]);
      expect(sim.world.calls.filter((c) => c.ip === HOME_CALL_IP), where).toEqual([]);
      expect(sim.world.maxInFlight, where).toBeLessThanOrEqual(1);
      expect(overLimit(r.calls, o.limit), where).toEqual([]);
      expect(r.stopped !== null || r.done === o.chapters, where).toBe(true);
      if (r.stopped) expect(r.stopped, where).toSatisfy((e: Error) => [SourceLimited, SourceRefused, SourceTransient, SourceNoExit].some((k) => e instanceof k));
    }
  }, 30_000);
});
