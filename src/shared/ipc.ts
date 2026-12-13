// The contract between main, preload and renderer. Only plain data crosses the IPC boundary.
import type { QueueEvent } from "../core/library/index";

export type Envelope<T = unknown> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } };

/** Pushed from main to the renderer. */
export type AppEvent =
  | { type: "changed" } // library data changed (by the app, the worker or another process)
  | { type: "state" } // which library is open changed
  | { type: "queue"; event: QueueEvent }
  // The background process failed (`failures` in a row); `paused` = the queue stopped itself with reason "loi-worker"
  | { type: "worker-error"; message: string; failures: number; paused: boolean };

export type AppState =
  | { kind: "none" }
  | { kind: "missing"; path: string }
  | { kind: "too-new"; path: string }
  // A library made by an n2a from before phase 5 (schema version 1..8): it cannot be opened, pick or make another one.
  | { kind: "too-old"; path: string }
  // The folder has a library.db that could not be opened for another reason (rights, damaged file): `message` is why.
  | { kind: "failed"; path: string; message: string }
  | { kind: "ready"; path: string };

/** What window.n2a offers (preload). */
export type Bridge = {
  invoke(name: string, args: unknown[]): Promise<Envelope>;
  onEvent(listener: (e: AppEvent) => void): () => void;
  pathForFile(file: File): string;
};
