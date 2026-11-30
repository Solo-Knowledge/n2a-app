// Registers the built-in providers. Import providers through this module so they are always registered.
import { createProvider, registeredNames, registerProvider, type TTSProvider } from "./base";
import { FakeProvider } from "./fake";

registerProvider("fake", () => new FakeProvider());

export function providerNames(): string[] {
  return registeredNames();
}

export function getProvider(name: string): TTSProvider {
  return createProvider(name);
}
