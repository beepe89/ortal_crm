import { Prisma, PrismaClient } from "@prisma/client";
import { prefill } from "../lib/activity";
import { monthOf, shiftMonth } from "../lib/calendar";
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
        dailyRate,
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
    { "S/4HANA Finance (FI)": 5, "Gestion de projet SAP": 5, "Conduite du changement": 4, "SAP Fiori / UX": 3 },
  );
  const c2 = await ensureConsultant(
    "bob@ortal.fr", "Bob Dupont", "Expert fonctionnel MM", "CONFIRMED", "Lyon", 750,
    { "S/4HANA MM (achats)": 5, "S/4HANA SD (ventes)": 4, "ABAP": 2 },
  );
  const c3 = await ensureConsultant(
    "chloe@ortal.fr", "Chloé Bernard", "Consultante SuccessFactors", "JUNIOR", "Paris", 550,
    { "SAP SuccessFactors": 4, "Conduite du changement": 3 },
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
    status: "PROSPECT", sector: "Énergie", city: "Marseille", ownerId: commercial.id,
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
          { skillId: skillId("S/4HANA Finance (FI)"), levelRequired: 5, headcount: 1 },
          { skillId: skillId("S/4HANA MM (achats)"), levelRequired: 4, headcount: 2 },
          { skillId: skillId("Gestion de projet SAP"), levelRequired: 4, headcount: 1 },
        ],
      },
    },
  });

  // Staffings démarrés le mois précédent : un compte rendu validé (mois passé) et un brouillon (mois courant).
  const currentMonth = monthOf(today());
  const previousMonth = shiftMonth(currentMonth, -1);

  const mission = await prisma.mission.create({
    data: {
      title: "Cadrage migration S/4HANA RetailCo",
      accountId: retail.id,
      contacts: { create: [{ contactId: contact("Morel"), role: "CLIENT_PM" }] },
      description: "Phase de cadrage et chiffrage.",
      status: "ACTIVE",
      startDate: previousMonth,
      budget: 120000,
      managerId: admin.id,
      opportunityId: opp.id,
      staffings: {
        create: [
          { consultantId: c1.id, role: "Cheffe de projet", allocation: 60, startDate: previousMonth, dailyRate: 900 },
          { consultantId: c2.id, role: "Expert MM", allocation: 100, startDate: previousMonth, dailyRate: 750 },
        ],
      },
    },
  });

  const staffings = await prisma.staffing.findMany({ where: { missionId: mission.id } });
  for (const c of [c1, c2]) {
    const own = staffings.filter((st) => st.consultantId === c.id);
    // mois précédent : pré-rempli puis validé par l'admin
    const past = prefill(previousMonth, own, []).entries;
    await prisma.activityReport.create({
      data: {
        consultantId: c.id,
        month: previousMonth,
        status: "VALIDATED",
        submittedAt: new Date(),
        submittedById: c.userId,
        validatedAt: new Date(),
        validatedById: admin.id,
        entries: { create: past.map((e) => ({ date: e.date, kind: e.kind, staffingId: e.staffingId, days: e.days })) },
      },
    });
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
