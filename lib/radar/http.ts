// HTTP for the radar: a generic user agent (no project or person named), timeouts, robots.txt.
export const RADAR_UA = "Mozilla/5.0 (compatible; RadarBot/1.0)";

export async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Accept: "application/json", "User-Agent": RADAR_UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} : HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": RADAR_UA }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} : HTTP ${res.status}`);
  return res.text();
}

/** Rules of robots.txt that apply to `*` (we announce no other name). Pure, tested. */
export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const line of robots.split(/\r?\n/)) {
    const l = line.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (cur && (key === "allow" || key === "disallow")) {
      lastWasAgent = false;
      if (val || key === "allow") cur.rules.push({ allow: key === "allow", path: val });
    } else {
      lastWasAgent = false;
    }
  }
  const star = groups.filter((g) => g.agents.includes("*"));
  const rules = star.flatMap((g) => g.rules).filter((r) => r.path && path.startsWith(r.path.replace(/\*.*$/, "")));
  if (!rules.length) return true;
  const best = rules.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return best.allow;
}

const robotsCache = new Map<string, { at: number; text: string | null }>();

/** Whether robots.txt lets a generic crawler read this URL (unreachable robots.txt → allowed, as is customary; 4xx → allowed; 5xx → refused). */
export async function allowedByRobots(url: string): Promise<boolean> {
  const u = new URL(url);
  const cached = robotsCache.get(u.origin);
  let text = cached && Date.now() - cached.at < 86_400_000 ? cached.text : undefined;
  if (text === undefined) {
    try {
      const res = await fetch(`${u.origin}/robots.txt`, { headers: { "User-Agent": RADAR_UA }, signal: AbortSignal.timeout(10_000) });
      text = res.status >= 500 ? "User-agent: *\nDisallow: /" : res.ok ? await res.text() : "";
    } catch {
      text = "";
    }
    robotsCache.set(u.origin, { at: Date.now(), text });
  }
  return robotsAllows(text ?? "", u.pathname + u.search);
}
