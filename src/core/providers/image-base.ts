// Contract of an image generator (one image per call). Kept apart from TTSProvider: an image provider is never a voice.
// Named "generator" so it does not clash with src/core/ai's ImageProvider, which wraps it.

export type ImageFormat = "png" | "jpeg" | "webp";
export type GeneratedImage = { data: Uint8Array; format: ImageFormat };

export interface ImageGenerator {
  /** The custom provider id (`c-…`), or "fake". */
  readonly id: string;
  /** One request with n = 1. Never retried here: a retry could bill a second image. Abortable with `signal`. */
  generate(prompt: string, signal?: AbortSignal): Promise<GeneratedImage>;
  /** Cheap check of the gateway and key. `note` says what could not be checked (no /models), else null. */
  testConnection(signal?: AbortSignal): Promise<{ note: string | null }>;
}

/** PNG, JPEG or WebP from the first bytes, else null. The gateway's `output_format` is not trusted. */
export function detectImageFormat(b: Uint8Array): ImageFormat | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (b.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}
