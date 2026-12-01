// Calls the real Google Cloud TTS service. Needs N2A_GOOGLE_KEY; skipped without it.
// Run with `npm run test:network`.
import { describe } from "vitest";
import { providerContract } from "./contract";
import { GoogleProvider } from "./google";

const key = process.env.N2A_GOOGLE_KEY;

describe.skipIf(!key)("google (real service)", () => {
  providerContract("google", () => new GoogleProvider({ apiKey: key! }), "vi-VN-Standard-A");
});
