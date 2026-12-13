// Child process of multiprocess.test.ts: opens a library like a second n2a process would.
// argv: <mode> <libraryPath>. Prints one JSON line; exit 0 on success, 1 with { error } on failure.
import { openLibrary } from "./library";

async function main(): Promise<void> {
  const [mode, path] = process.argv.slice(2);
  const lib = openLibrary(path!, { processName: "other" });
  try {
    if (mode === "sweep") {
      const r = await lib.sweepWork();
      process.stdout.write(`${JSON.stringify({ removed: r.removed, freedBytes: r.freedBytes })}\n`);
    } else {
      process.stdout.write(`${JSON.stringify({ ok: true })}\n`);
    }
  } finally {
    lib.close();
  }
}

main().catch((e) => {
  process.stdout.write(`${JSON.stringify({ error: (e as Error).message })}\n`);
  process.exit(1);
});
