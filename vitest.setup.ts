// Runs before every test file. Keeps tests away from the developer's real config (providers, keys, chosen library):
// a test that forgets to pass `env` would otherwise read or overwrite ~/.config/n2a/config.json (review 2026-12-04, TU-01).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const home = mkdtempSync(join(tmpdir(), "n2a-test-home-"));
process.env.HOME = home; // POSIX: os.homedir()
process.env.USERPROFILE = home; // Windows: os.homedir()
process.env.APPDATA = join(home, "AppData", "Roaming");
process.env.XDG_CONFIG_HOME = join(home, ".config");
process.env.N2A_CONFIG_DIR = join(home, "n2a-config");
delete process.env.N2A_LIBRARY;
delete process.env.N2A_PROVIDER;

afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
