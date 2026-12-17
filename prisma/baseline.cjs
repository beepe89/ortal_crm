// Transition depuis "prisma db push" : une base qui contient déjà les tables mais aucun
// historique de migrations est marquée comme étant à jour jusqu'à 0_init, pour que
// "migrate deploy" n'applique que les migrations suivantes. Sans effet ensuite.
const { PrismaClient } = require("@prisma/client");

(async () => {
  const prisma = new PrismaClient();
  try {
    const [row] = await prisma.$queryRawUnsafe(
      `SELECT to_regclass('public."User"') IS NOT NULL AS has_tables,
              to_regclass('public."_prisma_migrations"') IS NOT NULL AS has_history`,
    );
    process.stdout.write(row.has_tables && !row.has_history ? "baseline" : "ok");
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
