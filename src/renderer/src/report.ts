// Reports what the user sees (screen) and what breaks (errors) to the main process, which writes the operation log.
import type { ScreenReport, UiErrorReport } from "../../main/ui-log";
import { api } from "./api";

function textOf(v: unknown): string {
  if (typeof v === "string") return v;
  try {
    const j = JSON.stringify(v);
    if (typeof j === "string") return j;
  } catch {
    // circular or not serializable: fall back to String below
  }
  try {
    return String(v);
  } catch {
    return "[object]";
  }
}

export function errorReport(kind: UiErrorReport["kind"], e: unknown, componentStack?: string | null): UiErrorReport {
  const r: UiErrorReport = { kind, message: "" };
  if (e instanceof Error) {
    const str = (x: unknown): string => (typeof x === "string" ? x : textOf(x));
    r.error = str(e.name);
    r.message = str(e.message);
    if (e.stack) r.stack = str(e.stack);
  } else {
    r.message = textOf(e);
  }
  if (r.message === "") r.message = "(không có thông báo)";
  if (componentStack) r.componentStack = componentStack;
  return r;
}

/** Browser notices that are not errors in the app. */
export function isNoise(message: string): boolean {
  return /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(message);
}

export function reportError(kind: UiErrorReport["kind"], e: unknown, componentStack?: string | null): void {
  try {
    void api.logUiError(errorReport(kind, e, componentStack)).catch(() => {});
  } catch {
    // reporting never throws
  }
}

export function reportScreen(r: ScreenReport): void {
  try {
    void api.logScreen(r).catch(() => {});
  } catch {
    // reporting never throws
  }
}

/** Window-level listeners; they do not call `preventDefault`, so the console still shows the error. */
export function installErrorReporting(): void {
  window.addEventListener("error", (ev) => {
    const e = ev.error ?? ev.message;
    if (isNoise(e instanceof Error ? textOf(e.message) : textOf(e))) return;
    reportError("error", e);
  });
  window.addEventListener("unhandledrejection", (ev) => reportError("rejection", ev.reason));
}
