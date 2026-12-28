// Minimal robots.txt reader: the group naming our agent, else `*`; longest matching rule wins, Allow on a tie.

type Rule = { allow: boolean; path: string };

export function parseRobots(text: string, agent: string): (path: string) => boolean {
  const want = agent.toLowerCase();
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let cur: { agents: string[]; rules: Rule[] } | undefined;
  let inAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (key === "user-agent") {
      if (!cur || !inAgents) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      inAgents = true;
    } else if (key === "allow" || key === "disallow") {
      inAgents = false;
      if (cur && value) cur.rules.push({ allow: key === "allow", path: value });
    } else inAgents = false;
  }
  const named = groups.filter((g) => g.agents.includes(want));
  const chosen = named.length ? named : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  return (path) => {
    let best: Rule | undefined;
    for (const r of rules) {
      if (!matches(r.path, path)) continue;
      if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
    }
    return best ? best.allow : true;
  };
}

/**
 * Rule match: the rule is a prefix of the path, where `*` is any run of characters and a trailing `$` pins the end.
 * Done by splitting on `*` and scanning with indexOf, never by building a RegExp from the site's text.
 */
function matches(rule: string, path: string): boolean {
  const anchored = rule.endsWith("$");
  const parts = (anchored ? rule.slice(0, -1) : rule).split("*");
  const first = parts[0]!;
  if (!path.startsWith(first)) return false;
  let at = first.length;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]!;
    const last = i === parts.length - 1;
    if (last && anchored) {
      // the final piece must sit exactly at the end of the path, after what has been consumed
      return path.length - part.length >= at && path.endsWith(part);
    }
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return anchored ? at === path.length : true;
}
