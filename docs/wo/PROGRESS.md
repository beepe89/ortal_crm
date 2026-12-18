# Unattended run — progress log

Run started 2026-12-18 (night). Rules: `docs/wo/README.md`. This file is committed on every WO branch; the latest branch has the full log.

## Branch chain

| Order | Branch | PR base | PR |
| --- | --- | --- | --- |
| 0 | `feat/edition-profils-missions-tutoiement` (profile and mission editing, "tu" everywhere; requested before the run) | `main` | #11 |
| 1 | `feat/wo-002-profiles-cv-import` | `feat/edition-profils-missions-tutoiement` | #12 |
| 2 | `feat/wo-003-worker-reminders` | `feat/wo-002-profiles-cv-import` | #13 |
| 3 | `feat/wo-004-market-watch` | `feat/wo-003-worker-reminders` | #14 |
| 4 | `feat/wo-005-rates-margin` | `feat/wo-004-market-watch` | #15 |
| 5 | `feat/wo-006-dashboard-ui` | `feat/wo-005-rates-margin` | #16 |

## Run-level decisions

- **WO-002 starts from PR #11's branch instead of `main`.** PR #11 (profile and mission editing, informal "tu" in the UI) was finished right before the run; WO-002 rebuilds the same profile page, so branching from `main` would create conflicts at merge time. PR #11 merged `main` (WO docs), so each PR still shows only its own changes. Merge order: #11, then WO-002 … WO-006.

## Log

### WO-002 — done (PR opened, not merged)

Done: migration `3_20261218_profiles_suppliers`; `lib/llm` (Anthropic SDK structured outputs + fake from fixtures); `lib/files` + `/files/[id]`; `lib/companies` (live keyless API, fake in tests); `lib/profile-import` pipeline; `lib/compliance`, `lib/availability`, `lib/profile-access`; profile page rebuilt after `consultant-profile`; supplier form with SIREN lookup; compliance upload/verify; CV import upload + review after `cv-import`; "Créer depuis un CV"; profiles list (contract chip, compliance dot, filter); seed + fixtures (synthetic PDF/DOCX CVs, fake LLM answers, two companies); captures `consultant-profile`, `cv-import`.
Tests: vitest 79; e2e 37/37 (acceptance criteria and rights); regression suites re-run.
Key decisions (details in the PR): `SkillProposal` model for pending off-catalogue skills; new profile from a CV creates the account with a temporary password; supplier and compliance details visible to ADMIN and the consultant only; `server-only` removed from shared libs so the seed and the worker can import them; fixtures shipped in the image so demo mode works without a key.
Not done: no live smoke test of the Anthropic API or the company directory (no key, network calls forbidden in tests).

### WO-003 — done (PR opened, not merged)

Done: migration `3_20261218_worker_notifications` (`JobRun`, `Notification`); worker service (node-cron, Europe/Paris, advisory lock, `JobRun`); `npm run job -- <name> --now <date>`; notification channels email / dev-mail (.eml) / memory with `dedupKey`; reminder job M−5/M−2/M+1 + M+3 escalation (incl. freelancers without a valid vigilance certificate); rejection email; `lib/activity-checks.ts` C1–C6 wired into save/submit, the "Contrôles" block, the admin warnings column and bulk validation; compliance job (D−30, D−7, lapse); cleanup job; `/admin/jobs`; "Relances automatiques" card; captures `activity`, `activity-admin`.
Tests: vitest 98; e2e 28/28 (jobs replayed at fixed dates in the worker container); regression suites re-run.
Key decisions (details in the PR): weekend/holiday cells clickable on billable rows only, so C3 can happen (departs from the design README rule — to validate); missed reminders are not sent late; worker built from a dedicated Dockerfile target; Paris calendar day for jobs.
Not done: no real SMTP test; C7 with WO-005.

### WO-004 — done (PR opened, not merged)

