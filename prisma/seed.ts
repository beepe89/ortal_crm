import { PrismaClient } from "@prisma/client";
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
  await ensureConsultant(
    "chloe@ortal.fr", "Chloé Bernard", "Consultante SuccessFactors", "JUNIOR", "Paris", 550,
    { "SAP SuccessFactors": 4, "Conduite du changement": 3 },
  );

  const opp = await prisma.opportunity.create({
    data: {
      title: "Migration S/4HANA — Grand compte retail",
      client: "RetailCo",
      description: "Migration brownfield vers S/4HANA 2023, périmètre FI/MM/SD.",
      stage: "PROPOSAL",
      estimatedAmount: 850000,
      probability: 60,
      source: "Appel d'offres",
      durationMonths: 12,
      ownerId: commercial.id,
      requiredSkills: {
        create: [
          { skillId: skillId("S/4HANA Finance (FI)"), levelRequired: 5, headcount: 1 },
          { skillId: skillId("S/4HANA MM (achats)"), levelRequired: 4, headcount: 2 },
          { skillId: skillId("Gestion de projet SAP"), levelRequired: 4, headcount: 1 },
        ],
      },
    },
  });

  const mission = await prisma.mission.create({
    data: {
      title: "Cadrage migration S/4HANA RetailCo",
      client: "RetailCo",
      description: "Phase de cadrage et chiffrage.",
      status: "ACTIVE",
      startDate: today(),
      budget: 120000,
      managerId: admin.id,
      opportunityId: opp.id,
      staffings: {
        create: [
          { consultantId: c1.id, role: "Cheffe de projet", allocation: 60, startDate: today(), dailyRate: 900 },
          { consultantId: c2.id, role: "Expert MM", allocation: 100, startDate: today(), dailyRate: 750 },
        ],
      },
    },
  });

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
