// Registers the built-in providers. Import providers through this module so they are always registered.
import { createProvider, registeredNames, registerProvider, type TTSProvider } from "./base";
import { EdgeProvider } from "./edge";
import { FakeProvider } from "./fake";

registerProvider("edge", () => new EdgeProvider());
// N2A_FAKE_DELAY_MS lets the end-to-end Ctrl+C test (scripts/e2e-interrupt.mjs) run a slow, interruptible conversion.
registerProvider("fake", () => new FakeProvider({ delayMs: Number(process.env.N2A_FAKE_DELAY_MS) || 0 }));

export function providerNames(): string[] {
  return registeredNames();
}

export function getProvider(name: string): TTSProvider {
  return createProvider(name);
}
