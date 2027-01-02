import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { configFile } from "../user-config";
import { removeCustomProvider } from "./config";
import { readTtsLimit, saveTtsLimit, ttsLimitIsDefault } from "./limits-config";

const cfgEnv = () => ({ N2A_CONFIG_DIR: mkdtempSync(join(tmpdir(), "n2a-tl-")) });
const write = (env: { N2A_CONFIG_DIR: string }, v: unknown) => writeFileSync(configFile(env), JSON.stringify(v), "utf8");
const fileOf = (env: { N2A_CONFIG_DIR: string }) => JSON.parse(readFileSync(configFile(env), "utf8"));
const D = { parallel: 2, perSecond: null, perMinute: null, perHour: null };

test("no entry: the default, for edge and for a custom provider", () => {
  const env = cfgEnv();
  expect(readTtsLimit("edge", env)).toEqual(D);
  expect(readTtsLimit("c-ab12cd", env)).toEqual(D);
  expect(ttsLimitIsDefault("edge", env)).toBe(true);
});

test("a bad field falls back alone, the good ones stay", () => {
  const env = cfgEnv();
  write(env, { ttsLimits: { edge: { parallel: 9, perSecond: 1.5, perMinute: 40, perHour: "x" } } });
  expect(readTtsLimit("edge", env)).toEqual({ ...D, perMinute: 40 });
});

test.each([[[1]], ["x"], [{ edge: 3 }]])("a broken ttsLimits %j gives the default", (bad) => {
  const env = cfgEnv();
  write(env, { ttsLimits: bad });
  expect(readTtsLimit("edge", env)).toEqual(D);
});

test("a patch keeps the other fields; only what differs from the default is stored", async () => {
  const env = cfgEnv();
  write(env, { library: "/x" });
  await saveTtsLimit("edge", { parallel: 4 }, env);
  await saveTtsLimit("edge", { perMinute: 40 }, env);
  expect(fileOf(env)).toEqual({ library: "/x", ttsLimits: { edge: { parallel: 4, perMinute: 40 } } });
  expect(ttsLimitIsDefault("edge", env)).toBe(false);
  await saveTtsLimit("edge", { parallel: 2, perMinute: null }, env);
  expect(fileOf(env)).toEqual({ library: "/x" });
});

test("null removes only that provider's entry", async () => {
  const env = cfgEnv();
  write(env, { ttsLimits: { edge: { parallel: 3 }, "c-ab12cd": { parallel: 32 } } });
  await saveTtsLimit("edge", null, env);
  expect(fileOf(env)).toEqual({ ttsLimits: { "c-ab12cd": { parallel: 32 } } });
});

test("out of range is refused and nothing is written", async () => {
  const env = cfgEnv();
  await expect(saveTtsLimit("edge", { parallel: 9 }, env)).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 8.");
  await expect(saveTtsLimit("c-ab12cd", { parallel: 33 }, env)).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 32.");
  await expect(saveTtsLimit("edge", { perSecond: 0 }, env)).rejects.toThrow("Giới hạn lượt/giây phải là số nguyên từ 1 đến 100.");
  await expect(saveTtsLimit("edge", { perMinute: 6001 }, env)).rejects.toThrow("Giới hạn lượt/phút phải là số nguyên từ 1 đến 6.000.");
  await expect(saveTtsLimit("edge", { perHour: 1.5 }, env)).rejects.toThrow("Giới hạn lượt/giờ phải là số nguyên từ 1 đến 360.000.");
  expect(existsSync(configFile(env))).toBe(false);
});

test("removing a provider removes its limits in the same write", async () => {
  const env = cfgEnv();
  write(env, {
    providers: { "c-ab12cd": { kind: "tts", baseUrl: "http://127.0.0.1:1/v1", model: "m", voices: ["a"] } },
    pauses: { "c-ab12cd": null, edge: { sentence: 200, paragraph: 300, scene: 400 } },
    ttsLimits: { "c-ab12cd": { parallel: 5 }, edge: { parallel: 3 } },
  });
  await removeCustomProvider("c-ab12cd", env);
  const f = fileOf(env);
  expect(Object.keys(f.pauses)).toEqual(["edge"]);
  expect(Object.keys(f.ttsLimits)).toEqual(["edge"]);
});
