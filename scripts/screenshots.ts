/**
 * Captures des pages à 1440 × 900 sur les données du seed, pour comparer avec docs/design/screens/*.png
 * (docs/design/README.md, « Definition of done for UI work »).
 *
 *   npm run screenshots                      # app sur http://localhost:3000, mois courant
 *   THEME=both npm run screenshots           # les deux thèmes : screenshots/<page>.png et screenshots/nc-<page>.png
 *
 * Chaque capture passe le contrôle de contraste d'axe (règle color-contrast) ; une violation fait échouer le script
 * (AXE=0 pour l'ignorer).
 *   BASE_URL=http://localhost:3999 MONTH=2026-12 npm run screenshots
 *
 * Comptes : ceux du seed (admin@ortal.fr / admin1234, alice@ortal.fr / alice1234), modifiables par
 * ADMIN_EMAIL, ADMIN_PASSWORD, CONSULTANT_EMAIL, CONSULTANT_PASSWORD. Sortie : screenshots/<page>.png.
 */
import { mkdirSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const now = new Date();
const MONTH = process.env.MONTH ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const ACCOUNTS = {
  admin: { email: process.env.ADMIN_EMAIL ?? "admin@ortal.fr", password: process.env.ADMIN_PASSWORD ?? "admin1234" },
  consultant: { email: process.env.CONSULTANT_EMAIL ?? "alice@ortal.fr", password: process.env.CONSULTANT_PASSWORD ?? "alice1234" },
};

function prevMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Opens the seed consultant's profile (Alice Martin) from the profiles list. */
async function aliceProfile(page: Page): Promise<string> {
  await page.goto(`${BASE_URL}/profiles`);
  const href = await page.locator('main a[href^="/profiles/"]', { hasText: "Alice Martin" }).first().getAttribute("href");
  if (!href) throw new Error("Alice Martin introuvable dans la liste des profils (seed ?)");
  return href;
}

/**
 * Pages to capture: file name (= name of the reference screen in docs/design/screens), account, and
 * either a fixed path or a function that finds it from the seed data.
 */
const PAGES: { name: string; as: keyof typeof ACCOUNTS | "anonymous"; path: string | ((page: Page) => Promise<string>); fullPage?: boolean }[] = [
  { name: "dashboard", as: "admin", path: "/dashboard" },
  { name: "dashboard-consultant", as: "consultant", path: "/dashboard" },
  { name: "activity", as: "consultant", path: `/activity/${MONTH}` },
  { name: "activity-admin", as: "admin", path: `/activity?month=${MONTH}` },
  { name: "consultant-profile", as: "admin", path: aliceProfile },
  {
    name: "cv-import",
    as: "admin",
    path: async (page) => {
      await page.goto(`${BASE_URL}${await aliceProfile(page)}`);
      const href = await page.locator("a", { hasText: "Vérifier les changements" }).first().getAttribute("href");
      if (!href) throw new Error("Aucun import de CV en attente pour Alice Martin (seed ?)");
      return href;
    },
  },
  { name: "signals", as: "admin", path: "/signals" },
  // WO-007: intermediary signals with an end client (chip, filter, « Client final probable » block)
  { name: "signals-end-client", as: "admin", path: "/signals?client=1", fullPage: true },
  // previous month: the current one has no validated days yet
  { name: "finance", as: "admin", path: `/finance?month=${prevMonth(MONTH)}` },
  {
    name: "opportunity",
    as: "admin",
    path: async (page) => {
      await page.goto(`${BASE_URL}/opportunities`);
      const href = await page.locator('main a[href^="/opportunities/"]').filter({ hasNotText: /Nouvelle/ }).first().getAttribute("href");
      if (!href) throw new Error("Aucune opportunité (seed ?)");
      return href;
    },
  },
  // pages restyled with tokens.css in WO-006 (no reference screen of their own)
  { name: "list-accounts", as: "admin", path: "/accounts" },
  { name: "list-opportunities", as: "admin", path: "/opportunities" },
  { name: "list-missions", as: "admin", path: "/missions" },
  { name: "list-profiles", as: "admin", path: "/profiles" },
  { name: "admin-users", as: "admin", path: "/admin/users" },
  { name: "admin-skills", as: "admin", path: "/admin/skills" },
  // WO-008: radar sources and resolution queue
  { name: "radar-sources", as: "admin", path: "/radar/sources", fullPage: true },
  { name: "radar-resolve", as: "admin", path: "/radar/resolve", fullPage: true },
  // WO-010: lead files (the latest finished one, the latest incomplete one) and the list
  { name: "leads", as: "admin", path: "/leads" },
  {
    name: "lead-file",
    as: "admin",
    fullPage: true,
    path: async (page) => {
      await page.goto(`${BASE_URL}/leads`);
      const rows = page.locator("main tbody tr");
      if (!(await rows.count())) throw new Error("aucun dossier");
      for (let i = 0; i < (await rows.count()); i++) {
        const href = await rows.nth(i).locator("a").first().getAttribute("href");
        await page.goto(`${BASE_URL}${href}`);
        if ((await page.textContent("main"))?.includes("Terminé")) return href!;
        await page.goto(`${BASE_URL}/leads`);
      }
      throw new Error("Aucun dossier terminé (lancer « Préparer le dossier » d'abord)");
    },
  },
  // WO-009: radar list, renewals, account radar tab
  { name: "radar", as: "admin", path: "/radar" },
  // WO-011: a question asked to the radar, and the heat weights
  {
    name: "radar-ask",
    as: "admin",
    path: async (page) => {
      await page.goto(`${BASE_URL}/radar`);
      await page.fill('input[name="q"]', "Quels contrats publics SAP finissent dans les 12 mois ?");
      await page.locator('form:has(input[name="q"]) button[type="submit"]').first().click();
      await page.waitForURL(/f=/);
      return new URL(page.url()).pathname + new URL(page.url()).search;
    },
  },
  { name: "radar-weights", as: "admin", path: "/radar/weights" },
  { name: "radar-renewals", as: "admin", path: "/radar/renewals" },
  {
    name: "account-radar",
    as: "admin",
    fullPage: true,
    path: async (page) => {
      await page.goto(`${BASE_URL}/radar`);
      const href = await page.locator('main tbody a[href*="tab=radar"]', { hasText: "Énergies du Sud" }).first().getAttribute("href");
      if (!href) throw new Error("Énergies du Sud absent du radar (seed ?)");
      return href;
    },
  },
  { name: "login", as: "anonymous", path: "/login" },
];

type ThemeId = "claude" | "not_claude";
const THEMES: ThemeId[] = process.env.THEME === "both" ? ["claude", "not_claude"] : process.env.THEME === "not_claude" ? ["not_claude"] : ["claude"];

/** Signed-in pages: the user's choice, switched with the sidebar button; signed-out pages: the « theme » cookie. */
async function ensureTheme(page: Page, theme: ThemeId) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme);
  if (current === theme) return;
  const btn = page.locator(".nav-theme-btn");
  if (await btn.count()) {
    await btn.first().click();
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme, { timeout: 15_000 });
  } else {
    await page.context().addCookies([{ name: "theme", value: theme, url: BASE_URL }]);
    await page.reload();
  }
}

