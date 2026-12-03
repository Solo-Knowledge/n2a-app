// Entry point of core/ai: picks the text/image provider. N2A_PROVIDER=fake plays both (tests, e2e).
import { configuredImageProvider, configuredTextProvider } from "./configured";
import { FakeImageProvider, FakeTextProvider } from "./fake";
import { AiNotConfigured, type ImageProvider, type TextProvider } from "./types";

export * from "./types";
export * from "./fake";
export * from "./prompts";
export * from "./retry";

type Env = Record<string, string | undefined>;

export const TEXT_NOT_CONFIGURED = "Chưa cấu hình provider văn bản (tóm tắt) trong Cài đặt.";
export const IMAGE_NOT_CONFIGURED = "Chưa cấu hình provider tạo ảnh trong Cài đặt.";

/** Re-reads the configuration on every call, so a provider saved a moment ago applies at once. */
export function getTextProvider(env: Env = process.env): TextProvider {
  if (env.N2A_PROVIDER === "fake") return new FakeTextProvider();
  const p = configuredTextProvider(env);
  if (!p) throw new AiNotConfigured(TEXT_NOT_CONFIGURED);
  return p;
}

export function getImageProvider(env: Env = process.env): ImageProvider {
  if (env.N2A_PROVIDER === "fake") return new FakeImageProvider();
  const p = configuredImageProvider(env);
  if (!p) throw new AiNotConfigured(IMAGE_NOT_CONFIGURED);
  return p;
}
