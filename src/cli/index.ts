import { dirname, join } from "node:path";
import { resolveFfmpeg } from "../core/media/ffmpeg";
import { findFont } from "./font";
import { run } from "./main";

// First Ctrl+C: stop cleanly (abort provider calls, kill ffmpeg, exit 130). Second: exit at once.
const controller = new AbortController();
process.on("SIGINT", () => {
  if (controller.signal.aborted) process.exit(130);
  controller.abort();
});

// Installed app: cli.js sits in <resources>, tools in <resources>\tools (not in a Node SEA, where argv[1] is a user argument).
const toolsDir = process.versions.electron && process.argv[1] ? join(dirname(process.argv[1]), "tools") : undefined;

// No top-level await: the standalone .exe (Node SEA) is bundled as CommonJS.
void run(
  process.argv.slice(2),
  { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) },
  // ffmpeg.exe/ffprobe.exe next to n2a.exe (zip) or in <resources>\tools (installer) are found without any environment variable.
  { signal: controller.signal, fontPath: findFont(), tools: () => resolveFfmpeg({ exeDir: dirname(process.execPath), toolsDir }) },
).then((code) => {
  process.exitCode = code;
});
