// Text generator for tests and N2A_PROVIDER=fake: a fixed answer, no network.
import type { TextGenerator } from "./text-base";

export const FAKE_TEXT_ANSWER = "Câu trả lời giả.";

export class FakeTextGenerator implements TextGenerator {
  readonly id = "fake";
  readonly prompts: string[] = [];

  async complete(prompt: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    this.prompts.push(prompt);
    return FAKE_TEXT_ANSWER;
  }

  async testConnection(): Promise<{ note: string | null }> {
    return { note: null };
  }
}
