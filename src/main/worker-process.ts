// Runs inside an Electron utilityProcess: takes the worker lock and works the queue (spec 3.1).
// Parent → worker: { type: "start", library, provider? } (a provider name plays every provider: tests only) and { type: "stop" }. Worker → parent: { type: "event" | "error" | "exit" }.
import { findFont } from "./font";
import { openLibrary, runQueue } from "../core/library/index";
import { resolveFfmpeg } from "../core/media/ffmpeg";
import { classifyWorkerError } from "./worker-exit";
import { getProvider } from "../core/providers/index";

type Port = { postMessage(m: unknown): void; on(ev: "message", fn: (e: { data: any }) => void): void };
const port = (process as unknown as { parentPort: Port }).parentPort;
const ac = new AbortController();

port.on("message", async ({ data }) => {
  if (data?.type === "stop") return ac.abort();
  if (data?.type !== "start") return;
  try {
    const lib = openLibrary(String(data.library), { tools: resolveFfmpeg, fontPath: findFont(), processName: "app" });
    try {
      await runQueue(lib, {
        // No name: each chapter uses the provider of its story, built from the keys in config.json.
        ...(data.provider ? { provider: getProvider(String(data.provider)) } : {}),
        tools: await resolveFfmpeg(),
        signal: ac.signal,
        processName: "app",
        onEvent: (event) => port.postMessage({ type: "event", event }),
      });
    } finally {
      lib.close();
    }
  } catch (e) {
    // Another process got the lock first: leave quietly, the controller tries again later and nothing counts as a failure.
    if (classifyWorkerError(e) === "busy") {
      port.postMessage({ type: "exit" });
      process.exit(0);
    }
    return fail(e);
  }
  port.postMessage({ type: "exit" });
  process.exit(0);
});

// A failure the controller counts: report it, then leave with a non-zero code.
// The exit waits a moment so the message reaches the parent first.
function fail(e: unknown): void {
  port.postMessage({ type: "error", message: String((e as Error)?.message ?? e), stack: (e as Error)?.stack });
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 300);
}
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
