import { expect, test } from "vitest";
import { UnknownProviderError } from "./base";
import { getProvider } from "./index";

test("built-in providers are registered", () => {
  expect(getProvider("fake").name).toBe("fake");
});

test("unknown provider lists the available ones", () => {
  expect(() => getProvider("nope")).toThrow(UnknownProviderError);
  expect(() => getProvider("nope")).toThrow(/Không có provider 'nope'\. Các provider có sẵn: .*fake/);
});

test("N2A_FAKE_DELAY_MS slows the registered fake provider", async () => {
  process.env.N2A_FAKE_DELAY_MS = "60";
  try {
    const t0 = Date.now();
    await getProvider("fake").synthesize("a", { voice: "fake-vi", rate: 1, volume: 1, pitch: 0 });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(50);
  } finally {
    delete process.env.N2A_FAKE_DELAY_MS;
  }
});
