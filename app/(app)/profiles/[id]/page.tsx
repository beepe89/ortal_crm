import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { incentivesEnabled } from "@/lib/features";
import { fmtDate } from "@/lib/crm";
import { ROLE_LABELS, SENIORITY_LABELS } from "@/lib/users";
import { redactConsultant, redactStaffing } from "@/lib/rates-access";
import { formatMonth, monthOf } from "@/lib/calendar";
import { availableFrom, upcomingLoad } from "@/lib/availability";
import { COMPLIANCE_CHIP, COMPLIANCE_LABELS, DOC_TYPES, DOC_TYPE_LABELS, daysLeft, docState, supplierCompliance } from "@/lib/compliance";
import { canEditSupplier, canImportCv, canSeeSupplier, canUploadCompliance, canVerifyCompliance } from "@/lib/profile-access";
import { History } from "@/components/History";
import { addCertificationAction, addExperienceAction, deleteCertificationAction, deleteExperienceAction } from "./actions";
import { resolveSkillProposalAction, setContractTypeAction, uploadComplianceAction, verifyComplianceAction } from "./supplier-actions";
import { IncentivesPanel } from "./IncentivesPanel";
import { SKILL_LEVELS, skillLevelLabel } from "@/lib/skill-levels";

export const dynamic = "force-dynamic";

