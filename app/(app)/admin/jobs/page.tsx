import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { JOBS, JOB_TIMEZONE } from "@/lib/jobs";
import { channel } from "@/lib/notify";
import { runJobNowAction } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) => (d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "medium" }) : "—");
const STATUS_CHIP: Record<string, string> = { OK: "chip--success", FAILED: "chip--danger", RUNNING: "chip--violet", SKIPPED: "" };
const STATUS_LABEL: Record<string, string> = { OK: "OK", FAILED: "Échec", RUNNING: "En cours", SKIPPED: "Ignorée (verrou)" };
const STAT_LABEL: Record<string, string> = {
  due: "relances prévues", sent: "envoyés", duplicates: "déjà envoyés", failed: "échecs", escalations: "escalades",
  checked: "documents vérifiés", deleted: "fichiers supprimés", postingsPurged: "offres purgées",
  fetched: "offres lues", created: "nouvelles", filtered: "sans SAP", enriched: "lues par l'IA", cached: "en cache",
  irrelevant: "hors sujet", signalsCreated: "signaux créés", signalsUpdated: "signaux enrichis", signalsRemoved: "signaux vides retirés", reread: "offres relues", endClientPostings: "offres d'intermédiaires", endClientGuesses: "clients finaux proposés", webCalls: "recherches web", new: "nouveaux éléments", resolved: "rattachés", pending: "en attente", facts: "faits", dropped: "faits écartés", accountsRefreshed: "comptes recalculés", watches: "suivis", accounts: "comptes avec du nouveau", candidates: "comptes éligibles", files: "dossiers préparés", evidenceTextPurged: "textes purgés (24 mois)", llmCalls: "appels IA",
  tokensIn: "jetons en entrée", tokensOut: "jetons en sortie", signals: "signaux",
};
const HIDDEN = new Set(["providerCalls", "bySource"]);
// Estimated LLM cost, only when prices are configured (USD per million tokens), never hard-coded
const PRICE_IN = Number(process.env.LLM_PRICE_INPUT_PER_MTOK || NaN);
const PRICE_OUT = Number(process.env.LLM_PRICE_OUTPUT_PER_MTOK || NaN);
const cost = (stats: Record<string, unknown>) =>
  Number.isFinite(PRICE_IN) && Number.isFinite(PRICE_OUT) && typeof stats.tokensIn === "number" && typeof stats.tokensOut === "number"
    ? ` · coût estimé ${((stats.tokensIn * PRICE_IN + stats.tokensOut * PRICE_OUT) / 1e6).toFixed(2)} $`
    : "";

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ job?: string; ran?: string }> }) {
  await requireRole("ADMIN");
  const { job: focus, ran } = await searchParams;
  const runs = await prisma.jobRun.findMany({ orderBy: { startedAt: "desc" }, take: 200 });
  const notifications = await prisma.notification.groupBy({ by: ["status"], _count: true });
  const justRan = ran ? runs.find((r) => r.id === ran) : null;
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const agent = await prisma.agentRun.aggregate({ where: { startedAt: { gte: monthStart } }, _count: true, _sum: { costEur: true, tokensIn: true, tokensOut: true } });

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/admin/users">Administration</Link> / Tâches planifiées</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="eyebrow">Worker · fuseau {JOB_TIMEZONE}</span>
          <h1>Tâches planifiées</h1>
        </div>
      </header>
      {justRan && (
        <div className={`banner ${justRan.status === "OK" ? "banner--success" : justRan.status === "FAILED" ? "banner--danger" : "banner--warning"}`}>
          <span>{JOBS[justRan.job]?.label ?? justRan.job} : {STATUS_LABEL[justRan.status] ?? justRan.status}{justRan.error ? ` — ${justRan.error}` : ""}</span>
        </div>
      )}
      <p className="page-sub">
        Canal des messages : <strong>{channel().name}</strong>
        {channel().name === "dev-mail" && " (pas de SMTP configuré : chaque message est écrit en fichier .eml dans var/mail)"} ·{" "}
        {notifications.map((n) => `${n._count} ${n.status === "SENT" ? "envoyé(s)" : n.status === "FAILED" ? "en échec" : n.status.toLowerCase()}`).join(", ") || "aucun message"}
      </p>

      <p className="page-sub" aria-label="Coût de l'agent">
        Agent de prospection ce mois : {agent._count} dossier{agent._count > 1 ? "s" : ""}, {(agent._sum.tokensIn ?? 0).toLocaleString("fr-FR")} jetons en entrée et {(agent._sum.tokensOut ?? 0).toLocaleString("fr-FR")} en sortie, coût estimé {(agent._sum.costEur ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} € <Link href="/leads">(dossiers)</Link>.
      </p>

      {Object.entries(JOBS).map(([name, job]) => {
        const last = runs.filter((r) => r.job === name).slice(0, focus === name ? 15 : 5);
        return (
          <section key={name} className="card card--flush" id={name}>
            <div className="card-head" style={{ alignItems: "center" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <h2>{job.label}</h2>
                <span className="muted mono" style={{ fontSize: 12 }}>{name} · « {job.cron} »</span>
              </div>
              <form action={runJobNowAction}>
                <input type="hidden" name="job" value={name} />
                <SubmitButton className="btn btn--secondary btn--sm" pendingLabel="Exécution…">Lancer maintenant</SubmitButton>
              </form>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Début</th><th>Déclenchement</th><th>Statut</th><th>Durée</th><th>Résultat</th></tr></thead>
                <tbody>
                  {last.map((r) => (
                    <tr key={r.id}>
                      <td className="num">{fmt(r.startedAt)}</td>
                      <td>{r.trigger === "manual" ? "À la main" : "Planifié"}</td>
                      <td><span className={`chip ${STATUS_CHIP[r.status] ?? ""}`}>{STATUS_LABEL[r.status] ?? r.status}</span></td>
                      <td className="num">{r.finishedAt ? `${((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000).toFixed(1)} s` : "—"}</td>
                      <td className="small">
                        {r.error ??
                          Object.entries((r.stats ?? {}) as Record<string, unknown>)
                            .filter(([k, v]) => typeof v === "number" && !HIDDEN.has(k))
                            .map(([k, v]) => `${v} ${STAT_LABEL[k] ?? k}`)
                            .join(" · ") + cost((r.stats ?? {}) as Record<string, unknown>)}
                      </td>
                    </tr>
                  ))}
                  {last.length === 0 && <tr><td colSpan={5} className="muted">Aucune exécution pour l&apos;instant.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