async function login(browser: Browser, who: keyof typeof ACCOUNTS): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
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
    const only = process.argv.slice(2);
    const violations: string[] = [];
    for (const theme of THEMES) {
      for (const p of PAGES.filter((x) => !only.length || only.includes(x.name))) {
        const page =
          sessions.get(p.as) ??
          (p.as === "anonymous" ? await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage() : await login(browser, p.as));
        sessions.set(p.as, page);
        if (p.as === "anonymous") {
          await page.context().addCookies([{ name: "theme", value: theme, url: BASE_URL }]);
        } else {
          await ensureTheme(page, theme);
        }
        let path: string;
        try {
          path = typeof p.path === "string" ? p.path : await p.path(page);
        } catch (e) {
          console.log(`(${p.name} ignorée : ${e instanceof Error ? e.message.split("\n")[0] : e})`);
          continue;
        }
        await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        const file = `screenshots/${theme === "not_claude" ? "nc-" : ""}${p.name}.png`;
        await page.screenshot({ fullPage: !!p.fullPage, path: file });
        console.log(`${file}  ←  ${path} (${p.as === "anonymous" ? "sans session" : ACCOUNTS[p.as].email})`);
        if (process.env.AXE !== "0") {
          const r = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
          for (const v of r.violations) for (const n of v.nodes) violations.push(`${theme} ${p.name}: ${n.target.join(" ")} — ${n.any[0]?.message ?? v.help}`);
        }
      }
    }
    // signed-in users go back to the default theme
    for (const [as, page] of sessions) if (as !== "anonymous") await ensureTheme(page, "claude").catch(() => {});
    if (violations.length) {
      console.error(`\n${violations.length} contraste(s) insuffisant(s) :\n${violations.slice(0, 60).join("\n")}`);
      process.exitCode = 1;
    } else if (process.env.AXE !== "0") {
      console.log("\nContraste : aucune violation (axe, color-contrast).");
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
