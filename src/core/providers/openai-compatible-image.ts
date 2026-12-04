// Image generation through any OpenAI-compatible gateway (POST {baseUrl}/images/generations), REST without an SDK.
// Pure (no library, no UI): src/core/ai builds on it.
import { PermanentProviderError, TransientProviderError } from "./base";
import type { CustomImageConfig } from "./config";
import { HttpStatusError, requestBytes, requestJson, type Fetch } from "./http";
import { detectImageFormat, type GeneratedImage, type ImageGenerator } from "./image-base";
import { endpoint, gatewayHeaders } from "./openai-compatible";

/** Generating an image is slow: one request may take this long. */
export const IMAGE_TIMEOUT_MS = 120_000;
/** Largest image downloaded from a `url` answer. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** The biggest JSON answer read: a base64 image of `MAX_IMAGE_BYTES` is 4/3 of that, plus room for the rest. */
export const MAX_JSON_BYTES = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 1024;
export const NO_MODELS_NOTE = "Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Tạo ảnh thử.";

type Answer = { data?: { b64_json?: unknown; url?: unknown }[] };

export class OpenAICompatibleImage implements ImageGenerator {
  readonly id: string;
  private readonly fetchFn: Fetch;
  private readonly timeoutMs: number;

  constructor(
    private readonly cfg: CustomImageConfig,
    o: { fetch?: Fetch; timeoutMs?: number } = {},
  ) {
    this.id = cfg.id;
    this.fetchFn = o.fetch ?? fetch;
    this.timeoutMs = o.timeoutMs ?? IMAGE_TIMEOUT_MS;
  }

  async generate(prompt: string, signal?: AbortSignal): Promise<GeneratedImage> {
    const body = { ...this.cfg.extra, model: this.cfg.model, prompt, n: 1 };
    // Not retried on purpose: a second POST could bill a second image.
    const answer = await requestJson<Answer>(
      this.fetchFn,
      this.cfg.label,
      endpoint(this.cfg.baseUrl, "/images/generations"),
      { method: "POST", headers: gatewayHeaders(this.cfg.apiKey, true), body: JSON.stringify(body) },
      signal,
      this.timeoutMs,
      MAX_JSON_BYTES,
    );
    const first = Array.isArray(answer?.data) ? answer.data[0] : undefined;
    let data: Uint8Array;
    if (typeof first?.b64_json === "string" && first.b64_json !== "") data = Uint8Array.from(Buffer.from(first.b64_json, "base64"));
    else if (typeof first?.url === "string" && first.url !== "") data = await this.download(first.url, signal);
    else throw new PermanentProviderError("Gateway không trả về ảnh.");
    const format = detectImageFormat(data);
    if (!format) throw new PermanentProviderError("Gateway trả về định dạng ảnh không hỗ trợ (chỉ nhận png/jpeg/webp)");
    return { data, format };
  }

  /** The image behind a `url` answer, without the key (it may live on another host). One retry: it costs nothing. */
  private async download(url: string, signal?: AbortSignal): Promise<Uint8Array> {
    const once = () => requestBytes(this.fetchFn, this.cfg.label, url, { method: "GET" }, signal, this.timeoutMs, MAX_IMAGE_BYTES);
    let data: Uint8Array;
    try {
      data = await once();
    } catch (e) {
      if (!(e instanceof TransientProviderError)) throw e;
      data = await once();
    }
    if (data.length > MAX_IMAGE_BYTES) throw new PermanentProviderError("Ảnh gateway trả về lớn hơn 20 MB.");
    return data;
  }

  /** `GET /models`: image generation is too slow and costly for a mere check. A gateway without it still connects. */
  async testConnection(signal?: AbortSignal): Promise<{ note: string | null }> {
    try {
      await requestBytes(this.fetchFn, this.cfg.label, endpoint(this.cfg.baseUrl, "/models"), { headers: gatewayHeaders(this.cfg.apiKey, false) }, signal);
      return { note: null };
    } catch (e) {
      if (e instanceof HttpStatusError && (e.status === 404 || e.status === 405)) return { note: NO_MODELS_NOTE };
      throw e;
    }
  }
}
