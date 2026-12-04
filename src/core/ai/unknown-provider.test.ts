import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { UnknownProviderError } from "../providers/base";
import { saveCustomProvider } from "../providers/config";
import { AiNotConfigured, getImageProvider, getTextProvider, IMAGE_NOT_CONFIGURED, TEXT_NOT_CONFIGURED } from "./index";

// The provider was picked from config.json, then vanished before it was built: that is "not configured", not a crash.
vi.mock("../providers/index", async (orig) => ({
  ...(await orig<typeof import("../providers/index")>()),
  getTextGenerator: () => {
    throw new UnknownProviderError("gone");
  },
  getImageGenerator: () => {
    throw new UnknownProviderError("gone");
  },
}));

test("an UnknownProviderError while building becomes AiNotConfigured", async () => {
  const env = { N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-unk-")) };
  await saveCustomProvider({ id: "c-aaaaaa", kind: "text", label: "T", baseUrl: "http://localhost:1/v1", apiKey: "", model: "m", extra: {} }, env);
  await saveCustomProvider({ id: "c-bbbbbb", kind: "image", label: "I", baseUrl: "http://localhost:1/v1", apiKey: "", model: "m", extra: {} }, env);
  expect(() => getTextProvider(env)).toThrow(AiNotConfigured);
  expect(() => getTextProvider(env)).toThrow(TEXT_NOT_CONFIGURED);
  expect(() => getImageProvider(env)).toThrow(AiNotConfigured);
  expect(() => getImageProvider(env)).toThrow(IMAGE_NOT_CONFIGURED);
});
