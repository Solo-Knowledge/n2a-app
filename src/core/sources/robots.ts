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
      if (!path.startsWith(r.path)) continue;
      if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
    }
    return best ? best.allow : true;
  };
}
