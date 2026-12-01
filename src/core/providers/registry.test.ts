import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  PermanentProviderError,
  ProviderNotConfigured,
  providerMeta,
  providerMetas,
  registerProvider,
  UnknownProviderError,
} from "./base";
import { readProviderSettings, writeProviderSettings } from "./config";
import { configFile, UserConfigError } from "../user-config";
import { FakeProvider } from "./fake";
import { getProvider, providerFromSettings, testProvider } from "./index";

const cfgEnv = (extra: Record<string, string> = {}) => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-reg-")), ...extra });

// A provider that needs a key, standing in for the real ones until they are registered.
registerProvider(
  {
    name: "test-keyed",
    label: "Google Cloud TTS",
    free: false,
    removable: true,
    hidden: true,
    fields: [{ id: "apiKey", label: "API key", secret: true }],
  },
  (cfg) => Object.assign(new FakeProvider(), { gotKey: cfg.apiKey }),
);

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

test("providerMetas starts with Edge, which cannot be removed and needs no config", () => {
  const metas = providerMetas();
  expect(metas[0]).toMatchObject({ name: "edge", removable: false, fields: [] });
  expect(metas.map((m) => m.name)).not.toContain("fake");
  expect(metas.map((m) => m.name)).not.toContain("test-keyed");
});

test("providerMetas lists edge, azure, google, openai in that order", () => {
  expect(providerMetas().map((m) => m.name)).toEqual(["edge", "azure", "google", "openai"]);
  expect(providerMetas().map((m) => [m.label, m.free, m.removable, m.fields.map((f) => [f.id, f.secret])])).toEqual([
    ["Edge", true, false, []],
    [
      "Azure AI Speech",
      false,
      true,
      [
        ["key", true],
        ["region", false],
      ],
    ],
    ["Google Cloud TTS", false, true, [["apiKey", true]]],
    ["OpenAI TTS", false, true, [["apiKey", true]]],
  ]);
});

test("each paid provider without config throws its standard Vietnamese message", () => {
  const env = cfgEnv();
  expect(() => getProvider("google", env)).toThrow(/Chưa cấu hình provider Google Cloud TTS\. Vào Cài đặt › Provider để nhập key\./);
  expect(() => getProvider("azure", env)).toThrow(/Chưa cấu hình provider Azure AI Speech\./);
  expect(() => getProvider("openai", env)).toThrow(/Chưa cấu hình provider OpenAI TTS\./);
});

test("N2A_PROVIDER=fake makes a paid provider usable without config", () => {
  expect(getProvider("google", cfgEnv({ N2A_PROVIDER: "fake" })).name).toBe("fake");
});

test("a saved key builds the real provider", async () => {
  const env = cfgEnv();
  await writeProviderSettings("google", { apiKey: "k" }, env);
  await writeProviderSettings("azure", { key: "k", region: "eastus" }, env);
  await writeProviderSettings("openai", { apiKey: "k" }, env);
  expect(["google", "azure", "openai"].map((n) => getProvider(n, env).name)).toEqual(["google", "azure", "openai"]);
});

test("providerMeta of an unknown name throws UnknownProviderError", () => {
  expect(() => providerMeta("nope")).toThrow(UnknownProviderError);
  expect(providerMeta("fake")).toMatchObject({ name: "fake", hidden: true });
});

test("a provider with missing fields throws ProviderNotConfigured with the standard message", () => {
  const env = cfgEnv();
  expect(() => getProvider("test-keyed", env)).toThrow(ProviderNotConfigured);
  expect(() => getProvider("test-keyed", env)).toThrow(/Chưa cấu hình provider Google Cloud TTS\. Vào Cài đặt › Provider để nhập key\./);
  expect(new ProviderNotConfigured("x")).toBeInstanceOf(PermanentProviderError);
});

test("an empty field counts as missing", async () => {
  const env = cfgEnv();
  await writeProviderSettings("test-keyed", { apiKey: "  " }, env);
  expect(() => getProvider("test-keyed", env)).toThrow(ProviderNotConfigured);
});

test("getProvider builds the provider from the saved settings", async () => {
  const env = cfgEnv();
  await writeProviderSettings("test-keyed", { apiKey: "k1" }, env);
  expect((getProvider("test-keyed", env) as unknown as { gotKey: string }).gotKey).toBe("k1");
});

test("N2A_PROVIDER=fake stands in for every provider", () => {
  const env = cfgEnv({ N2A_PROVIDER: "fake" });
  expect(getProvider("test-keyed", env).name).toBe("fake");
  expect(getProvider("edge", env).name).toBe("fake");
  expect(providerFromSettings("test-keyed", {}, env).name).toBe("fake");
});

test("getProvider('edge') needs no configuration", () => {
  expect(getProvider("edge", cfgEnv()).name).toBe("edge");
});

test("providerFromSettings uses an unsaved draft and still checks its fields", () => {
  const env = cfgEnv();
  expect((providerFromSettings("test-keyed", { apiKey: "draft" }, env) as unknown as { gotKey: string }).gotKey).toBe("draft");
  expect(() => providerFromSettings("test-keyed", {}, env)).toThrow(ProviderNotConfigured);
});

test("testProvider calls testConnection when there is one, else listVoices('vi')", async () => {
  const calls: string[] = [];
  const base = new FakeProvider();
  await testProvider({
    ...base,
    name: "a",
    maxChunkChars: 1,
    synthesize: base.synthesize.bind(base),
    listVoices: async () => {
      calls.push("list");
      return [];
    },
    testConnection: async () => {
      calls.push("test");
    },
  });
  await testProvider({
    name: "b",
    maxChunkChars: 1,
    synthesize: base.synthesize.bind(base),
    listVoices: async (lang) => {
      calls.push(`list:${lang}`);
      return [];
    },
  });
  expect(calls).toEqual(["test", "list:vi"]);
});

test("writeProviderSettings merges, and null removes the entry", async () => {
  const env = cfgEnv();
  await writeProviderSettings("google", { apiKey: "k" }, env);
  await writeProviderSettings("azure", { key: "a", region: "r" }, env);
  expect(readProviderSettings("google", env)).toEqual({ apiKey: "k" });
  await writeProviderSettings("google", null, env);
  expect(readProviderSettings("google", env)).toBeNull();
  expect(readProviderSettings("azure", env)).toEqual({ key: "a", region: "r" });
});

test("saving a key into a config.json that cannot be parsed is refused and the other keys survive", async () => {
  const env = cfgEnv();
  const broken = '{"providers":{"azure":{"key":"A","region":"r"}},}';
  writeFileSync(configFile(env), broken);
  await expect(writeProviderSettings("google", { apiKey: "k" }, env)).rejects.toBeInstanceOf(UserConfigError);
  expect(readFileSync(configFile(env), "utf8")).toBe(broken);
});
