// THE seam to the user's configured AI providers: the only place that will read config.json for them.
// Until the custom-provider settings exist (spec 2026-12-03-provider-custom) nothing is configured, so both return
// null and the getters in index.ts throw AiNotConfigured. Wiring the real providers means replacing these two bodies.
import type { ImageProvider, TextProvider } from "./types";

type Env = Record<string, string | undefined>;

/** The text provider the user chose in Settings, or null when none is configured. */
export function configuredTextProvider(_env: Env): TextProvider | null {
  return null;
}

/** The image provider the user chose in Settings, or null when none is configured. */
export function configuredImageProvider(_env: Env): ImageProvider | null {
  return null;
}