const Sparkle = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
  </svg>
);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const dayLong = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "long" }).replace(/^1 /, "1er ");
const dayShort = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
const monthShort = (d: Date) => {
  const s = d.toLocaleDateString("fr-FR", { timeZone: "UTC", month: "short" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const yearSpan = (a: Date, b: Date | null) => `${a.getUTCFullYear()} → ${b ? b.getUTCFullYear() : "aujourd'hui"}`;

export default async function ProfileDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; imported?: string; created?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { error, saved, imported, created } = await searchParams;

  const consultant = await prisma.consultant.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true } },
      sponsorUser: { select: { name: true, role: true } },
      skills: { include: { skill: true }, orderBy: [{ level: "desc" }, { skill: { name: "asc" } }] },
      certifications: { orderBy: { obtainedAt: "desc" } },
      experiences: { orderBy: { startDate: "desc" } },
      staffings: { include: { mission: { include: { account: { select: { name: true } } } } }, orderBy: { startDate: "desc" } },
      skillProposals: { where: { status: "PENDING" }, orderBy: { createdAt: "asc" } },
      supplier: { include: { documents: { select: { type: true, expiresAt: true } } } },
      sponsoredBy: { include: { sponsor: { include: { user: { select: { name: true } } } } }, orderBy: { startDate: "desc" } },
      sponsorOf: { include: { consultant: { include: { user: { select: { name: true } } } } }, orderBy: { startDate: "desc" } },
    },
  });
  if (!consultant) notFound();
  // F3 confidentiality: a consultant opens their own profile only
  if (user.role === "CONSULTANT" && consultant.userId !== user.id) redirect("/dashboard");
  // rates the viewer may not see are removed here, before rendering (spec F3 "Who sees what")
  const rated = consultant.staffings.map((st) => redactStaffing(st, user, { managerId: st.mission.managerId, consultantUserId: consultant.userId }));
  const rates = redactConsultant({ targetRate: consultant.targetRate, dailyCost: consultant.dailyCost }, user, consultant.userId);

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const isManager = ["ADMIN", "MANAGER"].includes(user.role);
  const canEdit = isManager;
  const isAdmin = user.role === "ADMIN";
  const freelance = consultant.contractType === "FREELANCE";
  const seeSupplier = freelance && canSeeSupplier(user, consultant);
  const supplier = seeSupplier
    ? await prisma.supplierProfile.findUnique({
        where: { consultantId: consultant.id },
        include: { documents: { include: { verifiedBy: { select: { name: true } } }, orderBy: [{ type: "asc" }, { issuedAt: "desc" }] } },
      })
    : null;
  const compliance = freelance ? supplierCompliance(consultant.supplier?.documents ?? [], today) : null;

  const loads = upcomingLoad(consultant.staffings, today, 6);
  const freeOn = availableFrom(consultant.staffings, today, 50);
  const current = rated.find((s) => s.startDate <= today && (s.endDate === null || s.endDate >= today));
  const euro = (v: unknown) => `${Number(v).toLocaleString("fr-FR")} €`;
  const canEditIncentives = incentivesEnabled() && isManager;
  const canSeeIncentives = incentivesEnabled() && (canEditIncentives || consultant.userId === user.id);
  const sponsors = canEditIncentives
    ? await prisma.consultant.findMany({ where: { active: true, id: { not: consultant.id } }, include: { user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } })
    : [];
  const pendingImport = canImportCv(user, consultant)
    ? await prisma.profileImport.findFirst({ where: { consultantId: consultant.id, status: "PENDING_REVIEW" }, orderBy: { createdAt: "desc" } })
    : null;
  const catalog = isAdmin && consultant.skillProposals.length ? await prisma.skill.findMany({ orderBy: { name: "asc" } }) : [];
  const activityHref = isAdmin
    ? `/activity/${formatMonth(monthOf(today))}?consultant=${consultant.id}`
    : consultant.userId === user.id
      ? `/activity/${formatMonth(monthOf(today))}`
      : null;

  const availability = !freeOn
    ? { label: "Staffé sans date de fin", chip: "" }
    : freeOn <= today
      ? { label: "Disponible", chip: "chip--success" }
      : { label: `Libre le ${dayLong(freeOn)}`, chip: "chip--warning" };
  const subtitle = [consultant.title, SENIORITY_LABELS[consultant.seniority], consultant.location].filter(Boolean).join(" · ");

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/profiles">Profils</Link> / {consultant.user.name}</nav>
      {error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>}
      {saved && <div className="banner banner--success" role="status"><span>Profil enregistré.</span></div>}
      {imported !== undefined && (
        <div className="banner banner--success" role="status">
          <span>
            {created ? "Profil créé depuis le CV" : "Import appliqué"} : {imported} changement{Number(imported) > 1 ? "s" : ""} écrit{Number(imported) > 1 ? "s" : ""} sur la fiche.
            {created && " Envoie ses accès depuis Administration (« Réinitialiser le mot de passe »)."}
          </span>
        </div>
      )}

      {pendingImport && (
        <div className="banner banner--violet">
          <span>Un import de CV ({pendingImport.fileName}) attend ta vérification : rien n&apos;est écrit sur la fiche avant « Appliquer ».</span>
          <Link className="btn btn--soft" href={`/profiles/${consultant.id}/import/${pendingImport.id}`}>Vérifier les changements</Link>
        </div>
      )}

      <section className="card" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 18, padding: "22px 24px" }}>
        <div className="avatar-lg" aria-hidden="true">{initials(consultant.user.name)}</div>
        <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 6 }}>
          <h1>{consultant.user.name}</h1>
          <span className="muted">{subtitle}</span>
          <span className="muted" style={{ fontSize: 13 }}>
            Parrain Ortal :{" "}
            {consultant.sponsorUser ? <strong style={{ color: "var(--ink)" }}>{consultant.sponsorUser.name}</strong> : "aucun"}
            {consultant.sponsorUser && <> · {ROLE_LABELS[consultant.sponsorUser.role].toLowerCase()}</>}
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <span className="chip chip--accent">{freelance ? "Freelance" : "Salarié"}</span>
            {compliance && compliance !== "none" && <span className={`chip ${COMPLIANCE_CHIP[compliance]}`}>{COMPLIANCE_LABELS[compliance]}</span>}
            <span className={`chip ${availability.chip}`}>{availability.label}</span>
            {!consultant.active && <span className="chip chip--danger">Inactif</span>}
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {canEdit && <Link className="btn btn--secondary" href={`/profiles/${consultant.id}/edit`}>Modifier</Link>}
          {canImportCv(user, consultant) && (
            <Link className="btn" href={`/profiles/${consultant.id}/import`}><Sparkle />Mettre à jour depuis un CV</Link>
          )}
        </div>
        {isAdmin && (
          <form action={setContractTypeAction} className="row" style={{ flexBasis: "100%", gap: 8, fontSize: 13 }}>
            <input type="hidden" name="consultantId" value={consultant.id} />
            <label htmlFor="contractType" style={{ margin: 0 }}>Type de contrat</label>
            <select id="contractType" name="contractType" defaultValue={consultant.contractType} style={{ width: "auto", padding: "4px 8px", fontSize: 13 }}>
              <option value="FREELANCE">Freelance</option>
              <option value="EMPLOYEE">Salarié</option>
            </select>
            <button type="submit" className="secondary small">Changer</button>
          </form>
        )}
      </section>

      <nav className="tabs" aria-label="Sections de la fiche">
        <a href="#" aria-current="true">Vue d&apos;ensemble</a>
        <a href="#experiences">Expériences</a>
        <a href="#missions">Missions</a>
        {activityHref && <Link href={activityHref}>Activité</Link>}
        {isManager && <a href="#journal">Journal</a>}
      </nav>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 20, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="card" id="competences">
            <div className="card-head"><h2>Compétences</h2><span className="muted" style={{ fontSize: 12 }}>Niveau</span></div>
            {consultant.skills.length === 0 && <p className="muted" style={{ margin: 0 }}>Aucune compétence renseignée.</p>}
            {consultant.skills.map((s) => (
              <div key={s.skillId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontWeight: 600 }}>{s.skill.name}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{s.skill.category}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="muted" style={{ fontSize: 12, minWidth: 64, textAlign: "right" }}>{skillLevelLabel(s.level)}</span>
                  <div className="skill-bars" aria-hidden="true">
                    {SKILL_LEVELS.map((l) => <span key={l.value} className={l.value <= s.level ? "on" : undefined} />)}
                  </div>
                </div>
              </div>
            ))}
            {consultant.skillProposals.length > 0 && (
              <div style={{ borderTop: "1px solid var(--border-soft)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  {consultant.skillProposals.length} compétence{consultant.skillProposals.length > 1 ? "s" : ""} hors catalogue en attente
                  {isAdmin ? "" : " de validation par un administrateur"}
                </span>
                {consultant.skillProposals.map((p) => (
                  <div key={p.id} className="doc-row" style={{ flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 160px" }}>
                      <strong>{p.name}</strong> <span className="chip chip--warning" style={{ marginLeft: 6 }}>Hors catalogue</span>
                      <div className="muted" style={{ fontSize: 12 }}>{skillLevelLabel(p.suggestedLevel)} suggéré{p.evidence ? " · " : ""}{p.evidence && <span className="evidence">{p.evidence.slice(0, 80)}</span>}</div>
                    </div>
                    {isAdmin && (
                      <form action={resolveSkillProposalAction} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="proposalId" value={p.id} />
                        <select name="skillId" aria-label={`Rattacher ${p.name} à`} defaultValue="" style={{ width: 170, padding: "4px 8px", fontSize: 13 }}>
                          <option value="">— Rattacher à… —</option>
                          {catalog.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <button type="submit" name="decision" value="map" className="secondary small">Rattacher</button>
                        <button type="submit" name="decision" value="create" className="secondary small">Créer au catalogue</button>
                        <button type="submit" name="decision" value="reject" className="danger small">Refuser</button>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2>Dernières expériences</h2>
            {consultant.experiences.length === 0 && <p className="muted" style={{ margin: 0 }}>Aucune expérience renseignée.</p>}
            {consultant.experiences.slice(0, 3).map((e) => (
              <div key={e.id} className="timeline-item">
                <span className="dot" aria-hidden="true" />
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontWeight: 600 }}>{e.title}</span>
                  <span className="muted" style={{ fontSize: 13 }}>{e.client}</span>
                  <span className="muted num" style={{ fontSize: 12 }}>{yearSpan(e.startDate, e.endDate)}</span>
                </div>
              </div>
            ))}
            {consultant.certifications.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", borderTop: "1px solid var(--border-soft)", paddingTop: 12 }}>
                <span className="muted" style={{ fontSize: 13 }}>Certifications</span>
                {consultant.certifications.map((c) => <span key={c.id} className="chip">{c.name}</span>)}
              </div>
            )}
          </section>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="card">
            <div className="card-head"><h2>Charge à venir</h2><span className="muted" style={{ fontSize: 12 }}>Bleu : staffé · hachuré : libre</span></div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 8 }}>
              {loads.map((l) => (
                <div key={l.month.toISOString()} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <div className="load-cell" style={{ width: "100%" }} title={`${l.load} % staffé`} aria-label={`${monthShort(l.month)} : ${l.load} % staffé`}>
                    <span style={{ height: `${Math.min(100, l.load)}%` }} />
                  </div>
                  <span className="muted" style={{ fontSize: 12 }}>{monthShort(l.month)}</span>
                </div>
              ))}
            </div>
            {current ? (
              <div className="doc-row" style={{ justifyContent: "space-between", fontSize: 13 }}>
                <span>
                  <strong>{current.mission.account.name} · {current.mission.title}</strong> · {current.allocation} %{" "}
                  {current.endDate ? `jusqu'au ${dayShort(current.endDate)}` : "sans date de fin"}
                </span>
                <span className="num" style={{ display: "flex", gap: 12 }}>
                  {"sellRate" in current && current.sellRate != null && <span>TJM client <strong>{euro(current.sellRate)}</strong></span>}
                  {"consultantRate" in current && current.consultantRate != null && <span>Taux consultant <strong>{euro(current.consultantRate)}</strong></span>}
                  {!freelance && "dailyCost" in rates && rates.dailyCost != null && <span>Coût jour <strong>{euro(rates.dailyCost)}</strong></span>}
                </span>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Pas de mission en cours.</p>
            )}
          </section>

          {seeSupplier && (
            <section className="card" id="fournisseur">
              <div className="card-head">
                <h2>Fournisseur</h2>
                {canEditSupplier(user) && <Link href={`/profiles/${consultant.id}/supplier`} style={{ fontWeight: 600, fontSize: 13 }}>{supplier ? "Modifier" : "Créer la fiche"}</Link>}
              </div>
              {supplier ? (
                <dl className="dl-grid">
                  <dt>Société</dt><dd>{supplier.companyName}{supplier.legalForm ? ` · ${supplier.legalForm}` : ""}</dd>
                  <dt>SIREN</dt>
                  <dd>
                    <span className="num">{supplier.siren ?? "—"}</span>{" "}
                    {supplier.sirenVerifiedAt && <span style={{ color: "var(--success-ink)", fontSize: 12, fontWeight: 600 }}>vérifié à l&apos;annuaire</span>}
                  </dd>
                  <dt>TVA</dt><dd className="num">{supplier.vatNumber ?? "—"}</dd>
                  <dt>Adresse</dt><dd>{supplier.address ?? "—"}</dd>
                  <dt>Paiement</dt><dd>{supplier.paymentTermsDays !== null ? `${supplier.paymentTermsDays} jours` : "—"}</dd>
                  <dt>Contrat-cadre</dt>
                  <dd>{supplier.contractStart ? `${fmtDate(supplier.contractStart)} → ${supplier.contractEnd ? fmtDate(supplier.contractEnd) : "…"}` : "—"}</dd>
                </dl>
              ) : (
                <p className="muted" style={{ margin: 0 }}>Pas encore de fiche fournisseur.</p>
              )}
            </section>
          )}

          {seeSupplier && (
            <section className="card" id="conformite">
              <div className="card-head">
                <h2>Conformité</h2>
                {compliance && compliance !== "none" && <span className={`chip ${COMPLIANCE_CHIP[compliance]}`}>{COMPLIANCE_LABELS[compliance]}</span>}
              </div>
              {(supplier?.documents ?? []).length === 0 && <p className="muted" style={{ margin: 0 }}>Aucun document déposé. Facultatif : dépose-les si tu veux suivre leurs échéances (relances avant expiration).</p>}
              {(supplier?.documents ?? []).map((d) => {
                const st = docState(d, today);
                const left = daysLeft(d, today);
                const chip = st === "expired" ? { c: "chip--danger", t: "Expiré" } : st === "expiring" ? { c: "chip--warning", t: `Expire dans ${left} j` } : { c: "chip--success", t: d.expiresAt ? `Valide → ${dayShort(d.expiresAt)}` : "Valide" };
                return (
                  <div key={d.id} className="doc-row">
                    <span className={`status-dot status-dot--${st === "expired" ? "danger" : st === "expiring" ? "warning" : "success"}`} aria-hidden="true" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{d.label || DOC_TYPE_LABELS[d.type]}</div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        Émis le {dayShort(d.issuedAt)}
                        {d.verifiedAt ? ` · vérifié sur urssaf.fr par ${d.verifiedBy?.name ?? "un administrateur"}` : ""} ·{" "}
                        <a href={`/files/${d.fileId}`} target="_blank" rel="noopener">voir le document</a>
                      </div>
                    </div>
                    <span className={`chip ${chip.c}`}>{chip.t}</span>
                    {canVerifyCompliance(user) && d.type === "URSSAF_VIGILANCE" && !d.verifiedAt && (
                      <form action={verifyComplianceAction}>
                        <input type="hidden" name="documentId" value={d.id} />
                        <button type="submit" className="secondary small">Vérifié sur urssaf.fr</button>
                      </form>
                    )}
                  </div>
                );
              })}
              {supplier && canUploadCompliance(user, consultant) && (
                <details className="edit">
                  <summary>Ajouter un document</summary>
                  <form action={uploadComplianceAction} className="mt">
                    <input type="hidden" name="consultantId" value={consultant.id} />
                    <div className="form-grid">
                      <div>
                        <label htmlFor="doc-type">Type</label>
                        <select id="doc-type" name="type" required defaultValue="URSSAF_VIGILANCE">
                          {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABELS[t]}</option>)}
                        </select>
                      </div>
                      <div><label htmlFor="doc-label">Intitulé (facultatif)</label><input id="doc-label" name="label" /></div>
                      <div><label htmlFor="doc-issued">Date d&apos;émission</label><input id="doc-issued" name="issuedAt" type="date" required /></div>
                      <div><label htmlFor="doc-expires">Échéance (sauf attestation URSSAF : 6 mois)</label><input id="doc-expires" name="expiresAt" type="date" /></div>
                      <div className="full"><label htmlFor="doc-file">Fichier (PDF ou image, 10 Mo max.)</label><input id="doc-file" name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg" /></div>
                    </div>
                    <div className="mt"><button type="submit" className="secondary">Déposer le document</button></div>
                  </form>
                </details>
              )}
            </section>
          )}
        </div>
      </div>

      {canSeeIncentives && <IncentivesPanel consultant={consultant} sponsors={sponsors} canEditIncentives={canEditIncentives} user={user} today={today} />}

      <div className="panel" id="experiences">
        <h2>Expériences</h2>
        {consultant.experiences.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aucune expérience renseignée.</p>
        ) : (
          <table>
            <thead><tr><th>Projet</th><th>Client</th><th>Période</th><th>Description</th>{canEdit && <th></th>}</tr></thead>
            <tbody>
              {consultant.experiences.map((e) => (
                <tr key={e.id}>
                  <td>{e.title}</td>
                  <td>{e.client}</td>
                  <td className="small">{fmtDate(e.startDate)}{e.endDate ? ` → ${fmtDate(e.endDate)}` : " → en cours"}</td>
                  <td className="small">{e.description ?? "—"}</td>
                  {canEdit && (
                    <td style={{ textAlign: "right" }}>
                      <form action={deleteExperienceAction}>
                        <input type="hidden" name="experienceId" value={e.id} />
                        <button type="submit" className="danger small" aria-label={`Retirer ${e.title}`}>Retirer</button>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canEdit && (
          <details className="edit mt">
            <summary>Ajouter une expérience</summary>
            <form action={addExperienceAction} className="mt">
              <input type="hidden" name="consultantId" value={consultant.id} />
              <div className="form-grid">
                <div><label htmlFor="exp-title">Projet</label><input id="exp-title" name="title" required placeholder="Migration S/4HANA, déploiement SuccessFactors…" /></div>
                <div><label htmlFor="exp-client">Client</label><input id="exp-client" name="client" required /></div>
                <div><label htmlFor="exp-start">Début</label><input id="exp-start" name="startDate" type="date" required /></div>
                <div><label htmlFor="exp-end">Fin (vide = en cours)</label><input id="exp-end" name="endDate" type="date" /></div>
                <div className="full"><label htmlFor="exp-desc">Description</label><textarea id="exp-desc" name="description" /></div>
              </div>
              <div className="mt"><button type="submit" className="secondary">Ajouter l&apos;expérience</button></div>
            </form>
          </details>
        )}
      </div>

      <div className="panel" id="certifications">
        <h2>Certifications</h2>
        {consultant.certifications.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aucune certification.</p>
        ) : (
          <table>
            <thead><tr><th>Certification</th><th>Organisme</th><th>Obtenue le</th>{canEdit && <th></th>}</tr></thead>
            <tbody>
              {consultant.certifications.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td>{c.issuer ?? "—"}</td>
                  <td className="small">{c.obtainedAt ? fmtDate(c.obtainedAt) : "—"}</td>
                  {canEdit && (
                    <td style={{ textAlign: "right" }}>
                      <form action={deleteCertificationAction}>
                        <input type="hidden" name="certificationId" value={c.id} />
                        <button type="submit" className="danger small" aria-label={`Retirer ${c.name}`}>Retirer</button>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canEdit && (
          <details className="edit mt">
            <summary>Ajouter une certification</summary>
            <form action={addCertificationAction} className="mt">
              <input type="hidden" name="consultantId" value={consultant.id} />
              <div className="form-grid">
                <div><label htmlFor="cert-name">Certification</label><input id="cert-name" name="name" required placeholder="SAP Certified Associate – S/4HANA Finance" /></div>
                <div><label htmlFor="cert-issuer">Organisme</label><input id="cert-issuer" name="issuer" placeholder="SAP" /></div>
                <div><label htmlFor="cert-date">Obtenue le</label><input id="cert-date" name="obtainedAt" type="date" /></div>
              </div>
              <div className="mt"><button type="submit" className="secondary">Ajouter la certification</button></div>
            </form>
          </details>
        )}
      </div>

      <div className="panel" id="missions">
        <h2>Historique de staffing</h2>
        {consultant.staffings.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aucune mission.</p>
        ) : (
          <table>
            <thead><tr><th>Mission</th><th>Rôle</th><th>Allocation</th><th>Période</th></tr></thead>
            <tbody>
              {consultant.staffings.map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/missions/${s.missionId}`}>{s.mission.title}</Link> <span className="muted small">· {s.mission.account.name}</span></td>
                  <td>{s.role}</td>
                  <td className="num">{s.allocation} %</td>
                  <td className="small">{fmtDate(s.startDate)}{s.endDate ? ` → ${fmtDate(s.endDate)}` : " → …"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {isManager && (
        <div id="journal">
          <History targetType="Consultant" targetId={consultant.id} labels={{ seniority: SENIORITY_LABELS, contractType: { FREELANCE: "Freelance", EMPLOYEE: "Salarié" } }} />
        </div>
      )}
    </>
  );
}
