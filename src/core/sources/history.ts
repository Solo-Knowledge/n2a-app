// Call history per (site, IP), faults of IPs and the last block per source (spec 2026-12-31-proxy-nguon-truyen).
// Pure of Electron and of the library; the only I/O is the optional JSON file.
import { promises as fsp, readFileSync } from "node:fs";
import type { Suggestion } from "./suggest";

export const HOME_IP = "home";
export type FaultKind = "limited" | "refused" | "connect" | "timeout" | "cert" | "auth";
/** host null = every site; until null = until the proxy line is edited. */
export type Fault = { ip: string; host: string | null; source: string; kind: FaultKind; at: number; until: number | null };
export type BlockRecord = {
  source: string; host: string; ip: string; status: number; at: number; m: number; h: number;
  suggestion: Suggestion; dismissed: boolean;
};

type Call = { t: number; ok: boolean };
type BlockEvent = { host: string; ip: string; at: number; h: number };

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const EARLY_H = 3; // a block with at most this many calls in the hour before counts as "early"
/** No fault lasts longer: one ending further ahead was made before the clock went back, and counts as ended. */
export const FAULT_MAX_MS = DAY;
const running = (f: Fault, now: number) => f.until === null || (f.until > now && f.until - now <= FAULT_MAX_MS);
const key = (host: string, ip: string) => `${host}|${ip}`;
const minuteOf = (t: number) => Math.floor(t / MIN);

type Data = {
  calls: Map<string, Call[]>; // last 60 min, ascending
  buckets: Map<string, Map<number, number>>; // older: ok calls per minute, last 24 h
  blocked: Map<string, Set<number>>; // minutes in which (host, ip) was blocked
  faults: Fault[];
  events: BlockEvent[];
  blocks: Map<string, BlockRecord>;
  bound: Map<string, string>;
};

const emptyData = (): Data => ({ calls: new Map(), buckets: new Map(), blocked: new Map(), faults: [], events: [], blocks: new Map(), bound: new Map() });

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export class SourceHistory {
  private d: Data = emptyData();
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;
  private chain: Promise<void> = Promise.resolve();

  private constructor(
    private readonly file: string | null,
    private readonly now: () => number,
    private readonly saveDelayMs: number,
  ) {}

  /** file null = memory only. A missing or broken file is an empty history. */
  static load(file: string | null, o: { now?: () => number; saveDelayMs?: number } = {}): SourceHistory {
    const h = new SourceHistory(file, o.now ?? Date.now, o.saveDelayMs ?? 5000);
    if (file) {
      try {
        h.d = parse(JSON.parse(readFileSync(file, "utf8")));
      } catch {
        h.d = emptyData();
      }
    }
    return h;
  }

  recordCall(host: string, ip: string, at: number, ok: boolean): void {
    const k = key(host, ip);
    let list = this.d.calls.get(k);
    if (!list) this.d.calls.set(k, (list = []));
    const last = list[list.length - 1];
    list.push({ t: at, ok });
    if (last && last.t > at) list.sort((a, b) => a.t - b.t);
    // Older than 60 minutes: keep only the ok count per minute.
    const cut = at - HOUR;
    let i = 0;
    while (i < list.length && list[i]!.t < cut) {
      const c = list[i]!;
      if (c.ok) this.bump(k, minuteOf(c.t));
      i++;
    }
    if (i > 0) list.splice(0, i);
    this.pruneBuckets(k, at);
    this.later();
  }

  private bump(k: string, minute: number): void {
    let b = this.d.buckets.get(k);
    if (!b) this.d.buckets.set(k, (b = new Map()));
    b.set(minute, (b.get(minute) ?? 0) + 1);
  }

  private pruneBuckets(k: string, at: number): void {
    const b = this.d.buckets.get(k);
    if (!b) return;
    const min = minuteOf(at - DAY);
    for (const m of b.keys()) if (m < min) b.delete(m);
  }

  /** Start times of the last 60 min, ok or not. */
  calls(host: string, ip: string): readonly number[] {
    const from = this.now() - HOUR;
    return (this.d.calls.get(key(host, ip)) ?? []).filter((c) => c.t >= from).map((c) => c.t);
  }

  /** Counts of ok calls only. */
  facts(host: string, ip: string, at: number): { m: number; h: number; last10: number; otherBestHour: number } {
    let m = 0, h = 0, last10 = 0;
    for (const c of this.d.calls.get(key(host, ip)) ?? []) {
      if (!c.ok || c.t > at) continue;
      if (c.t > at - HOUR) h++;
      if (c.t > at - MIN) m++;
      if (c.t > at - 10_000) last10++;
    }
    return { m, h, last10, otherBestHour: this.otherBestHour(host, ip, at) };
  }

  private otherBestHour(host: string, ip: string, at: number): number {
    const lo = minuteOf(at - DAY);
    const hi = minuteOf(at);
    let best = 0;
    const own = key(host, ip);
    const ips = new Set<string>();
    for (const k of [...this.d.calls.keys(), ...this.d.buckets.keys()]) {
      if (k.startsWith(`${host}|`) && k !== own) ips.add(k);
    }
    for (const k of ips) {
      const per = new Map<number, number>(this.d.buckets.get(k) ?? []);
      for (const c of this.d.calls.get(k) ?? []) if (c.ok) per.set(minuteOf(c.t), (per.get(minuteOf(c.t)) ?? 0) + 1);
      const bad = this.d.blocked.get(k) ?? new Set<number>();
      for (const s of per.keys()) {
        if (s < lo || s > hi) continue;
        let sum = 0, hit = false;
        for (let x = s; x < s + 60; x++) {
          if (bad.has(x)) { hit = true; break; }
          if (x <= hi) sum += per.get(x) ?? 0;
        }
        if (!hit && sum > best) best = sum;
      }
    }
    return best;
  }

  /** Blocks seen on this site: IPs blocked in the last 10 min with few calls before, and in the last minute. */
  crowd(host: string, at: number): { blockedEarly: number; lastMinute: number } {
    const early = new Set<string>();
    const last = new Set<string>();
    for (const e of this.d.events) {
      if (e.host !== host || e.at > at) continue;
      if (e.at > at - 10 * MIN && e.h <= EARLY_H) early.add(e.ip);
      if (e.at > at - MIN) last.add(e.ip);
    }
    return { blockedEarly: early.size, lastMinute: last.size };
  }

  addFault(f: Fault): void {
    this.d.faults.push({ ...f });
    this.saveNow();
  }

  /** A running fault of this IP for this host or for every host. */
  faultOf(ip: string, host: string): Fault | null {
    const now = this.now();
    return this.d.faults.find((f) => f.ip === ip && (f.host === null || f.host === host) && running(f, now)) ?? null;
  }

  faults(): Fault[] {
    const now = this.now();
    return this.d.faults.filter((f) => running(f, now)).map((f) => ({ ...f }));
  }

  removeFault(f: Fault): void {
    const i = this.d.faults.findIndex((x) => x.ip === f.ip && x.host === f.host && x.kind === f.kind && x.at === f.at);
    if (i < 0) return;
    this.d.faults.splice(i, 1);
    this.saveNow();
  }

  setBlock(b: BlockRecord): void {
    this.d.blocks.set(b.source, { ...b });
    const k = key(b.host, b.ip);
    let s = this.d.blocked.get(k);
    if (!s) this.d.blocked.set(k, (s = new Set()));
    s.add(minuteOf(b.at));
    this.d.events.push({ host: b.host, ip: b.ip, at: b.at, h: b.h });
    const min = b.at - DAY;
    this.d.events = this.d.events.filter((e) => e.at >= min);
    const gone = minuteOf(b.at - DAY);
    for (const x of s) if (x < gone) s.delete(x);
    this.saveNow();
  }

  blockOf(source: string): BlockRecord | null {
    const b = this.d.blocks.get(source);
    return b ? { ...b } : null;
  }

  dismissBlock(source: string): void {
    const b = this.d.blocks.get(source);
    if (!b) return;
    b.dismissed = true;
    this.saveNow();
  }

  bound(source: string): string | null {
    return this.d.bound.get(source) ?? null;
  }

  /** Every (source, proxy line id) binding. */
  boundAll(): [string, string][] {
    return [...this.d.bound];
  }

  setBound(source: string, proxyId: string | null): void {
    if (proxyId === null) this.d.bound.delete(source);
    else this.d.bound.set(source, proxyId);
    this.saveNow();
  }

  /** Write what is pending and wait until the file is on disk. */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.dirty) this.enqueue();
    await this.chain;
  }

  private later(): void {
    this.dirty = true;
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.dirty) this.enqueue();
    }, this.saveDelayMs);
    this.timer.unref?.();
  }

  private saveNow(): void {
    this.dirty = true;
    if (!this.file) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.enqueue();
  }

  /** One write at a time (temp file, then rename); a failure never reaches the caller. */
  private enqueue(): void {
    const file = this.file;
    if (!file) return;
    this.dirty = false;
    const text = JSON.stringify(serialize(this.d, this.now()));
    this.chain = this.chain.then(async () => {
      try {
        const tmp = `${file}.tmp`;
        await fsp.writeFile(tmp, text, "utf8");
        await fsp.rename(tmp, file);
      } catch {
        this.dirty = true;
      }
    });
  }
}

