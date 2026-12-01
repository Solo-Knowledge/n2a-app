// Registers the built-in providers. Import providers through this module so they are always registered.
import {
  createProvider,
  providerMeta,
  registeredNames,
  registerProvider,
  type ProviderSettings,
  type TTSProvider,
} from "./base";
import { AzureProvider } from "./azure";
import { readProviderSettings } from "./config";
import { EdgeProvider } from "./edge";
import { FakeProvider } from "./fake";
import { GoogleProvider } from "./google";
import { OpenAIProvider } from "./openai";

type Env = Record<string, string | undefined>;

registerProvider({ name: "edge", label: "Edge", free: true, removable: false, fields: [] }, () => new EdgeProvider());
// N2A_FAKE_DELAY_MS lets the end-to-end Ctrl+C test (scripts/e2e-interrupt.mjs) run a slow, interruptible conversion.
registerProvider(
  { name: "fake", label: "Fake", free: true, removable: false, fields: [], hidden: true },
  () => new FakeProvider({ delayMs: Number(process.env.N2A_FAKE_DELAY_MS) || 0 }),
);

registerProvider(
  {
    name: "azure",
    label: "Azure AI Speech",
    free: false,
    removable: true,
    fields: [
      { id: "key", label: "Key", secret: true },
      { id: "region", label: "Vùng (region)", secret: false },
    ],
  },
  (cfg) => new AzureProvider({ key: cfg.key!, region: cfg.region! }),
);

registerProvider(
  {
    name: "google",
    label: "Google Cloud TTS",
    free: false,
    removable: true,
    fields: [{ id: "apiKey", label: "API key", secret: true }],
  },
  (cfg) => new GoogleProvider({ apiKey: cfg.apiKey! }),
);

registerProvider(
  {
    name: "openai",
    label: "OpenAI TTS",
    free: false,
    removable: true,
    fields: [{ id: "apiKey", label: "API key", secret: true }],
  },
  (cfg) => new OpenAIProvider({ apiKey: cfg.apiKey! }),
);

export function providerNames(): string[] {
  return registeredNames();
}

/** `N2A_PROVIDER` (tests) makes one provider stand in for every other; it wins when it differs from `name`. */
function effectiveName(name: string, env: Env): string {
  const o = env.N2A_PROVIDER;
  return o && o !== name ? o : name;
}

/** The provider `name`, built from the settings saved in config.json. Throws `ProviderNotConfigured` when they are missing. */
export function getProvider(name: string, env: Env = process.env): TTSProvider {
  const target = effectiveName(name, env);
  const needsConfig = providerMeta(target).fields.length > 0;
  return createProvider(target, needsConfig ? (readProviderSettings(target, env) ?? {}) : {});
}

/** Like `getProvider`, but from settings the user has typed and not saved yet. */
export function providerFromSettings(name: string, cfg: ProviderSettings, env: Env = process.env): TTSProvider {
  const target = effectiveName(name, env);
  return target === name ? createProvider(name, cfg) : getProvider(name, env);
}

/** Proves the provider's settings work: its own `testConnection`, else a voice list. */
export async function testProvider(p: TTSProvider, signal?: AbortSignal): Promise<void> {
  if (p.testConnection) await p.testConnection(signal);
  else await p.listVoices("vi");
}
