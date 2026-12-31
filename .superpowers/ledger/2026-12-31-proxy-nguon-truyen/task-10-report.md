# Task 10 report
Added src/core/proxy/modes.ts (pure pickLine/nextLine) and proxySettings/setProxySettings (top-level `proxy` key of config.json) in src/core/sources/config.ts. Tests: modes.test.ts, config.test.ts.
TDD: tests written first; run failed (module './modes' missing, proxySettings not a function); then green. Full npm test (1730 pass) + typecheck OK.
Notes: modes.ts imports only the ProxyMode type from config.ts. `fixed` is a line id; values containing "@" are rejected on write and ignored on read. Fixed mode + unchecked line returns `check`. perRequest with ok-but-limited lines and unchecked ones returns `wait`.
