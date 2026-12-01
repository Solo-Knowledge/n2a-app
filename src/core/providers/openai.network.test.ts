// Calls the real OpenAI TTS service. Needs N2A_OPENAI_KEY; skipped without it.
// Run with `npm run test:network`.
import { describe } from "vitest";
import { providerContract } from "./contract";
import { OpenAIProvider } from "./openai";

const key = process.env.N2A_OPENAI_KEY;

describe.skipIf(!key)("openai (real service)", () => {
  providerContract("openai", () => new OpenAIProvider({ apiKey: key! }), "gpt-4o-mini-tts/nova");
});
