import { run } from "./main";

// First Ctrl+C: stop cleanly (abort provider calls, kill ffmpeg, exit 130). Second: exit at once.
const controller = new AbortController();
process.on("SIGINT", () => {
  if (controller.signal.aborted) process.exit(130);
  controller.abort();
});

process.exitCode = await run(
  process.argv.slice(2),
  { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) },
  { signal: controller.signal },
);
