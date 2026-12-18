// Mission grouping (WO-007 §3): postings of the same mission across intermediaries and the end client.
// Pure: the pipeline loads the postings, calls assignMissions() and stores the keys.

const DAY = 86_400_000;
export const MISSION_WINDOW_DAYS = 45;
export const TEXT_SIMILARITY = 0.5;

export type MissionInput = {
  id: string;
  text: string; // title + description
  date: Date;
  department: string | null;
  modules: string[]; // normalised module names
  start: string | null; // YYYY-MM
  projectType: string | null;
  missionKey: string | null; // current key, kept when possible so decisions stay attached
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Word 5-shingles of a text (accents, case and punctuation ignored). */
export function shingles(text: string, k = 5): Set<string> {
  const w = fold(text).replace(/[^a-z0-9/]+/g, " ").trim().split(" ").filter(Boolean);
  const out = new Set<string>();
  if (w.length < k) {
    if (w.length) out.add(w.join(" "));
    return out;
  }
  for (let i = 0; i + k <= w.length; i++) out.add(w.slice(i, i + k).join(" "));
  return out;
}

export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

const monthsApart = (a: string, b: string) => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return Math.abs((ya - yb) * 12 + (ma - mb));
};

/** Same mission by structure: same department, ≥ 2 common modules, same start month (starts are months, so < 31 days apart), same project type. */
export function sameMissionByStructure(a: MissionInput, b: MissionInput): boolean {
  if (!a.department || a.department !== b.department) return false;
  if (!a.projectType || a.projectType === "OTHER" || a.projectType !== b.projectType) return false;
  if (!a.start || !b.start || monthsApart(a.start, b.start) > 0) return false;
  const mb = new Set(b.modules);
  return a.modules.filter((m) => mb.has(m)).length >= 2;
}

/**
 * Groups postings into missions (union of: text Jaccard ≥ 0.5 on 5-shingles, or the structural rule), within
 * 45 days of each other. Returns posting id → mission key. A group keeps an existing key of one of its
 * members (the most common one), else gets "m_<smallest id>"; singletons get a key too.
 */
export function assignMissions(items: MissionInput[]): Map<string, string> {
  const parent = new Map(items.map((i) => [i.id, i.id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  const sh = new Map(items.map((i) => [i.id, shingles(i.text)]));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (Math.abs(a.date.getTime() - b.date.getTime()) > MISSION_WINDOW_DAYS * DAY) continue;
      if (jaccard(sh.get(a.id)!, sh.get(b.id)!) >= TEXT_SIMILARITY || sameMissionByStructure(a, b)) union(a.id, b.id);
    }
  }
  const groups = new Map<string, MissionInput[]>();
  for (const i of items) groups.set(find(i.id), [...(groups.get(find(i.id)) ?? []), i]);
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const [root, members] of groups) {
    const counts = new Map<string, number>();
    for (const m of members) if (m.missionKey) counts.set(m.missionKey, (counts.get(m.missionKey) ?? 0) + 1);
    const existing = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k).find((k) => !used.has(k));
    const key = existing ?? `m_${root}`;
    used.add(key);
    for (const m of members) out.set(m.id, key);
  }
  return out;
}
