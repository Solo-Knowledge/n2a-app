// Entry point of core/ai: picks the text/image provider. N2A_PROVIDER=fake plays both (tests, e2e) and is checked
// before any configuration is read.
import { UnknownProviderError } from "../providers/base";
import { type AiSlot, pickAiProvider } from "../providers/config";
import { getImageGenerator, getTextGenerator } from "../providers/index";
import { FakeImageProvider, FakeTextProvider } from "./fake";
import { GatewayImageProvider, GatewayTextProvider } from "./gateway";
import { AiNotConfigured, type ImageProvider, type TextProvider } from "./types";

export * from "./types";
export * from "./fake";
export * from "./prompts";
export * from "./proposals";
export * from "./retry";
export * from "./gateway";

type Env = Record<string, string | undefined>;

export const TEXT_NOT_CONFIGURED = "Chưa cấu hình provider văn bản trong Cài đặt.";
export const IMAGE_NOT_CONFIGURED = "Chưa cấu hình provider tạo ảnh trong Cài đặt.";

export const IMAGE_CHOOSE_ONE =
  'Có nhiều provider tạo ảnh. Vào Cài đặt › Provider tạo ảnh và bấm "Dùng cho ảnh bìa" ở một provider.';
export const TEXT_CHOOSE_ONE =
  'Có nhiều provider văn bản. Vào Cài đặt › Provider văn bản và bấm "Dùng cho văn bản" ở một provider.';

// ---- THE seam to the user's configured providers (spec 2026-12-03-noi-anh-bia-provider-custom) ----
// The only place that reads config.json for AI providers: the `ai` choice, else the only provider of the kind
// (pickAiProvider). A provider that vanished between the pick and the build is "not configured" too: the library's
// aiCall only turns ProviderError into ProcessingError, and UnknownProviderError is not one.

function pick(slot: AiSlot, env: Env, none: string, many: string): string {
  const p = pickAiProvider(slot, env);
  if (p.id === null) throw new AiNotConfigured(p.reason === "many" ? many : none);
  return p.id;
}

function notConfiguredOnUnknown<T>(build: () => T, message: string): T {
  try {
    return build();
  } catch (e) {
    if (e instanceof UnknownProviderError) throw new AiNotConfigured(message);
    throw e;
  }
}

/** The text provider chosen in Settings; AiNotConfigured when there is none. */
function resolveText(env: Env): TextProvider {
  const id = pick("summaryText", env, TEXT_NOT_CONFIGURED, TEXT_CHOOSE_ONE);
  return notConfiguredOnUnknown(() => new GatewayTextProvider(getTextGenerator(id, env)), TEXT_NOT_CONFIGURED);
}

/** The image provider chosen in Settings; AiNotConfigured when there is none. */
function resolveImage(env: Env): ImageProvider {
  const id = pick("coverImage", env, IMAGE_NOT_CONFIGURED, IMAGE_CHOOSE_ONE);
  return notConfiguredOnUnknown(() => new GatewayImageProvider(getImageGenerator(id, env)), IMAGE_NOT_CONFIGURED);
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
