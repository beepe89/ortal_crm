// Company resolution (WO-008 §3): SIREN → account; else name → account; else a candidate from the company register,
// waiting on /radar/resolve. An account is never created automatically.
import type { ResolutionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { lookupCompany } from "@/lib/companies";
import { companyKey, displayName } from "@/lib/market/normalize";

export type Resolution = {
  resolution: ResolutionStatus;
  accountId: string | null;
  candidateName: string | null;
  candidateSiren: string | null;
  candidateConfidence: string | null;
};

type AccountRow = { id: string; name: string; siren: string | null };

/** Account match without the network: SIREN first, then normalised name. Pure. */
export function matchAccount(e: { siren: string | null; companyName: string | null }, accounts: AccountRow[]): AccountRow | null {
  if (e.siren) {
    const a = accounts.find((x) => x.siren === e.siren);
    if (a) return a;
  }
  if (e.companyName) {
    const k = companyKey(e.companyName);
    const a = accounts.find((x) => companyKey(x.name) === k);
    if (a) return a;
  }
  return null;
}

export async function resolveCompany(e: { siren: string | null; companyName: string | null }, accounts: AccountRow[]): Promise<Resolution> {
  const a = matchAccount(e, accounts);
  if (a) return { resolution: "RESOLVED", accountId: a.id, candidateName: null, candidateSiren: null, candidateConfidence: null };
  if (!e.siren && !e.companyName) return { resolution: "PENDING", accountId: null, candidateName: null, candidateSiren: null, candidateConfidence: null };
  try {
    const found = await lookupCompany(e.siren ? { siren: e.siren } : { query: e.companyName! });
    const exact = e.siren ? found.find((c) => c.siren === e.siren) : found.find((c) => companyKey(c.name) === companyKey(e.companyName!));
    const best = exact ?? found[0];
    if (!best) return { resolution: "PENDING", accountId: null, candidateName: null, candidateSiren: e.siren, candidateConfidence: e.siren ? "high" : null };
    // a candidate by SIREN can still match an account by its registered name
    const byName = accounts.find((x) => companyKey(x.name) === companyKey(best.name));
    if (byName && (exact || e.siren)) return { resolution: "RESOLVED", accountId: byName.id, candidateName: null, candidateSiren: null, candidateConfidence: null };
    return { resolution: "PENDING", accountId: null, candidateName: best.name, candidateSiren: best.siren, candidateConfidence: e.siren || (exact && found.length === 1) ? "high" : exact ? "medium" : "low" };
  } catch {
    return { resolution: "PENDING", accountId: null, candidateName: null, candidateSiren: e.siren, candidateConfidence: null };
  }
}

/** Links an evidence (and its facts) to an account, then every other pending evidence of the same company. */
async function link(evidenceIds: string[], accountId: string, userId: string | null) {
  await prisma.evidence.updateMany({ where: { id: { in: evidenceIds } }, data: { accountId, resolution: "RESOLVED", resolvedById: userId } });
  await prisma.fact.updateMany({ where: { evidenceId: { in: evidenceIds } }, data: { accountId } });
}

async function sameCompany(e: { id: string; siren: string | null; candidateSiren: string | null; companyName: string | null }) {
  const sirens = [e.siren, e.candidateSiren].filter((x): x is string => !!x);
  const pending = await prisma.evidence.findMany({ where: { resolution: "PENDING" }, select: { id: true, siren: true, candidateSiren: true, companyName: true } });
  const k = e.companyName ? companyKey(e.companyName) : null;
  return pending.filter((p) => p.id === e.id || (sirens.length && [p.siren, p.candidateSiren].some((s) => s && sirens.includes(s))) || (k && p.companyName && companyKey(p.companyName) === k)).map((p) => p.id);
}

export class ResolveError extends Error {}

/** « Confirmer »: to an existing account, or creates the candidate company as PROSPECT. */
export async function confirmResolution(evidenceId: string, userId: string, target: { accountId: string } | { create: true }) {
  const e = await prisma.evidence.findUnique({ where: { id: evidenceId } });
  if (!e) throw new ResolveError("Élément introuvable.");
  let accountId: string;
  if ("accountId" in target) {
    if (!(await prisma.account.findUnique({ where: { id: target.accountId } }))) throw new ResolveError("Compte introuvable.");
    accountId = target.accountId;
  } else {
    // the name as written in the source (mixed case) rather than the register's capitals
    const names = [e.companyName, e.candidateName].filter((x): x is string => !!x);
    const name = names.length ? displayName(names) : null;
    if (!name) throw new ResolveError("Aucune entreprise à créer : choisis un compte existant.");
    const siren = e.candidateSiren ?? e.siren;
    const existing = siren ? await prisma.account.findUnique({ where: { siren } }) : null;
    accountId = existing?.id ?? (await prisma.account.create({ data: { name, siren, status: "PROSPECT", ownerId: userId, notes: "Créé depuis le radar SAP." } })).id;
    if (!existing) await audit(userId, "account.create", { type: "Account", id: accountId }, { name, from: "radar" });
  }
  const ids = await sameCompany(e);
  await link(ids, accountId, userId);
  const { refreshAccount } = await import("@/lib/radar/account");
  await refreshAccount(accountId, new Date());
  await audit(userId, "radar.resolve", { type: "Evidence", id: e.id }, { accountId, evidences: ids.length });
  return { accountId, linked: ids.length };
}

export async function ignoreResolution(evidenceId: string, userId: string) {
  const e = await prisma.evidence.findUnique({ where: { id: evidenceId } });
  if (!e) throw new ResolveError("Élément introuvable.");
  const ids = await sameCompany(e);
  await prisma.evidence.updateMany({ where: { id: { in: ids } }, data: { resolution: "IGNORED", resolvedById: userId } });
  await audit(userId, "radar.ignore", { type: "Evidence", id: e.id }, { evidences: ids.length });
  return ids.length;
}