function serialize(d: Data, now: number) {
  const calls: Record<string, number[]> = {};
  // Failed calls are stored negative so one flat array holds both.
  for (const [k, l] of d.calls) calls[k] = l.map((c) => (c.ok ? c.t : -c.t));
  const buckets: Record<string, [number, number][]> = {};
  for (const [k, b] of d.buckets) buckets[k] = [...b];
  const blocked: Record<string, number[]> = {};
  for (const [k, s] of d.blocked) blocked[k] = [...s];
  return {
    v: 1,
    calls,
    buckets,
    blocked,
    faults: d.faults.filter((f) => running(f, now)),
    events: d.events,
    blocks: Object.fromEntries(d.blocks),
    bound: Object.fromEntries(d.bound),
  };
}

function parse(raw: unknown): Data {
  const d = emptyData();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, any>;
  for (const [k, l] of Object.entries(r.calls ?? {})) {
    if (Array.isArray(l)) d.calls.set(k, l.filter(isNum).map((n) => ({ t: Math.abs(n), ok: n >= 0 })));
  }
  for (const [k, l] of Object.entries(r.buckets ?? {})) {
    if (Array.isArray(l)) d.buckets.set(k, new Map(l.filter((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1])) as [number, number][]));
  }
  for (const [k, l] of Object.entries(r.blocked ?? {})) {
    if (Array.isArray(l)) d.blocked.set(k, new Set(l.filter(isNum)));
  }
  if (Array.isArray(r.faults)) d.faults = r.faults.filter((f) => f && typeof f.ip === "string" && typeof f.source === "string" && isNum(f.at));
  if (Array.isArray(r.events)) d.events = r.events.filter((e) => e && typeof e.host === "string" && typeof e.ip === "string" && isNum(e.at) && isNum(e.h));
  for (const [s, b] of Object.entries(r.blocks ?? {})) if (b && typeof b === "object") d.blocks.set(s, b as BlockRecord);
  for (const [s, p] of Object.entries(r.bound ?? {})) if (typeof p === "string") d.bound.set(s, p);
  return d;
}
