// How the background process reports why it stopped. Free of Electron so it can be tested.
import { Busy } from "../core/library/index";

/**
 * "busy": another process (the CLI) took the worker lock between the controller's check and our start. That is a normal
 * handover, not a failure: it must not count towards the "loi-worker" pause. Anything else is a real failure.
 */
export function classifyWorkerError(e: unknown): "busy" | "error" {
  return e instanceof Busy ? "busy" : "error";
}
