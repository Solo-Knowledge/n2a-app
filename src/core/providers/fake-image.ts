// Image generator for tests and N2A_PROVIDER=fake: a fixed 1×1 PNG, no network.
import type { GeneratedImage, ImageGenerator } from "./image-base";

export const FAKE_PNG: Uint8Array = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
);

export class FakeImageGenerator implements ImageGenerator {
  readonly id = "fake";
  readonly prompts: string[] = [];

  async generate(prompt: string, signal?: AbortSignal): Promise<GeneratedImage> {
    signal?.throwIfAborted();
    this.prompts.push(prompt);
    return { data: FAKE_PNG.slice(), format: "png" };
  }

  async testConnection(): Promise<{ note: string | null }> {
    return { note: null };
  }
}
