// The sources n2a ships with. Spec phase 6a.
import { InputError } from "../text/loader";
import type { Source } from "./types";
import { makeWebnovelVn } from "./webnovel-vn";

type Env = Record<string, string | undefined>;

/** A test/e2e base address is honoured only when N2A_E2E=1; a user's build never sets it. */
export function builtinSources(env: Env = process.env): Source[] {
  const base = env.N2A_E2E === "1" ? env.N2A_SOURCE_BASE_WEBNOVEL_VN : undefined;
  return [makeWebnovelVn(base || undefined)];
}

export function sourceById(id: string, env: Env = process.env): Source {
  const s = builtinSources(env).find((x) => x.id === id);
  if (!s) throw new InputError(`Không có nguồn truyện "${id}".`);
  return s;
}
