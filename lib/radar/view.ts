// Read side of the radar screens (WO-009): list with filters, renewals, account tab.
import type { AccountStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { departmentOf } from "@/lib/market/geo";
import { endingWithin, type Picture } from "@/lib/radar/picture";
import type { HeatPart } from "@/lib/radar/heat";
import { lookupCompany } from "@/lib/companies";
import { displayName } from "@/lib/market/normalize";

const REGIONS: [string, string[]][] = [
  ["Île-de-France", ["75", "77", "78", "91", "92", "93", "94", "95"]],
  ["Auvergne-Rhône-Alpes", ["01", "03", "07", "15", "26", "38", "42", "43", "63", "69", "73", "74"]],
  ["Provence-Alpes-Côte d'Azur", ["04", "05", "06", "13", "83", "84"]],
  ["Occitanie", ["09", "11", "12", "30", "31", "32", "34", "46", "48", "65", "66", "81", "82"]],
  ["Nouvelle-Aquitaine", ["16", "17", "19", "23", "24", "33", "40", "47", "64", "79", "86", "87"]],
  ["Hauts-de-France", ["02", "59", "60", "62", "80"]],
  ["Grand Est", ["08", "10", "51", "52", "54", "55", "57", "67", "68", "88"]],
  ["Pays de la Loire", ["44", "49", "53", "72", "85"]],
  ["Bretagne", ["22", "29", "35", "56"]],
  ["Normandie", ["14", "27", "50", "61", "76"]],
  ["Centre-Val de Loire", ["18", "28", "36", "37", "41", "45"]],
  ["Bourgogne-Franche-Comté", ["21", "25", "39", "58", "70", "71", "89", "90"]],
  ["Corse", ["2A", "2B"]],
];
export const REGION_NAMES = REGIONS.map(([r]) => r);
export const regionOf = (dep: string | null) => (dep ? REGIONS.find(([, d]) => d.includes(dep))?.[0] ?? null : null);

export type RadarFilters = { region?: string; sector?: string; size?: string; product?: string; phase?: string; status?: string; watched?: boolean };
export type RadarPicture = Picture & { flags?: { renewal: boolean; subcontracting: boolean; client: boolean } };

export async function loadRadarList(f: RadarFilters, userId: string) {
  const rows = await prisma.account.findMany({
    where: { facts: { some: {} } },
    select: {
      id: true, name: true, sector: true, city: true, status: true, companyCategory: true, heat: true, heatHistory: true, sapPicture: true,
      watches: { where: { userId }, select: { userId: true } },
      evidences: { select: { publishedAt: true }, orderBy: { publishedAt: "desc" }, take: 1 },
    },
    orderBy: [{ heat: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  });
  const list = rows.map((a) => {
    const p = a.sapPicture as RadarPicture | null;
    const region = regionOf(departmentOf(a.city));
    return {
      id: a.id, name: a.name, sector: a.sector, city: a.city, region, status: a.status as AccountStatus, size: a.companyCategory,
      heat: a.heat ?? 0, history: ((a.heatHistory as { week: string; heat: number }[] | null) ?? []).map((h) => h.heat),
      products: p?.installedBase.map((b) => ({ product: b.product, status: b.status })) ?? [],
      project: p?.project ?? null, flags: p?.flags ?? { renewal: false, subcontracting: false, client: a.status === "CLIENT" },
      lastEvidence: a.evidences[0]?.publishedAt ?? null, watched: a.watches.length > 0,
    };
  });
  const filtered = list.filter((a) =>
    (!f.region || a.region === f.region) && (!f.sector || a.sector === f.sector) && (!f.size || a.size === f.size)
    && (!f.product || a.products.some((p) => p.product === f.product)) && (!f.phase || a.project?.phase === f.phase)
    && (!f.status || a.status === f.status) && (!f.watched || a.watched));
  const options = {
    sectors: [...new Set(list.map((a) => a.sector).filter((x): x is string => !!x))].sort(),
    products: [...new Set(list.flatMap((a) => a.products.map((p) => p.product)))].sort(),
    regions: REGION_NAMES.filter((r) => list.some((a) => a.region === r)),
  };
  return { list: filtered, total: list.length, options };
}

export type Renewal = {
  factId: string; buyer: string; accountId: string | null; object: string; holder: string | null; holderSiren: string | null;
  amount: number | null; start: string | null; end: string; url: string | null; source: string;
};

/** Public SAP contracts ending in the next `months` months (WO-009 §3), resolved or not. */
export async function loadRenewals(now: Date, months = 18): Promise<Renewal[]> {
  const facts = await prisma.fact.findMany({
    where: { type: "CONTRACT" },
    include: { evidence: { select: { title: true, url: true, source: true, companyName: true, candidateName: true, account: { select: { id: true, name: true } } } } },
  });
  const rows = facts
    .map((f) => ({ f, d: f.data as Record<string, unknown> }))
    .filter(({ d }) => typeof d.end === "string" && endingWithin(d.end as string, now, months))
    .sort((a, b) => String(a.d.end).localeCompare(String(b.d.end)));
  // holder names: CRM account by SIREN, else the company register (a few lookups, cached for the request)
  const names = new Map<string, string | null>();
  const sirens = [...new Set(rows.map(({ d }) => d.holderSiren).filter((s): s is string => typeof s === "string"))];
  const known = await prisma.account.findMany({ where: { siren: { in: sirens } }, select: { siren: true, name: true } });
  for (const k of known) names.set(k.siren!, k.name);
  for (const s of sirens.filter((x) => !names.has(x)).slice(0, 30)) {
    try {
      names.set(s, (await lookupCompany({ siren: s }))[0]?.name ?? null);
    } catch {
      names.set(s, null);
    }
  }
  return rows.map(({ f, d }) => ({
    factId: f.id,
    buyer: f.evidence.account?.name ?? (f.evidence.companyName || f.evidence.candidateName ? displayName([f.evidence.companyName, f.evidence.candidateName].filter((x): x is string => !!x)) : "Acheteur non identifié"),
    accountId: f.evidence.account?.id ?? null,
    object: (d.object as string) ?? f.evidence.title,
    holder: (d.holder as string) ?? (typeof d.holderSiren === "string" ? names.get(d.holderSiren) ?? null : null),
    holderSiren: (d.holderSiren as string) ?? null,
    amount: typeof d.amount === "number" ? d.amount : null,
    start: (d.start as string) ?? null,
    end: d.end as string,
    url: f.evidence.url,
    source: f.evidence.source,
  }));
}

export async function loadAccountRadar(accountId: string, userId: string) {
  const a = await prisma.account.findUnique({
    where: { id: accountId },
    select: {
      id: true, sapPicture: true, heat: true, heatBreakdown: true, heatHistory: true, pictureUpdatedAt: true, companyCategory: true,
      watches: { where: { userId }, select: { userId: true } },
      evidences: { orderBy: { publishedAt: "desc" }, include: { facts: { orderBy: { type: "asc" } } } },
    },
  });
  if (!a) return null;
  return {
    picture: a.sapPicture as RadarPicture | null,
    heat: a.heat,
    breakdown: (a.heatBreakdown as HeatPart[] | null) ?? [],
    history: ((a.heatHistory as { week: string; heat: number }[] | null) ?? []).map((h) => h.heat),
    updatedAt: a.pictureUpdatedAt,
    size: a.companyCategory,
    watched: a.watches.length > 0,
    evidences: a.evidences,
  };
}
