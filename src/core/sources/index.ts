// The sources n2a ships with. Spec phase 6a; truyenhh.com: docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md;
// metruyenchu.com.vn: docs/superpowers/specs/2026-12-30-nguon-metruyenchu-design.md.
import { InputError } from "../text/loader";
import { makeMetruyenchuComVn } from "./metruyenchu-com-vn";
import { makeTruyenhhCom } from "./truyenhh-com";
import type { Source } from "./types";
import { makeWebnovelVn } from "./webnovel-vn";

type Env = Record<string, string | undefined>;

/** Each source with the env variable that points it at a test server, in display order. */
const SOURCES: { baseVar: string; make: (base?: string) => Source }[] = [
  { baseVar: "N2A_SOURCE_BASE_WEBNOVEL_VN", make: makeWebnovelVn },
  { baseVar: "N2A_SOURCE_BASE_TRUYENHH_COM", make: makeTruyenhhCom },
  { baseVar: "N2A_SOURCE_BASE_METRUYENCHU_COM_VN", make: makeMetruyenchuComVn },
];

/**
 * A test/e2e base address is honoured only when N2A_E2E=1; a user's build never sets it. Under N2A_E2E=1 a source
 * without its base address is left out, so an e2e run never calls a real site.
 */
export function builtinSources(env: Env = process.env): Source[] {
  if (env.N2A_E2E !== "1") return SOURCES.map((s) => s.make());
  return SOURCES.flatMap((s) => {
    const base = env[s.baseVar]?.trim();
    return base ? [s.make(base)] : [];
  });
}

export function sourceById(id: string, env: Env = process.env): Source {
  const s = builtinSources(env).find((x) => x.id === id);
  if (!s) throw new InputError(`Không có nguồn truyện "${id}".`);
  return s;
}
