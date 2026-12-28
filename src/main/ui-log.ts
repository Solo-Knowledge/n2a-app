// What the renderer reports about itself: the screen it shows and the errors it hits. Only known fields get in.
import { InputError } from "../core/library/index";
import type { LogFields, LogLevel } from "./oplog";

export const UI_SCREENS = ["setup", "library", "discover", "story", "jobs", "assets", "settings"] as const;
const KINDS = ["error", "rejection", "render"] as const;
const MAX_PER_WINDOW = 20;
const WINDOW_MS = 60_000;
/** Cut before the text goes to the log (which redacts keys and cuts shorter). */
const MAX_IN = 20_000;

/** What the renderer sends (the renderer imports these as types only). */
export type ScreenReport = { name: (typeof UI_SCREENS)[number]; slug?: string; job?: number };
export type UiErrorReport = { kind: (typeof KINDS)[number]; error?: string; message: string; stack?: string; componentStack?: string };

type Write = (level: LogLevel, event: string, fields: LogFields) => void;

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new InputError(`Báo cáo ${what} không hợp lệ.`);
  return v as Record<string, unknown>;
}

function optStr(o: Record<string, unknown>, k: string): string | undefined {
  const v = o[k];
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new InputError(`Trường ${k} phải là chuỗi.`);
  return v.length > MAX_IN ? v.slice(0, MAX_IN) : v;
}

export class UiLog {
  private current: { screen: string; slug?: string; job?: number } | null = null;
  private windowCount = 0;
  private suppressed = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly write: Write) {}

  screen(v: unknown): void {
    const o = obj(v, "màn hình");
    const name = o.name;
    if (typeof name !== "string" || !(UI_SCREENS as readonly string[]).includes(name)) throw new InputError("Màn hình không hợp lệ.");
    const slug = optStr(o, "slug");
    if (o.job !== undefined && (typeof o.job !== "number" || !Number.isSafeInteger(o.job))) throw new InputError("Mã job không hợp lệ.");
    const job = o.job as number | undefined;
    this.current = { screen: name, ...(slug === undefined ? {} : { slug }), ...(job === undefined ? {} : { job }) };
    this.write("info", "screen", { name, ...(slug === undefined ? {} : { slug }), ...(job === undefined ? {} : { job }) });
  }

  error(v: unknown): void {
    const o = obj(v, "lỗi giao diện");
    const kind = o.kind;
    if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) throw new InputError("Loại lỗi không hợp lệ.");
    const message = optStr(o, "message");
    if (message === undefined) throw new InputError("Thiếu nội dung lỗi.");
    const error = optStr(o, "error");
    const stack = optStr(o, "stack");
    const componentStack = optStr(o, "componentStack");
    if (this.windowCount === 0) {
      this.timer = setTimeout(() => this.endWindow(), WINDOW_MS);
      this.timer.unref?.();
    }
    if (this.windowCount >= MAX_PER_WINDOW) {
      this.suppressed++;
      return;
    }
    this.windowCount++;
    this.write("error", "ui-error", {
      ...(this.current ?? {}),
      kind,
      ...(error === undefined ? {} : { error }),
      message,
      ...(stack === undefined ? {} : { stack }),
      ...(componentStack === undefined ? {} : { componentStack }),
    });
  }

  /** Writes the pending suppressed count now (on shutdown). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.endWindow();
  }

  private endWindow(): void {
    this.timer = null;
    this.windowCount = 0;
    if (this.suppressed > 0) {
      const count = this.suppressed;
      this.suppressed = 0;
      try {
        this.write("warn", "ui-error-suppressed", { count });
      } catch {
        // logging never throws
      }
    }
  }
}