Done: migration `3_20261218_market_watch`; sources France Travail and Adzuna (live with keys, fixtures otherwise; mapping isolated); pipeline (pre-filter, cross-source de-dup, LLM enrichment `job-enrich@1` cached by content hash, company resolution, aggregation per company and kind, one-line summary `signal-summary@1`, scored breakdown); jobs `market_watch` 06:00, `digest` Monday 08:00, posting purge in cleanup; `/signals` after `signals.*` with convert / ignore / snooze / watch; `/signals/queries`; sidebar badge; precision line; availability column in the opportunity pre-matching; seed runs the pipeline on fixtures (8 signals); captures `signals`, `opportunity`.
Tests: vitest 112; e2e 36/36 (incl. 0 LLM call on re-run, one entry for a cross-source duplicate, double conversion refused, one PROSPECT account); regression suites re-run.
Key decisions (details in the PR): `companyKey` + unique (companyKey, kind); intermediary keeps the named end clients on its own signal (no second signal); dismissed stays dismissed; conversion claims the signal with a conditional update.
Not done: no live call to France Travail / Adzuna / the LLM (no keys) — mapping functions to check with real keys; contract-type filters not sent to the APIs.

### WO-005 — done (PR opened, not merged)

Done: migration `3_20261218_rates_margin` (RENAME COLUMN dailyRate → sellRate / targetRate, consultantRate, dailyCost, BillingType, fixedAmount, BillingMilestone, CHECKs > 0; 0 → NULL) and `scripts/check-rates-migration.sh` (pre-migration snapshot); `lib/margin.ts` (cost rate, activation rules, actuals, forecast, idle cost, periods); `lib/rates-access.ts` (who sees what + redaction) applied in loaders and actions; consultants confined to dashboard, activity and own profile; `/finance` after `finance.*` with XLSX export; mission page billing, milestones, rates editor (negative-margin confirmation, `staffing.rate_change` audit), margin to date and 80 % warning; staffing form pre-fill; employee daily cost on the profile; F1 export columns; C7 (ADMIN only); seed (rates, employee cost, fixed-price mission with milestones, two validated months); capture `finance`.
Tests: vitest 129; migration snapshot script OK; e2e 35/35 (incl. no sell rate / cost / margin in any consultant page, RSC payload or action response; finance total = SQL recomputation); regression suites re-run (test expectations updated for the renamed field and the consultant redirects).
Key decisions (details in the PR): consultants can no longer open missions / opportunities / accounts / other profiles by URL; fixed-price mission = one finance row; margin recomputed from current rates (no snapshot).
Not done: margin snapshot per month; invoicing (D9).

### WO-006 — done (PR opened, not merged)

Done: `/dashboard` after `dashboard.*` (`lib/dashboard.ts`: KPIs, "À traiter", pipeline, best signals, availability; global search `/api/search`; "Relancer maintenant" with same-day skip); consultant dashboard; opportunity page after `opportunity.*` (AI origin chip, stepper with next-stage button, key figures, pre-matching with availability and "Proposer", needs, contacts, history); restyle of accounts, contacts, missions, opportunities (stage filter), admin users, login; e2e scripts committed under `tests/e2e/`; captures `dashboard`, `dashboard-consultant`, `opportunity` and one per restyled page.
Tests: vitest 131; e2e 25/25 (KPI values and "À traiter" items checked against SQL; commercial sees no amount; no second reminder the same day); every regression suite green.

---

## Wake-up summary (2026-12-18)

All five work orders are done. Each has its own PR, stacked and not merged. Nothing was deployed, `main` was not touched, and the production database and `.env` were not touched.

### PRs, in merge order

1. **#11**: profile and mission editing, "tu" everywhere. Requested before the run.
2. **#12**: WO-002, contract type, supplier record, compliance, CV import (F4).
3. **#13**: WO-003, worker, reminders, notifications, checks C1–C6 (F2).
4. **#14**: WO-004, market watch and AI signals (F5).
5. **#15**: WO-005, dual rates, margin, fixed-price missions (F3).
6. **#16**: WO-006, dashboard, opportunity page, restyle.

Each PR targets the previous branch, so merge them in this order. GitHub retargets the next PR when its base branch is merged and deleted.

