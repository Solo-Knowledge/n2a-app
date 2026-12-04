// Chat through any OpenAI-compatible gateway (POST {baseUrl}/chat/completions), REST without an SDK.
// Pure (no library, no UI): src/core/ai builds on it to summarise stories.
import { PermanentProviderError } from "./base";
import type { CustomTextConfig } from "./config";
import { HttpStatusError, requestBytes, requestJson, type Fetch } from "./http";
import { endpoint, gatewayHeaders } from "./openai-compatible";
import type { TextGenerator } from "./text-base";

export const NO_MODELS_TEXT_NOTE = "Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Hỏi thử.";

type Answer = { choices?: { message?: { content?: unknown } }[] };

/** The answer's text: a string, or the `text` parts of an array of parts. */
function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((p) => (p !== null && typeof p === "object" && (p as { type?: unknown }).type === "text" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
    .join("");
}

/** Reasoning models may put their thinking first, inside <think>…</think>: it is not the answer. */
const stripThinking = (s: string) => s.replace(/^\s*<think>[\s\S]*?<\/think>/i, "");

export class OpenAICompatibleText implements TextGenerator {
  readonly id: string;
  private readonly fetchFn: Fetch;

  constructor(
    private readonly cfg: CustomTextConfig,
    o: { fetch?: Fetch } = {},
  ) {
    this.id = cfg.id;
    this.fetchFn = o.fetch ?? fetch;
  }

  async complete(prompt: string, signal?: AbortSignal): Promise<string> {
    // Only one user message: no system prompt, so it suits gateways that refuse one.
    const body = { ...this.cfg.extra, model: this.cfg.model, messages: [{ role: "user", content: prompt }], stream: false };
    const answer = await requestJson<Answer>(
      this.fetchFn,
      this.cfg.label,
      endpoint(this.cfg.baseUrl, "/chat/completions"),
      { method: "POST", headers: gatewayHeaders(this.cfg.apiKey, true), body: JSON.stringify(body) },
      signal,
    );
    const first = Array.isArray(answer?.choices) ? answer.choices[0] : undefined;
    const text = stripThinking(contentText(first?.message?.content)).trim();
    if (text === "") throw new PermanentProviderError("Gateway không trả về văn bản.");
    return text;
  }

  /** `GET /models`, like the image provider: a gateway without it still connects (the note says so). */
  async testConnection(signal?: AbortSignal): Promise<{ note: string | null }> {
    try {
      await requestBytes(this.fetchFn, this.cfg.label, endpoint(this.cfg.baseUrl, "/models"), { headers: gatewayHeaders(this.cfg.apiKey, false) }, signal);
      return { note: null };
    } catch (e) {
      if (e instanceof HttpStatusError && (e.status === 404 || e.status === 405)) return { note: NO_MODELS_TEXT_NOTE };
      throw e;
    }
  }
}
