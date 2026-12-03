// Entry point of core/ai: picks the text/image provider. N2A_PROVIDER=fake plays both (tests, e2e) and is checked
// before any configuration is read.
import { FakeImageProvider, FakeTextProvider } from "./fake";
import { AiNotConfigured, type ImageProvider, type TextProvider } from "./types";

export * from "./types";
export * from "./fake";
export * from "./prompts";
export * from "./retry";

type Env = Record<string, string | undefined>;

export const TEXT_NOT_CONFIGURED = "Chưa cấu hình provider văn bản (tóm tắt) trong Cài đặt.";
export const IMAGE_NOT_CONFIGURED = "Chưa cấu hình provider tạo ảnh trong Cài đặt.";

// ---- THE seam to the user's configured providers (spec 2026-12-03-noi-anh-bia-provider-custom) ----
// The only place that will read config.json for AI providers. Until the custom providers are wired in, nothing is
// configured: both throw AiNotConfigured. Wiring them means replacing these two bodies, nothing else.

/** The text provider chosen in Settings; AiNotConfigured when there is none. */
function resolveText(_env: Env): TextProvider {
  throw new AiNotConfigured(TEXT_NOT_CONFIGURED);
}

/** The image provider chosen in Settings; AiNotConfigured when there is none. */
function resolveImage(_env: Env): ImageProvider {
  throw new AiNotConfigured(IMAGE_NOT_CONFIGURED);
}

// ---- getters ----

/** Re-reads the configuration on every call, so a provider saved a moment ago applies at once. */
export function getTextProvider(env: Env = process.env): TextProvider {
  if (env.N2A_PROVIDER === "fake") return new FakeTextProvider();
  return resolveText(env);
}

export function getImageProvider(env: Env = process.env): ImageProvider {
  if (env.N2A_PROVIDER === "fake") return new FakeImageProvider();
  return resolveImage(env);
}