Before deploying, check these on the server:
- new `.env` variables (all optional):
  - SMTP: `SMTP_*`, `MAIL_FROM`, `APP_BASE_URL`;
  - `ANTHROPIC_API_KEY`, `LLM_MODEL`;
  - `FRANCE_TRAVAIL_*`, `ADZUNA_*`;
  - `REMINDER_*`, `LLM_PRICE_*`;
- the new `worker` service;
- the `ortal-uploads` and `ortal-mail` volumes.

Without keys, the AI, the job sources and the company directory run in demo mode on fixtures, and emails become `.eml` files.

### What could not be done

- **No live call to the external APIs**: Anthropic, France Travail, Adzuna, recherche-entreprises. There are no keys here, and tests must not use the network. Each mapping is isolated in one function, listed in its PR (`mapFranceTravail`, `mapAdzuna`, `mapCompany`). The prompts `cv-extract@1`, `job-enrich@1` and `signal-summary@1` were never run against the real model.
- **No real SMTP test**: the `dev-mail` channel (`.eml`) is the one exercised.
- **Not built because the spec does not cover them**:
  - margin snapshots: past months are recomputed from current rates;
  - document request by email ("Demander" on the dashboard);
  - invoicing (D9).

### Decisions to validate (details in each PR)

1. **WO-005: consultants can no longer open missions, opportunities, accounts, contacts or other consultants' profiles by URL.** They keep their dashboard, their activity and their own profile. Before, those pages only required a login, so the client rate was visible to a consultant who knew a mission URL.
2. **WO-003: weekend and public-holiday cells are clickable on billable rows** (still greyed), so C3 can happen. This departs from the design README rule "not clickable".
3. **WO-004: an intermediary's signal carries the end clients it names**; no second signal is created for those clients. A dismissed company stays dismissed when new offers arrive.
4. **WO-005**:
   - a fixed-price mission is one row in `/finance`;
   - the migration turns rates of 0 into NULL;
   - the `/finance` subtitle says "jours validés" (spec), not "validés et soumis" (reference picture).
5. **WO-002**:
   - a `SkillProposal` model holds off-catalogue skills until an ADMIN decides;
   - a profile created from a CV gets an account with a temporary password, reset from Administration;
   - supplier and compliance details are visible to ADMIN and the consultant only.
6. **WO-006**:
   - MANAGER gets the staff dashboard without margin and signals;
   - COMMERCIAL sees the margin in % and, under "À traiter", only staffing ends;
   - the LEAD stage keeps the label "Prospect".

### Test kit

- `npm test`: 131 unit tests.
- `npm run build` OK on every branch.
- `scripts/check-rates-migration.sh`: rename on a pre-migration snapshot.
- `tests/e2e/*.mjs`: Playwright scenarios, one per WO plus the earlier features. How to run them is in `tests/e2e/README.md`. Every scenario is green on the last branch: 42, 25, 33, 16, 36, 37, 28, 36, 35 and 25 checks.

---

# Run 2 — F6 radar (WO-008 → WO-012), started 2026-12-18 ~11:00

