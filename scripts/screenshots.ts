/**
 * Captures des pages à 1440 × 900 sur les données du seed, pour comparer avec docs/design/screens/*.png
 * (docs/design/README.md, « Definition of done for UI work »).
 *
 *   npm run screenshots                      # app sur http://localhost:3000, mois courant
 *   BASE_URL=http://localhost:3999 MONTH=2026-12 npm run screenshots
 *
 * Comptes : ceux du seed (admin@ortal.fr / admin1234, alice@ortal.fr / alice1234), modifiables par
 * ADMIN_EMAIL, ADMIN_PASSWORD, CONSULTANT_EMAIL, CONSULTANT_PASSWORD. Sortie : screenshots/<page>.png.
 */
import { mkdirSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const now = new Date();
const MONTH = process.env.MONTH ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const ACCOUNTS = {
  admin: { email: process.env.ADMIN_EMAIL ?? "admin@ortal.fr", password: process.env.ADMIN_PASSWORD ?? "admin1234" },
  consultant: { email: process.env.CONSULTANT_EMAIL ?? "alice@ortal.fr", password: process.env.CONSULTANT_PASSWORD ?? "alice1234" },
};

/** Pages à capturer : nom du fichier (= nom de l'écran de référence), compte, chemin. */
const PAGES: { name: string; as: keyof typeof ACCOUNTS; path: string }[] = [
  { name: "activity", as: "consultant", path: `/activity/${MONTH}` },
  { name: "activity-admin", as: "admin", path: `/activity?month=${MONTH}` },
];

async function login(browser: Browser, who: keyof typeof ACCOUNTS): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(`${BASE_URL}/login`);
  await page.fill("#email", ACCOUNTS[who].email);
  await page.fill("#password", ACCOUNTS[who].password);
  await page.click(".login-wrap form button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 });
  if (page.url().includes("/account/password")) {
    throw new Error(`${ACCOUNTS[who].email} doit changer son mot de passe : utilisez un compte du seed.`);
  }
  return page;
}

async function main() {
  mkdirSync("screenshots", { recursive: true });
  const browser = await chromium.launch();
  const sessions = new Map<string, Page>();
  try {
    for (const p of PAGES) {
      const page = sessions.get(p.as) ?? (await login(browser, p.as));
      sessions.set(p.as, page);
      await page.goto(`${BASE_URL}${p.path}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      const file = `screenshots/${p.name}.png`;
      await page.screenshot({ path: file });
      console.log(`${file}  ←  ${p.path} (${ACCOUNTS[p.as].email})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
