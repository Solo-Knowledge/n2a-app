import type { LimitField } from "./limits";

/** What to tell the user after a block (computed in Task 4). */
export type Suggestion =
  | { kind: "set"; field: LimitField; value: number; wholeSource: boolean }
  | { kind: "keep"; reason: "refused" | "few-calls" | "shared-ip" | "lowest" };
