// The load simulation (plan 2026-12-31-proxy-nguon-truyen, Task 13): the real PoliteClient, ProxyPool, FaultRules and
// SourceHistory, wired as the controller wires them (RoutingGate, every call of the source through the pool), download
// a story from the fake world of world.ts on its virtual clock. Two workers share the source, as two requests of the app
// may. No socket is opened and no real timer waits.
import type { ProxyMode } from "../../sources/config";
import { FaultRules, type GateEvent, HomeGate, RoutingGate, type SourceGate } from "../../sources/gate";
import { HOME_IP, SourceHistory } from "../../sources/history";
import { PoliteClient } from "../../sources/http";
import type { SourceLimit } from "../../sources/limits";
import type { Suggestion } from "../../sources/suggest";
import { parseProxies } from "../parse";
import { ProxyPool, type ProxyRow } from "../pool";
import type { openTunnel } from "../transport";
import { SITE_HOST, type SimCall, type SimProxy, type SiteModel, World } from "./world";

export type SimResult = {
  done: number;
  stopped: Error | null;
  minutes: number;
  calls: { at: number; ip: string; status: number | null; retry: boolean }[];
  suggestion: Suggestion | null;
};
export type SimOptions = {
  site: SiteModel; proxies: SimProxy[]; mode: ProxyMode; limit: SourceLimit; chapters: number;
  /** Ms after the start, [from, to): this machine has no network. */
  offline?: [from: number, to: number];
  /** Varies the proxies' answer times (±20%). */
  seed?: number;
};

export const SIM_SOURCE = "truyenhh-com";
const T0 = 1_800_000_000_000;
const WORKERS = 2;
const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

/** One simulated library: run it, change the limit, let time pass, run it again. */
export class Sim {
  readonly world: World;
  readonly history: SourceHistory;
  readonly pool: ProxyPool;
  limit: SourceLimit;
  /** Broken rules seen from inside: an exit from home, an IP given out while at fault, a call after the stop. */
  readonly violations: string[] = [];
  readonly events: GateEvent[] = [];
  private readonly client: PoliteClient;
  private readonly lineIds: string[];
  private readonly pending: number[];
  private done = 0;
  private stopped: Error | null = null;
  private stopCalls = 0;
  private abort = new AbortController();

  constructor(private readonly o: SimOptions) {
    const world = (this.world = new World({ site: o.site, proxies: o.proxies, offline: o.offline, seed: o.seed, start: T0 }));
    this.limit = o.limit;
    this.pending = Array.from({ length: o.chapters }, (_, i) => i + 1);
    const now = world.now;
    const history = (this.history = SourceHistory.load(null, { now }));
    const limitOf = () => this.limit;
    const nameOf = () => "truyenhh.com";
    const onEvent = (e: GateEvent) => void this.events.push(e);
    const rules = new FaultRules({ history, limitOf, now, onEvent });
    const lines = parseProxies(o.proxies.map((_, i) => `http://p${i}.proxy.test:8000`).join("\n")).lines;
    this.lineIds = lines.map((l) => l.id);
    const settings = { mode: o.mode, fixed: o.mode === "fixed" ? (this.lineIds[0] ?? null) : null };
    const fakeTunnel = ((line) => ({ fetch: world.tunnelFetch(world.proxyOf(line)), close: async () => undefined })) as typeof openTunnel;
    this.pool = new ProxyPool({
      history, rules, now, limitOf, nameOf, settings: () => settings, onEvent,
      openTunnel: fakeTunnel, checkProxies: world.checkProxies, homeIp: world.homeIp,
    });
    this.pool.setLines(lines);
    const home = new HomeGate({ history, rules, limitOf, nameOf, fetch: world.homeFetch(), now });
    const routing = new RoutingGate({ home, pool: this.pool, usesProxy: () => true });
    this.client = new PoliteClient({ userAgent: "n2a/sim", gate: this.watch(routing), nameOf, now, sleep: world.sleep, timeoutMs: 10 * 60_000 });
  }

  /** The gate as the client sees it, checked from outside at every step. */
  private watch(g: SourceGate): SourceGate {
    return {
      next: (q) => {
        const step = g.next(q);
        if (step.kind === "go") {
          const { exit } = step;
          if (exit.ip === HOME_IP) this.violations.push(`+${this.world.minutes().toFixed(2)}': gọi từ IP nhà`);
          if (this.stopped) this.violations.push(`+${this.world.minutes().toFixed(2)}': gọi ${exit.ip} sau khi đã dừng`);
          const f = this.history.faultOf(exit.faultKey, q.host);
          if (f) this.violations.push(`+${this.world.minutes().toFixed(2)}': gọi ${exit.ip} khi đang lỗi ${f.kind}`);
        }
        if (step.kind === "stop") this.halt(step.error);
        return step;
      },
      report: (q, exit, startedAt, r) => g.report(q, exit, startedAt, r),
      resumeEarly: (s) => g.resumeEarly(s),
      changed: () => g.changed(),
      touch: () => g.touch(),
    };
  }

  /** The first stop ends the run: the other worker is cut before its next call. */
  private halt(e: Error): void {
    if (!this.stopped) {
      this.stopped = e;
      this.stopCalls = this.world.calls.length;
    }
    this.abort.abort();
  }

  private async worker(signal: AbortSignal): Promise<void> {
    const http = this.client.forSource(SIM_SOURCE);
    while (!signal.aborted) {
      const n = this.pending.shift();
      if (n === undefined) return;
      const url = `https://${SITE_HOST}/truyen/chuong-${n}`;
      this.world.beginRequest(url);
      try {
        await http.getText(url, { priority: "background", signal, ignoreRobots: true });
        this.done++;
      } catch (e) {
        this.pending.unshift(n);
        if (!isAbort(e)) this.halt(e as Error);
        return;
      }
    }
  }

  /** Downloads what is left until every chapter is in or the source stops. */
  async run(): Promise<SimResult> {
    this.stopped = null;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    await this.world.drive(Promise.all(Array.from({ length: WORKERS }, () => this.worker(signal))));
    if (this.stopped && this.world.calls.length > this.stopCalls) this.violations.push(`${this.world.calls.length - this.stopCalls} lượt gọi sau khi dừng`);
    return this.result();
  }

  /** Lets `ms` of virtual time pass (checks and timers of the pool still run). */
  async idle(ms: number): Promise<void> {
    await this.world.drive(this.world.sleep(ms));
  }

  rows(): ProxyRow[] {
    return this.pool.rows();
  }

  siteCalls(): SimCall[] {
    return this.world.calls.filter((c) => new URL(c.url).host === SITE_HOST);
  }

  result(): SimResult {
    return {
      done: this.done,
      stopped: this.stopped,
      minutes: this.world.minutes(),
      calls: this.siteCalls().map(({ at, ip, status, retry }) => ({ at, ip, status, retry })),
      suggestion: this.history.blockOf(SIM_SOURCE)?.suggestion ?? null,
    };
  }

  async close(): Promise<void> {
    await this.world.drive(this.pool.close());
  }
}

export async function simulate(o: SimOptions): Promise<SimResult> {
  const sim = new Sim(o);
  const r = await sim.run();
  await sim.close();
  if (sim.violations.length > 0) throw new Error(`Mô phỏng phạm luật:\n${sim.violations.join("\n")}`);
  return r;
}
