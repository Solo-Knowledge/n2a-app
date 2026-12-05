// Contract of the AI services used for story covers (spec 2026-12-03-anh-bia-ai). Separate from TTS.
// core/ai never imports core/library: the library consumes these, not the other way round.
import { InputError } from "../text/loader";

export interface TextProvider {
  /**
   * One prompt in, plain text out. No system prompt, temperature or token limit: that keeps it usable with any
   * chat service, including ones that refuse those parameters.
   */
  complete(prompt: string, opts?: { signal?: AbortSignal }): Promise<string>;
}

export interface ImageProvider {
  /** `count` 16:9 images for `prompt`, as image bytes (PNG/JPEG). May return fewer than `count`. */
  generate(prompt: string, opts: { count: number; signal?: AbortSignal; onPartial?: (reason: string) => void }): Promise<Uint8Array[]>;
}

/** No text or image provider is configured. The user's to fix, so an InputError (CLI exit 2). */
export class AiNotConfigured extends InputError {
  override name = "AiNotConfigured";
}
