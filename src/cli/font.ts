// Finds the bundled font for generated thumbnails by the location of the running bundle, not the working folder.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const FONT_FILE = join("fonts", "DejaVuSans.ttf");

export function findFont(env: Record<string, string | undefined> = process.env): string | undefined {
  const resources = (process as unknown as { resourcesPath?: string }).resourcesPath;
  const candidates = [
    env.N2A_FONT,
    process.argv[1] && join(dirname(process.argv[1]), FONT_FILE),
    join(dirname(process.execPath), FONT_FILE),
    // Installed app: the installer copies fonts to <resources>\fonts (also next to cli.js).
    resources && join(resources, FONT_FILE),
  ];
  return candidates.find((p): p is string => !!p && existsSync(p));
}
