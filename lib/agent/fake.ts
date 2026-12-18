// Sections written by the fake provider (no API key, tests, demo): built from what the earlier tools returned,
// every factual sentence with its source, so the file looks like a real one and passes the validator.
import { prisma } from "@/lib/prisma";
import { OPT_OUT, type SectionKey } from "@/lib/agent/sections";

type Ev = { id: string; source: string; date: string; title: string; facts: { type: string; fact: string; quote: string }[] };
type Bench = { consultants: { name: string; title: string; fit: number; freeThisMonth: number; availableFrom: string | null; skills: string[] }[] };
type Crm = { account: { name: string; status: string }; contacts: { name: string; jobTitle: string | null }[]; missions: { title: string }[]; comparableMissions: { title: string; client: string }[] };

export async function fakeSections(accountId: string, seen: Record<string, unknown>): Promise<Record<SectionKey, string>> {
  const a = await prisma.account.findUniqueOrThrow({ where: { id: accountId }, select: { name: true, heat: true } });
  const ev = (seen.search_evidence as Ev[] | undefined) ?? [];
  const crm = seen.crm_history as Crm | undefined;
  const bench = (seen.bench_match as Bench | undefined)?.consultants ?? [];
  const byType = (t: string) => ev.flatMap((e) => e.facts.filter((f) => f.type === t).map((f) => ({ ...f, id: e.id, date: e.date, source: e.source })));
  const products = byType("Produit SAP"), projects = byType("Projet"), partners = byType("Intégrateur"), triggers = byType("Événement"), hiring = byType("Recrutement"), contracts = byType("Contrat public");
  const first = ev[0];
  const cite = (x?: { id: string }) => (x ? `[#${x.id}]` : "[hypothèse]");
  const productList = [...new Set(products.map((p) => p.fact))].slice(0, 4).join(", ") || "un environnement SAP";
  const project = projects[0];

  const summary = [
    `${a.name} utilise ${productList} ${cite(products[0])}.`,
    project ? `Un projet est en cours : ${project.fact.toLowerCase()} ${cite(project)}.` : "Aucun projet SAP daté n'est connu à ce jour [hypothèse].",
    hiring.length ? `L'entreprise recrute sur ${[...new Set(hiring.map((h) => h.fact.split(" · ")[0]))].slice(0, 2).join(" et ")} ${cite(hiring[0])}.` : "Aucun recrutement SAP récent n'est visible [hypothèse].",
    `La chaleur radar est de ${a.heat ?? "—"} sur 100 [crm].`,
    bench[0] ? `${bench[0].name} couvre le besoin à ${bench[0].fit} % [équipe].` : "Aucun consultant Ortal ne couvre encore ces modules [équipe].",
  ].join("\n");

  const picture = [
    ...products.slice(0, 4).map((p) => `- ${p.fact}, vu le ${p.date} (${p.source}) ${cite(p)}.`),
    ...projects.slice(0, 2).map((p) => `- Projet ${p.fact.toLowerCase()}, vu le ${p.date} ${cite(p)}.`),
    ...contracts.slice(0, 2).map((c) => `- Contrat public : ${c.fact} ${cite(c)}.`),
    ...triggers.slice(0, 2).map((t) => `- Événement : ${t.fact.toLowerCase()} (${t.date}) ${cite(t)}.`),
  ].join("\n") || `Le radar n'a encore aucun fait daté sur ${a.name} [hypothèse].`;

  const need = [
    project ? `Le projet ${project.fact.toLowerCase()} appelle des renforts sur ${productList} ${cite(project)}.` : `Un besoin d'accompagnement SAP est probable sans être daté [hypothèse].`,
    hiring.length ? `Les offres publiées montrent un besoin immédiat de profils ${hiring[0].fact.split(" · ")[0]} ${cite(hiring[0])}.` : "Le calendrier reste à confirmer au premier échange [hypothèse].",
    "Confiance : moyenne, à valider par la qualification [hypothèse].",
  ].join("\n");

  const angle = [
    ...bench.slice(0, 3).map((c) => `- ${c.name}, ${c.title}, adéquation ${c.fit} %, ${c.freeThisMonth >= 50 ? "disponible ce mois-ci" : c.availableFrom ? `libre le ${c.availableFrom}` : "staffé"} [équipe].`),
    ...(crm?.comparableMissions ?? []).slice(0, 2).map((m) => `- Mission comparable : ${m.title} chez ${m.client} [crm].`),
  ].join("\n") || "Aucun consultant ni mission comparable trouvés [équipe].";

  const contacts = [
    ...(crm?.contacts ?? []).slice(0, 3).map((c) => `- ${c.name}${c.jobTitle ? `, ${c.jobTitle}` : ""}, déjà dans le CRM [crm].`),
    "- À défaut : le directeur des systèmes d'information et le responsable SAP de la direction financière [hypothèse].",
  ].join("\n");

  const competition = partners.length || contracts.length
    ? [...partners.slice(0, 3).map((p) => `- ${p.fact} est déjà en place ${cite(p)}.`), ...contracts.slice(0, 2).map((c) => `- Titulaire d'un marché : ${c.fact} ${cite(c)}.`)].join("\n")
    : "Aucun intégrateur en place n'est connu [hypothèse].";

  const questions = [
    "- Où en est la décision sur la trajectoire S/4HANA, et qui la porte ?",
    "- Quels modules et quels lots sont prévus pour les douze prochains mois ?",
    "- Les ressources internes suffisent-elles pour la phase de réalisation ?",
    "- Comment travaillez-vous avec votre intégrateur actuel ?",
    "- Quel est le calendrier de la prochaine consultation ou du prochain renouvellement ?",
  ].join("\n");

  const plan = [
    "1. Semaine 1 : identifier le bon interlocuteur et envoyer le message d'introduction.",
    "2. Semaine 2 : appel de qualification de 30 minutes avec les questions ci-dessus.",
    "3. Semaine 4 : proposer un profil disponible et une première intervention courte.",
  ].join("\n");

  const hook = project ?? products[0] ?? first;
  const hookText = hook ? ("fact" in hook ? hook.fact : (hook as Ev).title) : "vos projets SAP";
  const drafts = [
    "E-mail :",
    `Bonjour, nous avons vu que ${a.name} avance sur ${hookText.toLowerCase()} ${cite(hook as { id: string } | undefined)}. Ortal Consulting accompagne ce type de projet avec des consultants SAP disponibles rapidement. Seriez-vous ouvert à un échange de vingt minutes ? ${OPT_OUT}`,
    "",
    "Note courte :",
    `Projet SAP chez ${a.name} ${cite(hook as { id: string } | undefined)} : un consultant Ortal peut renforcer l'équipe dès le mois prochain. ${OPT_OUT}`,
  ].join("\n");

  return { summary, picture, need, angle, contacts, competition, questions, plan, drafts };
}
