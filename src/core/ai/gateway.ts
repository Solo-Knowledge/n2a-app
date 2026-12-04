// Wraps the user's custom providers (src/core/providers) into core/ai's contract (spec 2026-12-03-noi-anh-bia-provider-custom).
// core/ai may import core/providers; core/providers never imports core/ai.
import type { ImageGenerator } from "../providers/image-base";
import type { TextGenerator } from "../providers/text-base";
import type { ImageProvider, TextProvider } from "./types";

/**
 * `count` images from a generator that makes one per call: `count` calls, one after another, so a cancel stops the
 * calls not sent yet (they are not billed) and a local gateway is not flooded. Never retried, never topped up: a failed
 * first call is thrown, a later failure keeps the images already made (the contract allows fewer than `count`).
 * The bytes are returned as they came (PNG, JPEG or WebP): the library checks and converts them.
 */
export class GatewayImageProvider implements ImageProvider {
  constructor(readonly generator: ImageGenerator) {}

  async generate(prompt: string, opts: { count: number; signal?: AbortSignal; onPartial?: (reason: string) => void }): Promise<Uint8Array[]> {
    const out: Uint8Array[] = [];
    for (let i = 0; i < opts.count; i++) {
      opts.signal?.throwIfAborted();
      try {
        out.push((await this.generator.generate(prompt, opts.signal)).data);
      } catch (e) {
        if (out.length === 0 || opts.signal?.aborted) throw e;
        // Images 1..k were made (and billed): keep them, and say why the rest is missing.
        opts.onPartial?.(e instanceof Error ? e.message : String(e));
        break;
      }
    }
    return out;
  }
}

/** One chat answer per call. Retrying (only when surely not billed) is withSafeRetry's job, in the library. */
export class GatewayTextProvider implements TextProvider {
  constructor(readonly generator: TextGenerator) {}

  complete(prompt: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
    return this.generator.complete(prompt, opts.signal);
  }
}
