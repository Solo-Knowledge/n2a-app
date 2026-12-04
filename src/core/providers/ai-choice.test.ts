// The text kind and the `ai` key of config.json: which provider the AI features use (spec 2026-12-03-noi-anh-bia-provider-custom).
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { InputError } from "../text/loader";
import { configFile } from "../user-config";
import {
  type CustomImageConfig,
  type CustomTextConfig,
  pickAiProvider,
  readAiChoice,
  readCustomProvider,
  readCustomProviders,
  removeCustomProvider,
  saveCustomProvider,
  setAiChoice,
  validateCustomProvider,
} from "./config";

const cfgEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-ai-")) });
const image = (id: string, o: Partial<CustomImageConfig> = {}): CustomImageConfig => ({
  id, kind: "image", label: `Ảnh ${id}`, baseUrl: "http://127.0.0.1:1/v1", apiKey: "", model: "m", extra: {}, ...o,
});
const text = (id: string, o: Partial<CustomTextConfig> = {}): CustomTextConfig => ({
  id, kind: "text", label: `Chat ${id}`, baseUrl: "http://127.0.0.1:1/v1", apiKey: "k", model: "gpt", extra: {}, ...o,
});
const fileOf = (env: { N2A_CONFIG_DIR: string }) => JSON.parse(readFileSync(configFile(env), "utf8"));

test("a text provider is saved, read back and checked like the others", async () => {
  const env = cfgEnv();
  await saveCustomProvider(text("c-text01", { extra: { temperature: 0.2 } }), env);
  expect(readCustomProvider("c-text01", env)).toMatchObject({ kind: "text", model: "gpt", extra: { temperature: 0.2 } });
  expect(readCustomProviders(env, "text").map((p) => p.id)).toEqual(["c-text01"]);
  for (const k of ["model", "messages", "stream"]) {
    expect(() => validateCustomProvider(text("c-x", { extra: { [k]: 1 } }))).toThrow(InputError);
  }
});

test("the ai choice lives in the top-level `ai` key; it is refused for a provider of another kind", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-img001"), env);
  await saveCustomProvider(text("c-text01"), env);
  await setAiChoice("coverImage", "c-img001", env);
  await setAiChoice("summaryText", "c-text01", env);
  expect(readAiChoice(env)).toEqual({ coverImage: "c-img001", summaryText: "c-text01" });
  expect(fileOf(env).ai).toEqual({ coverImage: "c-img001", summaryText: "c-text01" });
  await expect(setAiChoice("coverImage", "c-text01", env)).rejects.toThrow(InputError);
  await expect(setAiChoice("summaryText", "c-gone00", env)).rejects.toThrow(InputError);
  // saving a provider keeps the choice
  await saveCustomProvider(image("c-img001", { label: "Đổi tên" }), env);
  expect(readAiChoice(env).coverImage).toBe("c-img001");
});

test("removing the chosen provider drops its choice in the same write, and nothing else", async () => {
  const env = cfgEnv();
  await saveCustomProvider(image("c-img001"), env);
  await saveCustomProvider(image("c-img002"), env);
  await saveCustomProvider(text("c-text01"), env);
  await setAiChoice("coverImage", "c-img001", env);
  await setAiChoice("summaryText", "c-text01", env);
  await removeCustomProvider("c-img001", env);
  const f = fileOf(env);
  expect(f.ai).toEqual({ summaryText: "c-text01" });
  expect(Object.keys(f.providers)).toEqual(["c-img002", "c-text01"]);
});

test("pickAiProvider: the saved choice, else the only provider of the kind, else none or many", async () => {
  const env = cfgEnv();
  expect(pickAiProvider("coverImage", env)).toEqual({ id: null, reason: "none" });
  await saveCustomProvider(image("c-img001"), env);
  expect(pickAiProvider("coverImage", env)).toEqual({ id: "c-img001", reason: null });
  await saveCustomProvider(image("c-img002"), env);
  expect(pickAiProvider("coverImage", env)).toEqual({ id: null, reason: "many" });
  await setAiChoice("coverImage", "c-img002", env);
  expect(pickAiProvider("coverImage", env)).toEqual({ id: "c-img002", reason: null });
  // a stale id falls back to the rule
  await removeCustomProvider("c-img002", env);
  expect(pickAiProvider("coverImage", env)).toEqual({ id: "c-img001", reason: null });
  // the text slot never picks an image provider
  expect(pickAiProvider("summaryText", env)).toEqual({ id: null, reason: "none" });
});

test("a choice written by hand that points at another kind is ignored", () => {
  const env = cfgEnv();
  mkdirSync(env.N2A_CONFIG_DIR, { recursive: true });
  writeFileSync(
    configFile(env),
    JSON.stringify({
      providers: { "c-text01": { kind: "text", label: "T", baseUrl: "http://x", model: "m" }, "c-img001": { kind: "image", label: "I", baseUrl: "http://x" } },
      ai: { coverImage: "c-text01", summaryText: 42 },
    }),
  );
  expect(readAiChoice(env)).toEqual({ coverImage: "c-text01" });
  expect(pickAiProvider("coverImage", env)).toEqual({ id: "c-img001", reason: null });
  expect(pickAiProvider("summaryText", env)).toEqual({ id: "c-text01", reason: null });
});
