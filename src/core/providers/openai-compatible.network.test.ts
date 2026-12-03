// Calls a real OpenAI-compatible gateway. Needs N2A_OAI_BASE_URL (e.g. http://localhost:20128/v1); N2A_OAI_KEY,
// N2A_OAI_MODEL and N2A_OAI_VOICE are optional (no voice = the model's default). Skipped without the URL.
// Run with `npm run test:network`.
import { describe } from "vitest";
import { providerContract } from "./contract";
import { OpenAICompatibleTTS } from "./openai-compatible";

const baseUrl = process.env.N2A_OAI_BASE_URL;
const voice = process.env.N2A_OAI_VOICE;

describe.skipIf(!baseUrl)("openai-compatible (real gateway)", () => {
  providerContract(
    "openai-compatible",
    () =>
      new OpenAICompatibleTTS({
        id: "c-net000",
        kind: "tts",
        label: "Gateway",
        baseUrl: baseUrl!,
        apiKey: process.env.N2A_OAI_KEY ?? "",
        model: process.env.N2A_OAI_MODEL ?? "",
        extra: {},
        voices: voice ? [voice] : [],
        maxChunkChars: 4000,
      }),
    voice || "*",
  );
});
