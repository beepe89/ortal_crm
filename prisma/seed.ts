import { Prisma, PrismaClient } from "@prisma/client";
import { prefill } from "../lib/activity";
import { monthOf, shiftMonth } from "../lib/calendar";
import { readFileSync } from "node:fs";
import { saveFile } from "../lib/files";
import { vigilanceExpiry } from "../lib/compliance";
import { CV_MIMES, runImport } from "../lib/profile-import";
import { runMarketWatch } from "../lib/market/pipeline";
import { runJob } from "../lib/jobs/run";
import { randomBytes, scryptSync } from "crypto";

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  // sel aléatoire par mot de passe (verifyPassword relit le sel stocké : les anciens hashes restent valides)
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}

// Dates « jour » à minuit UTC, comme celles saisies dans l'app.
const today = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

async function main() {
  const sapSkills: [string, string][] = [
    ["S/4HANA Finance (FI)", "S/4HANA"],
    ["S/4HANA MM (achats)", "S/4HANA"],
    ["S/4HANA SD (ventes)", "S/4HANA"],
    ["S/4HANA PP (production)", "S/4HANA"],
    ["SAP SuccessFactors", "HCM"],
    ["SAP BTP", "Plateforme"],
    ["SAP Fiori / UX", "UX"],
    ["Gestion de projet SAP", "PMO"],
    ["Conduite du changement", "PMO"],
    ["ABAP", "Technique"],
  ];

  const skills = new Map<string, string>();
  for (const [name, category] of sapSkills) {
    const s = await prisma.skill.upsert({
      where: { name_category: { name, category } },
      create: { name, category },
      update: {},
    });
    skills.set(name, s.id);
  }
  const skillId = (name: string) => skills.get(name)!;

  const admin = await prisma.user.upsert({
    where: { email: "admin@ortal.fr" },
    create: {
      email: "admin@ortal.fr",
      name: "Admin Ortal",
      role: "ADMIN",
      passwordHash: hashPassword("admin1234"),
    },
    update: {},
  });

  const commercial = await prisma.user.upsert({
    where: { email: "commercial@ortal.fr" },
    create: {
      email: "commercial@ortal.fr",
      name: "Claire Commercial",
      role: "COMMERCIAL",
      passwordHash: hashPassword("commercial1234"),
    },
    update: {},
  });

  async function ensureConsultant(
    email: string,
    name: string,
    title: string,
    seniority: "JUNIOR" | "CONFIRMED" | "SENIOR" | "MANAGER" | "PARTNER",
    location: string,
    dailyRate: number,
    skillLevels: Record<string, number>,
  ) {
    const user = await prisma.user.upsert({
      where: { email },
      create: {
        email,
        name,
        role: "CONSULTANT",
        passwordHash: hashPassword(email.split("@")[0] + "1234"),
      },
      update: {},
    });
    return prisma.consultant.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        title,
        seniority,
        location,
        targetRate: dailyRate,
        skills: {
          create: Object.entries(skillLevels).map(([skillName, level]) => ({
            skillId: skillId(skillName),
            level,
          })),
        },
      },
      update: {},
    });
  }

  const c1 = await ensureConsultant(
    "alice@ortal.fr", "Alice Martin", "Cheffe de projet S/4HANA", "SENIOR", "Paris", 900,
    { "S/4HANA Finance (FI)": 4, "Gestion de projet SAP": 4, "Conduite du changement": 3, "SAP Fiori / UX": 2 },
  );
  const c2 = await ensureConsultant(
    "bob@ortal.fr", "Bob Dupont", "Expert fonctionnel MM", "CONFIRMED", "Lyon", 750,
    { "S/4HANA MM (achats)": 4, "S/4HANA SD (ventes)": 3, "ABAP": 1 },
  );
  const c3 = await ensureConsultant(
    "chloe@ortal.fr", "Chloé Bernard", "Consultante SuccessFactors", "JUNIOR", "Paris", 550,
    { "SAP SuccessFactors": 3, "Conduite du changement": 2 },
  );

  const ensureAccount = async (name: string, data: Omit<Prisma.AccountUncheckedCreateInput, "name">) =>
    (await prisma.account.findFirst({ where: { name } })) ?? prisma.account.create({ data: { name, ...data } });

  const retail = await ensureAccount("RetailCo", {
    status: "CLIENT", sector: "Distribution", city: "Lille", siren: "552100554", ownerId: commercial.id,
    contacts: {
      create: [
        { firstName: "Hélène", lastName: "Morel", jobTitle: "DSI", email: "h.morel@retailco.example" },
        { firstName: "Marc", lastName: "Petit", jobTitle: "Responsable achats IT", email: "m.petit@retailco.example" },
        { firstName: "Sophie", lastName: "Garnier", jobTitle: "Directrice financière" },
      ],
    },
  });
  await ensureAccount("Énergies du Sud", {
    status: "PROSPECT", sector: "Énergie", city: "Marseille", siren: "538214790", ownerId: commercial.id,
    contacts: { create: [{ firstName: "Karim", lastName: "Benali", jobTitle: "Directeur SI", phone: "04 91 00 00 00" }] },
  });
  const retailContacts = await prisma.contact.findMany({ where: { accountId: retail.id } });
  const contact = (last: string) => retailContacts.find((c) => c.lastName === last)!.id;

  // Liens d'incentive : Alice a apporté Bob au cabinet et mentore Chloé.
  if ((await prisma.consultantSponsorship.count()) === 0) {
    await prisma.consultantSponsorship.createMany({
      data: [
        { consultantId: c2.id, sponsorId: c1.id, type: "APPORTEUR", startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"), sharePercent: 10, notes: "Cooptation : 10 % la première année" },
        { consultantId: c3.id, sponsorId: c1.id, type: "MENTOR", startDate: new Date("2026-09-01T00:00:00Z"), sharePercent: 5 },
      ],
    });
  }

  const opp = await prisma.opportunity.create({
    data: {
      title: "Migration S/4HANA — Grand compte retail",
      accountId: retail.id,
      description: "Migration brownfield vers S/4HANA 2023, périmètre FI/MM/SD.",
      stage: "PROPOSAL",
      estimatedAmount: 850000,
      probability: 60,
      source: "Appel d'offres",
      durationMonths: 12,
      ownerId: commercial.id,
      contacts: {
        create: [
          { contactId: contact("Morel"), role: "DECISION_MAKER" },
          { contactId: contact("Petit"), role: "BUYER" },
          { contactId: contact("Garnier"), role: "BUSINESS_SPONSOR" },
        ],
      },
      requiredSkills: {
        create: [
          { skillId: skillId("S/4HANA Finance (FI)"), levelRequired: 4, headcount: 1 },
          { skillId: skillId("S/4HANA MM (achats)"), levelRequired: 3, headcount: 2 },
          { skillId: skillId("Gestion de projet SAP"), levelRequired: 3, headcount: 1 },
        ],
      },
    },
  });

  // Staffings démarrés le mois précédent : un compte rendu validé (mois passé) et un brouillon (mois courant).
  const currentMonth = monthOf(today());
  const previousMonth = shiftMonth(currentMonth, -1);
  const twoMonthsAgo = shiftMonth(currentMonth, -2);

  const mission = await prisma.mission.create({
    data: {
      title: "Cadrage migration S/4HANA RetailCo",
      accountId: retail.id,
      contacts: { create: [{ contactId: contact("Morel"), role: "CLIENT_PM" }] },
      description: "Phase de cadrage et chiffrage.",
      status: "ACTIVE",
      startDate: twoMonthsAgo,
      budget: 120000,
      managerId: admin.id,
      opportunityId: opp.id,
      staffings: {
        create: [
          { consultantId: c1.id, role: "Cheffe de projet", allocation: 60, startDate: twoMonthsAgo, sellRate: 900, consultantRate: 720 },
          { consultantId: c2.id, role: "Expert MM", allocation: 100, startDate: twoMonthsAgo, sellRate: 750, consultantRate: 600 },
        ],
      },
    },
  });

  const staffings = await prisma.staffing.findMany({ where: { missionId: mission.id } });
  for (const c of [c1, c2]) {
    const own = staffings.filter((st) => st.consultantId === c.id);
    // two previous months: pre-filled then validated by the admin (finance history, WO-005)
    for (const m of [twoMonthsAgo, previousMonth]) {
    const past = prefill(m, own, []).entries;
    await prisma.activityReport.create({
      data: {
        consultantId: c.id,
        month: m,
        status: "VALIDATED",
        submittedAt: new Date(),
        submittedById: c.userId,
        validatedAt: new Date(),
        validatedById: admin.id,
        entries: { create: past.map((e) => ({ date: e.date, kind: e.kind, staffingId: e.staffingId, days: e.days })) },
      },
    });
    }
    // mois courant : brouillon avec la première semaine ouvrée remplie
    const firstWeek = prefill(currentMonth, own, []).entries.slice(0, 5);
    await prisma.activityReport.create({
      data: {
        consultantId: c.id,
        month: currentMonth,
        status: "DRAFT",
        entries: { create: firstWeek.map((e) => ({ date: e.date, kind: e.kind, staffingId: e.staffingId, days: e.days })) },
      },
    });
  }

  // ---------------------------------------------------------------- WO-002: contracts, suppliers, compliance, CV import
  await prisma.consultant.update({ where: { id: c3.id }, data: { contractType: "EMPLOYEE", dailyCost: 380 } });

  // ---------------------------------------------------------------- WO-005: a fixed-price mission with three milestones
  if (!(await prisma.mission.findFirst({ where: { billingType: "FIXED_PRICE" } }))) {
    const mutuelle = await ensureAccount("Mutuelle Horizon", { status: "CLIENT", sector: "Assurance", city: "Nantes", ownerId: commercial.id });
    const fp = await prisma.mission.create({
      data: {
        title: "Déploiement SuccessFactors — forfait",
        accountId: mutuelle.id,
        status: "ACTIVE",
        billingType: "FIXED_PRICE",
        fixedAmount: 24000,
        startDate: twoMonthsAgo,
        endDate: new Date(shiftMonth(currentMonth, 0).getTime() - 86_400_000),
        managerId: admin.id,
        staffings: { create: [{ consultantId: c3.id, role: "Consultante SuccessFactors", allocation: 100, startDate: twoMonthsAgo, endDate: new Date(currentMonth.getTime() - 86_400_000) }] },
        milestones: {
          create: [
            { label: "Cadrage validé", amount: 8000, dueDate: new Date(twoMonthsAgo.getTime() + 27 * 86_400_000), status: "INVOICED" },
            { label: "Paramétrage livré", amount: 8000, dueDate: new Date(previousMonth.getTime() + 27 * 86_400_000), status: "INVOICED" },
            { label: "Recette et bascule", amount: 8000, dueDate: new Date(currentMonth.getTime() + 20 * 86_400_000), status: "PLANNED" },
          ],
        },
      },
      include: { staffings: true },
    });
    for (const m of [twoMonthsAgo, previousMonth]) {
      const days = prefill(m, fp.staffings, []).entries;
      await prisma.activityReport.upsert({
        where: { consultantId_month: { consultantId: c3.id, month: m } },
        create: {
          consultantId: c3.id, month: m, status: "VALIDATED", submittedAt: new Date(), submittedById: c3.userId, validatedAt: new Date(), validatedById: admin.id,
          entries: { create: days.map((e) => ({ date: e.date, kind: e.kind, staffingId: e.staffingId, days: e.days })) },
        },
        update: {},
      });
    }
  }
  const aliasOf: [string, string][] = [
    ["sap sd", "S/4HANA SD (ventes)"],
    ["s/4hana sales", "S/4HANA SD (ventes)"],
    ["sap mm", "S/4HANA MM (achats)"],
    ["sap pp", "S/4HANA PP (production)"],
    ["sap fi", "S/4HANA Finance (FI)"],
    ["sap fi-co", "S/4HANA Finance (FI)"],
    ["sap fiori", "SAP Fiori / UX"],
  ];
  for (const [alias, name] of aliasOf) {
    await prisma.skillAlias.upsert({ where: { alias }, create: { alias, skillId: skillId(name) }, update: {} });
  }
  const t = today();
  const plusDays = (n: number) => new Date(t.getTime() + n * 86_400_000);
  const plusMonths = (n: number) => new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + n, t.getUTCDate()));
  // a tiny placeholder PDF stands for the scanned documents of the demo
  const placeholderPdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  const suppliers = [
    {
      consultantId: c1.id, companyName: "AM CONSEIL", legalForm: "SASU", siren: "912345674", siret: "91234567400017",
      vatNumber: "FR00912345674", address: "12 rue des Canuts (fictive), 69004 Lyon", paymentTermsDays: 45,
      contractStart: plusMonths(-9), contractEnd: plusMonths(3), sirenVerifiedAt: new Date(),
      docs: [
        { type: "URSSAF_VIGILANCE" as const, issuedAt: plusMonths(-3), verified: true },
        { type: "REGISTRATION_PROOF" as const, issuedAt: plusMonths(-3), expiresAt: null },
        { type: "RC_PRO_INSURANCE" as const, issuedAt: plusMonths(-11), expiresAt: plusDays(25) },
        { type: "FRAMEWORK_CONTRACT" as const, issuedAt: plusMonths(-9), expiresAt: plusMonths(3) },
      ],
    },
    {
      consultantId: c2.id, companyName: "BD SAP SERVICES", legalForm: "EURL", siren: "923456781", siret: "92345678100012",
      vatNumber: null, address: "8 place Imaginaire, 69003 Lyon", paymentTermsDays: 30,
      contractStart: plusMonths(-14), contractEnd: null, sirenVerifiedAt: null,
      docs: [
        { type: "URSSAF_VIGILANCE" as const, issuedAt: plusMonths(-7), verified: false },
        { type: "RC_PRO_INSURANCE" as const, issuedAt: plusMonths(-2), expiresAt: plusMonths(10) },
      ],
    },
  ];
  for (const { docs, ...sp } of suppliers) {
    const supplier = await prisma.supplierProfile.upsert({ where: { consultantId: sp.consultantId }, create: sp, update: {} });
    if ((await prisma.complianceDocument.count({ where: { supplierId: supplier.id } })) > 0) continue;
    for (const d of docs) {
      const file = await saveFile(placeholderPdf, { originalName: `${d.type.toLowerCase()}.pdf`, mime: "application/pdf", uploadedById: admin.id });
      await prisma.complianceDocument.create({
        data: {
          supplierId: supplier.id, type: d.type, issuedAt: d.issuedAt, fileId: file.id,
          expiresAt: d.type === "URSSAF_VIGILANCE" ? vigilanceExpiry(d.issuedAt) : (d as { expiresAt?: Date | null }).expiresAt ?? null,
          verifiedById: (d as { verified?: boolean }).verified ? admin.id : null,
          verifiedAt: (d as { verified?: boolean }).verified ? new Date() : null,
        },
      });
    }
  }
  // Alice's LinkedIn export, read (fake LLM without a key) and waiting for review
  if ((await prisma.profileImport.count({ where: { consultantId: c1.id } })) === 0) {
    await runImport({
      bytes: readFileSync("tests/fixtures/cv/alice-martin-linkedin.pdf"),
      fileName: "Profile.pdf",
      mime: CV_MIMES.pdf,
      consultantId: c1.id,
      userId: admin.id,
    });
  }

  // ---------------------------------------------------------------- WO-004: market watch
  if ((await prisma.watchQuery.count()) === 0) {
    await prisma.watchQuery.createMany({
      data: [
        { label: "SAP S/4HANA", keywords: "SAP S/4HANA", contractTypes: [] },
        { label: "SAP SD / MM / PP", keywords: "SAP SD MM PP", contractTypes: [] },
        { label: "SAP FI CO", keywords: "SAP FI CO", contractTypes: [] },
        { label: "SAP SuccessFactors", keywords: "SAP SuccessFactors", contractTypes: [] },
        { label: "SAP CCM", keywords: "SAP CCM", contractTypes: ["CDI", "Mission / freelance"] },
      ],
    });
  }
  // one run over the job fixtures: demo data stays fictional and offline (fake sources, directory and LLM)
  if ((await prisma.marketSignal.count()) === 0) {
    const saved = { lookup: process.env.COMPANY_LOOKUP, llm: process.env.LLM_PROVIDER };
    process.env.COMPANY_LOOKUP = "fake";
    process.env.LLM_PROVIDER = "fake";
    const sources = (await import("../lib/market/sources")).ALL_SOURCES.map((s) => ({ ...s, mode: () => "fake" as const }));
    const run = await runJob("market_watch", (now) => runMarketWatch(now, { sources }), { trigger: "manual" });
    const stats = run.stats;
    for (const [k, v] of [["COMPANY_LOOKUP", saved.lookup], ["LLM_PROVIDER", saved.llm]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    console.log("Market watch:", stats);
    // WO-007: one end client confirmed (Altimea names Énergies du Sud; the Freelance.com offer of the same mission follows)
    const named = await prisma.endClientGuess.findFirst({ where: { posting: { companyRaw: "Altimea Conseil" }, method: "NAMED" } });
    if (named) await (await import("../lib/market/end-client")).confirmGuess(named.id, commercial.id);
  }

  // ---------------------------------------------------------------- WO-008: radar sources (feeds checked on 2026-12-18)
  if ((await prisma.radarSource.count()) === 0) {
    const terms = ["SAP", "S/4HANA", "progiciel de gestion intégré", "ERP"];
    const feeds: [string, string][] = [
      ["LeMagIT", "https://www.lemagit.fr/rss/ContentSyndication.xml"],
      ["Le Monde Informatique", "https://www.lemondeinformatique.fr/rss.xml"],
      ["Silicon.fr", "https://www.silicon.fr/feed"],
      ["ZDNet.fr", "https://www.zdnet.fr/feeds/rss/actualites/"],
      ["ChannelNews", "https://www.channelnews.fr/feed"],
      ["SAP News Center France", "https://news.sap.com/france/feed/"],
      ["USF (Club des utilisateurs SAP francophones)", "https://www.usf.fr/feed/"],
      ["IT for Business", "https://www.itforbusiness.fr/feed"],
      ["Solutions Numériques", "https://www.solutions-numeriques.com/feed/"],
    ];
    await prisma.radarSource.createMany({
      data: [
        { kind: "JOB_POSTING", label: "Offres d'emploi (veille)", config: {} },
        { kind: "BOAMP", label: "BOAMP — marchés publics français", config: { terms } },
        { kind: "TED", label: "TED — marchés européens (acheteurs français)", config: { terms } },
        { kind: "DECP", label: "DECP — marchés attribués", config: { terms: ["SAP"] } },
        { kind: "BODACC", label: "BODACC — fusions, cessions, procédures", config: {} },
        ...feeds.map(([label, url]) => ({ kind: "PRESS" as const, label, config: { url, fetchArticle: false } })),
        { kind: "PRESS" as const, label: "GDELT — presse française", config: { gdelt: true, query: '(S4HANA OR "SAP ECC" OR "SAP S/4HANA" OR SuccessFactors OR "ERP SAP") sourcecountry:FR', fetchArticle: false } },
      ],
    });
  }
  // one radar run on the recorded responses: demo data stays fictional and offline
  if ((await prisma.evidence.count()) === 0) {
    const saved = { lookup: process.env.COMPANY_LOOKUP, llm: process.env.LLM_PROVIDER, demo: process.env.RADAR_DEMO };
    process.env.COMPANY_LOOKUP = "fake";
    process.env.LLM_PROVIDER = "fake";
    process.env.RADAR_DEMO = "true";
    const { runRadarCollect } = await import("../lib/radar/collect");
    const run = await runJob("radar_collect", runRadarCollect, { trigger: "manual" });
    for (const [k, v] of [["COMPANY_LOOKUP", saved.lookup], ["LLM_PROVIDER", saved.llm], ["RADAR_DEMO", saved.demo]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    console.log("Radar:", run.stats);
  }

  console.log("Seed OK:", {
    admin: admin.email,
    commercial: commercial.email,
    consultants: ["alice@ortal.fr", "bob@ortal.fr", "chloe@ortal.fr"],
    opportunity: opp.title,
    mission: mission.title,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
