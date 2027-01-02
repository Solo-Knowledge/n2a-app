// The contract between main, preload and renderer. Only plain data crosses the IPC boundary.
import type { AssetEvent, DownloadEvent, QueueEvent } from "../core/library/index";
import type { BadLine } from "../core/proxy/parse";
import type { ProxyRow } from "../core/proxy/pool";
import type { ProxySettings, ProxyUses } from "../core/sources/config";
import type { FaultKind } from "../core/sources/history";
import type { TtsLimit } from "../core/providers/limits";
import type { SourceLimit } from "../core/sources/limits";
import type { Suggestion } from "../core/sources/suggest";

export type Envelope<T = unknown> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } };

/** Pushed from main to the renderer. */
export type AppEvent =
  | { type: "changed" } // library data changed (by the app, the worker or another process)
  | { type: "state" } // which library is open changed
  | { type: "queue"; event: QueueEvent }
  // Background download of the text of stories saved from a source (phase 6a)
  | { type: "downloads"; event: DownloadEvent }
  // Preparation (normalizing) of source videos and background sounds (phase 7a)
  | { type: "assets"; event: AssetEvent }
  // The background process failed (`failures` in a row); `paused` = the queue stopped itself with reason "loi-worker"
  | { type: "worker-error"; message: string; failures: number; paused: boolean }
  // The state of the self-update changed
  | { type: "update"; status: UpdateStatus }
  // A source left an IP that failed for another one (proxy modes); the downloads go on
  | { type: "source-ip"; source: string; name: string; from: string; to: string; kind: FaultKind }
  // Limits, faults or the block record of a source changed: Settings and the notices reload
  | { type: "sources-changed" };

/** The last block of a source; `suggestion` is null once dismissed or once the limit is at or below it. */
export type BlockView = { ip: string; status: number; at: number; m: number; h: number; suggestion: Suggestion | null };
/** One source in Settings: its limit per IP (`isDefault` = nothing set by the user), proxy switch, IPs it may use, stop and block. */
export type SourceLimitView = { source: string; name: string; limit: SourceLimit; isDefault: boolean; proxy: boolean; proxyUse: ProxyUses; ipCount: number; stopped: boolean; block: BlockView | null };

/** One TTS provider in Settings: its saved limits (`isDefault` = nothing set), and the largest `parallel` it may have. */
export type TtsLimitView = { provider: string; limit: TtsLimit; isDefault: boolean; maxParallel: number };

/** The proxy list in Settings: no field holds a password (`rows[].shown` and `bad[].shown` are masked). */
export type ProxyStateView = ProxySettings & { rows: ProxyRow[]; bad: BadLine[]; counts: { ready: number; blocked: number; dead: number } };

export type UpdateState =
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest" }
  | { kind: "available"; version: string; canInstall: boolean; dismissed: boolean }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string }
  | { kind: "installing"; version: string }
  // version null = a check by hand failed; else the download of that version failed
  | { kind: "failed"; version: string | null; message: string; dismissed: boolean };
export type UpdateStatus = { current: string; state: UpdateState };

/** One story that is downloading now (phase 6a): its contents ("toc", page k of n) or its chapters ("text"). */
export type DownloadStatus = {
  slug: string;
  name: string;
  phase: "toc" | "text" | "check" | "sync";
  page?: number;
  pages?: number;
  done?: number;
  total?: number;
  /** A request of this story waits: for the source's limit until `until` (epoch ms), or for the proxy check; gone at its next event. */
  wait?: { why: "limit"; until: number } | { why: "checking" };
  counts: { total: number; fetched: number; locked: number; failed: number; pending: number; waiting: number };
};

export type AppState =
  | { kind: "none" }
  | { kind: "missing"; path: string }
  | { kind: "too-new"; path: string }
  // A library made by an n2a from before phase 5 (schema version 1..8): it cannot be opened, pick or make another one.
  | { kind: "too-old"; path: string }
  // The folder has a library.db that could not be opened for another reason (rights, damaged file): `message` is why.
  | { kind: "failed"; path: string; message: string }
  | { kind: "ready"; path: string };

/** Address of a chapter's mp3; `audioFile` changes when the audio is made again, so the player reloads. */
export const audioUrl = (id: number, audioFile: string): string => `n2a-audio://chapter/${id}?v=${encodeURIComponent(audioFile)}`;

/** What window.n2a offers (preload). */
export type Bridge = {
  invoke(name: string, args: unknown[]): Promise<Envelope>;
  onEvent(listener: (e: AppEvent) => void): () => void;
  pathForFile(file: File): string;
};