Instruction: run WO-007 (done: PR #26, deployed), then WO-008 … WO-012 with the rules of `docs/wo/README.md`; for WO-008, check each API on its official documentation first.

## Branch chain (run 2)

| Order | Branch | PR base | PR |
| --- | --- | --- | --- |
| 0 | `fix/job-enrich-grammar` (production bug found by the market watch run of 10:40) | `main` | #27 |
| 1 | `feat/wo-008-radar-sources` (contains PR #25's docs, merged with `main`, and #27) | `main` | #28 |
| 2 | `feat/wo-009-radar-accounts` | `feat/wo-008-radar-sources` | #29 |
| 3 | `feat/wo-010-lead-agent` | `feat/wo-009-radar-accounts` | #30 |
| 4 | `feat/wo-011-ask-radar` | `feat/wo-010-lead-agent` | #31 |
| 5 | `feat/wo-012-themes` | `feat/wo-011-ask-radar` | (this one) |

## Run-level decisions (run 2)

- **PR #25 (F6 spec and WO-008 … WO-012) is not merged.** The instruction says "mets-toi à jour sur main : la PR #25 ajoute…", but #25 is still open and conflicts with `main` on `docs/wo/README.md` (WO table). Merging it myself would push to `main`, which the README forbids. WO-008's branch therefore merges `origin/docs/f6-radar` with `main` and resolves the table; merging WO-008's PR brings #25's docs in too.
- **Hotfix before WO-008.** The market watch launched by hand at 10:40 with the real key failed on every reading: the `job-enrich@3` schema is too large for structured outputs. Fixed in PR #27 (separate `job-clues@1` call, failed readings retried), checked against the real API. Not deployed (no `deploy.sh` in this run): until it is, new offers in production fail to be read; they are retried for 7 days once it is deployed. WO-008 is stacked on it.

## API checks for WO-008 (live calls on 2026-12-18, then official docs)

| Source | Endpoint checked | Result | Difference from the WO |
| --- | --- | --- | --- |
| BOAMP | `boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records`, `where=search("SAP")` | Works, Licence Ouverte. Full-text search is noisy ("sapeurs-pompiers", "Services à la personne (SAP)"): post-filter on SAP as software. Buyer SIRET is in the eForms `donnees` (`cac:PartyLegalEntity/cbc:CompanyID`); `donnees` also holds contact names and phones, never stored. | None |
| TED | `POST api.ted.europa.eu/v3/notices/search`, expert query `buyer-country=FRA AND FT~"SAP"` | Works anonymously ("The Search API does not require a key"). `buyer-identifier` holds the SIRET. Full text equally noisy. Reuse terms not stated on the API pages. | None |
| DECP | data.gouv tabular API → 404 for the consolidated files; the consolidated dataset's REST API is "disponible sur abonnement" | Used instead: the official open-data API of data.economie.gouv.fr, datasets `decp-2022-marches-valides` and `decp-v3-marches-valides`, `where=objet like "%SAP%"` (107 hits, e.g. "MAINTENANCE SAP BUSINESS OBJECT"), Licence Ouverte. | **Changed**: no daily 266 MB Parquet download |
| BODACC | `bodacc-datadila.opendatasoft.com/api/explore/v2.1/.../annonces-commerciales/records`, `where=registre="<siren>" and familleavis in ("vente","modification","collective")` | Works, Licence Ouverte 2.0, free. Mergers are "modification" notices: post-filter on fusion / absorption / scission / transfert. data.gouv lists the base URL as `v2.0`; `v2.1` answers too. | None |
| Press RSS | 15 candidate feeds | Answer with items: LeMagIT, Le Monde Informatique (`/rss.xml`), Silicon.fr, ZDNet.fr, ChannelNews, SAP News France, USF, IT for Business, Solutions Numériques. Not working: CIO Online (timeout), JDN (1 item), Décideur Magazine, Alliancy, ERP-infos. Some sites' robots.txt disallow crawling: articles are then read from the feed summary only. | None |

## Log (run 2)

### WO-008 — done (PR opened, not merged)

Done: migration `7_20261218_radar_evidence` (Evidence, Fact, RadarSource, DoNotContact); collectors in `lib/radar/sources/` for job postings, BOAMP, TED, DECP, BODACC and press RSS, each with a pure mapping tested on recorded responses (`tests/fixtures/radar/`); uploads (PDF, DOCX, public URL with robots.txt); resolution (SIREN → account, name → account, else candidate from the register, never auto-created); fact extraction `radar-facts@1` (flat schema, quotes checked, cached by text hash); job `radar_collect` 05:30; 24-month text purge in cleanup; `/radar/sources` (ADMIN, « Tester », add feed, add document) and `/radar/resolve` (ADMIN, COMMERCIAL); "Radar SAP" in the sidebar.
Tests: vitest 193; e2e `wo8` 22/22; wo2, wo3, wo4, wo6, wo7 and crm2 green. Live check of `radar-facts@1` with the production key on one fictional tender: schema accepted, ECC 6.0 and the migration project found, 1 fact dropped for an inexact quote.
Decisions: DECP through data.economie.gouv.fr instead of the Parquet; structured facts for DECP and job postings (no LLM call); intermediaries' offers become evidence only once their end client is confirmed (WO-007); BODACC « modification » notices kept only for restructurings; press articles read from the feed summary unless a source allows the page.

### WO-009 — done (PR opened, not merged)

Done: migration `8_20261218_radar_accounts` (Account picture, heat, history, register size; `RadarWeights` v1 active with the spec's weights; `AccountWatch`); `lib/radar/picture.ts` and `lib/radar/heat.ts` (pure, tested: ECC without S/4HANA scores a higher need than after an S/4HANA go-live; renewals; contradictions shown); `lib/radar/account.ts` recomputes after each radar run and each resolution; `/radar` (filters region, sector, size, product, phase, relation, watched; sparkline), `/radar/renewals`, the account « Radar SAP » tab (heat breakdown, picture lines numbered to their evidence, timeline, watch); job `radar_watch` 07:15 with a « ce qui a changé » paragraph (`radar-changes@1`); « Radar » replaces « Signaux IA » in the sidebar.
Tests: vitest 201; e2e `wo9` 17/17, `wo8` 22/22.
Decisions: captures in the `claude` theme only, since `not_claude` arrives with WO-012 (whose PR captures every page in both themes); new accounts take the name as written in the source rather than the register's capitals; the sidebar badge of « Radar » keeps the open job-offer signals count.

### WO-010 — done (PR opened, not merged)

Done: migration `9_20261218_lead_agent` (AgentRun, AgentStep, LeadFile); `lib/agent/` (manual tool-use loop on the Messages API with limits of 25 tool calls, 3 minutes and a token budget; seven tools with zod inputs; nine sections with a sourcing validator; `read_url` allow-list and robots.txt; do-not-contact check before drafts; fake provider driven by scripts in `tests/fixtures/agent/`); `/leads`, `/leads/[id]` (live progress, sources panel, edit and validate each section, convert once, discard), `/admin/do-not-contact`; « Préparer le dossier » on the account radar tab; job `lead_auto` 06:30 (heat ≥ 75, at most LEAD_AGENT_DAILY_MAX) with a digest email; agent cost this month on `/admin/jobs`.
Tests: vitest 212; e2e `wo10` 17/17. Live run with the production key on the test database (fictional data): 18 steps, nine sections, one section rejected by the validator then fixed by the agent, two `read_url` refusals handled, do-not-contact respected, about €0.09.

### WO-011 — done (PR opened, not merged)

Done: « Interroger le radar » (`radar-ask@1` returns a validated filter object; the app runs it with Prisma over radar tables; editable chips carried in the URL; refusal outside the radar; ten example questions as tests and suggestions); monthly `radar_refit` (logistic regression in TypeScript on the heat components stored on each lead file at creation; proposes a `RadarWeights` version, never applies it; « pas assez de recul » below 30 labelled accounts) with `/radar/weights` (ADMIN applies or rejects, then every account is recomputed); GDELT as a press source (deduplicated against RSS by URL); radar indicators on `/radar`. Migration `9_20261218_radar_refit`.
Tests: vitest 229; e2e `wo11` 13/13; wo8, wo9 (updated: « Préparer le dossier » is now enabled), wo10 green. Live check of `radar-ask@1` with the production key: the first example question gives exactly the expected filters; the password question is refused.
Decisions: migration named `9_…radar_refit` and not `10_…`, because Prisma sorts folder names as text (`10_` would run before `9_`); GDELT throttles anonymous calls (« one every 5 seconds »), so one request per run; fixed the layout of `/radar` (indicators and filters were stacked by `.card`'s column direction, already visible in WO-009).

### WO-012 — done (PR opened, not merged)

Done: every raw colour, shadow, gradient, radius and font of `tokens.css` component rules, `globals.css` and the pages moved into variables (152 component tokens plus the new theme tokens of `themes.md`, same values for `claude`); `docs/design/themes/not_claude.css` (variables, then the ten structural rules in CSS only: numbered sidebar and `//` sections with counters, square score, segmented bars, mono numbers, hard shadows); Archivo and JetBrains Mono through `next/font`; `User.theme`, `AppSetting` (migration `9_20261218_user_theme`), `<html data-theme>` set on the server (user, else cookie, else ADMIN default, else `APP_DEFAULT_THEME`); « Thème : … ⇄ » in the sidebar user card; default theme on `/admin/users`; `tests/no-raw-styles.test.ts`; `scripts/screenshots.ts` with `THEME=both` and an axe `color-contrast` check; `scripts/compare-screenshots.ts` (pixel diff).
Tests: vitest 231; e2e `wo12` 11/11; activity2, fiches, admin2, wo6, wo9, wo10, wo11 green; crm2 35 or 36/36 (« contact d'un autre compte refusé » is intermittent: it passes one run in two on the same build; the check waits a fixed time after submitting). Contrast: no axe violation on the 26 captured pages, both themes. `claude` before/after: 0 % on unchanged pages; 0.15 % elsewhere = the new theme button in the user card; larger gaps only where demo data differ (lead files, run times).

---

## Wake-up summary (run 2)

**PRs, in merge order**

1. **#27** — hotfix of the market watch (`job-enrich@3` refused by the API in production). **Merge and deploy first**: until then, new job offers fail to be read in production (they are retried for 7 days afterwards).
2. **#28** — WO-008 radar sources, evidence and facts. Contains PR #25's docs (F6 spec, WO-008 … WO-012), already merged with `main`: merging #28 brings them in; #25 can then be closed.
3. **#29** — WO-009 picture, heat, radar screens, watch alerts.
4. **#30** — WO-010 lead agent and lead files.
5. **#31** — WO-011 ask the radar, weight refit, GDELT.
6. **WO-012** — two themes (this branch).

**Before deploying**: migrations `7_…` to `9_20261218_user_theme` (all additive, no data change); new optional variables in `.env.example` (`RADAR_DEMO=false`, `LEAD_AGENT_*`, `EUR_PER_USD`, `APP_DEFAULT_THEME`, plus `LLM_PRICE_*` to see costs); new jobs `radar_collect` 05:30, `radar_watch` 07:15, `lead_auto` 06:30, `radar_refit` monthly. The first `radar_collect` back-fills DECP over six years (about 230 SAP contracts) and BOAMP/TED over a year: expect a long first run and a few hundred Haiku calls.

**What could not be done or checked**

- No live collection of BOAMP, TED, DECP, BODACC or the press feeds was run end to end (it would write to a database); each API was queried by hand and the mappings are tested on recorded responses in the real format.
- GDELT throttles anonymous callers from this server: the collector handles it, no live result got through.
- `read_url` never read a real page with the key (the live agent run was in demo mode).
- The `not_claude` theme follows the reference screens closely but not pixel for pixel; captures of all pages in both themes are in the WO-012 PR.

**Decisions to validate**

1. DECP through data.economie.gouv.fr instead of the consolidated Parquet (the Parquet's API is subscription-only).
2. Structured facts without the model for DECP contracts and job postings.
3. An intermediary's job offer becomes evidence only once its end client is confirmed (WO-007).
4. The « Radar » entry replaces « Signaux IA » in the sidebar and keeps its badge (open job-offer signals).
5. Lead agent: internal sources `[crm]` and `[équipe]` accepted by the sourcing rule; CRM contacts linked to the opportunity with the role « OTHER »; one run per account at a time.
6. Migrations named `9_…` (not `10_…`), because Prisma sorts folder names as text.
7. Themes: structural rules of `not_claude` done in CSS only (no duplicated markup); the theme button sits in the sidebar user card for everyone.

**Spend during the run**: live API checks with the production key: a handful of Haiku calls for the schemas (`job-enrich`, `job-clues`, `radar-facts`, `radar-ask`) and one full lead-agent run (about €0.09).
