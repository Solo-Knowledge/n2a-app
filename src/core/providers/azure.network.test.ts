// Calls the real Azure AI Speech service. Needs N2A_AZURE_KEY and N2A_AZURE_REGION; skipped without them.
// Run with `npm run test:network`.
import { describe } from "vitest";
import { AzureProvider } from "./azure";
import { providerContract } from "./contract";

const key = process.env.N2A_AZURE_KEY;
const region = process.env.N2A_AZURE_REGION;

describe.skipIf(!key || !region)("azure (real service)", () => {
  providerContract("azure", () => new AzureProvider({ key: key!, region: region! }), "vi-VN-HoaiMyNeural");
});
