// Contract of a text generator (one chat answer per call). Named "generator" so it does not clash with src/core/ai's
// TextProvider, which wraps it.

export interface TextGenerator {
  /** The custom provider id (`c-…`), or "fake". */
  readonly id: string;
  /** One request, one user message, plain text back. Never retried here: the caller decides (core/ai's withSafeRetry). */
  complete(prompt: string, signal?: AbortSignal): Promise<string>;
  /** Cheap check of the gateway and key. `note` says what could not be checked (no /models), else null. */
  testConnection(signal?: AbortSignal): Promise<{ note: string | null }>;
}
