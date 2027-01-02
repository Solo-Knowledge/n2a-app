import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readCloseToTray, saveCloseToTray } from "./general";

let dir: string;
let env: { N2A_CONFIG_DIR: string };
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "n2a-general-"));
  env = { N2A_CONFIG_DIR: join(dir, "cfg") };
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test("closeToTray is on by default, and saving it keeps the other keys", async () => {
  expect(readCloseToTray(env)).toBe(true);
  await mkdir(env.N2A_CONFIG_DIR);
  const file = join(env.N2A_CONFIG_DIR, "config.json");
  await writeFile(file, '{"library":"/x"}');
  await saveCloseToTray(false, env);
  expect(readCloseToTray(env)).toBe(false);
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ library: "/x", closeToTray: false });
  await saveCloseToTray(true, env);
  expect(readCloseToTray(env)).toBe(true);
});

test("a broken config file reads as on and is never overwritten", async () => {
  await mkdir(env.N2A_CONFIG_DIR);
  const file = join(env.N2A_CONFIG_DIR, "config.json");
  await writeFile(file, '{"closeToTray": false');
  expect(readCloseToTray(env)).toBe(true);
  await expect(saveCloseToTray(false, env)).rejects.toThrow("không đọc được");
  expect(await readFile(file, "utf8")).toBe('{"closeToTray": false');
});
