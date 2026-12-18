# Work orders

Work orders (WO) turn the spec (`docs/specs/next-features.md`) into units of work, one PR each. The UI reference is `docs/design/`.

| WO | Feature | Depends on | Status |
| --- | --- | --- | --- |
| [WO-001](WO-001-activity-report-man-days.md) | F1 — Monthly activity report in man-days | — | Done (PR #7, #9) |
| [WO-002](WO-002-profiles-suppliers-cv-import.md) | F4 — Contract type, supplier record, compliance, CV import, LLM adapter | — | Done (PR #12, landed via #17) |
| [WO-003](WO-003-worker-reminders-checks.md) | F2 — Worker, reminders, consistency checks, compliance reminders | WO-002 | Done (PR #13, landed via #17) |
| [WO-004](WO-004-market-watch-signals.md) | F5 — Market watch and AI signals | WO-002, WO-003 | Done (PR #14, landed via #17) |
| [WO-005](WO-005-rates-margin-fixed-price.md) | F3 — Dual rates, margin, fixed-price missions | WO-003 | Done (PR #15, landed via #17) |
| [WO-006](WO-006-dashboard-opportunity-ui.md) | Dashboard and opportunity page from the reference | WO-002 to WO-005 | Done (PR #16, landed via #17) |
| [WO-007](WO-007-end-client-identification.md) | End client behind intermediary offers (F5 follow-up) | WO-004 | Done (PR #26) |
| [WO-008](WO-008-radar-sources-evidence.md) | F6 — Radar: sources (BOAMP, TED, DECP, BODACC, press, uploads), evidence, facts | — | In review |
| [WO-009](WO-009-radar-accounts-heat.md) | F6 — Radar: SAP picture per account, heat, radar view (renewals view removed: private sector only), watch alerts | WO-008 | In review |
| [WO-010](WO-010-lead-agent.md) | F6 — Lead agent and lead files | WO-009 | In review |
| [WO-011](WO-011-ask-the-radar-learning.md) | F6 — Ask the radar, weight learning, GDELT | WO-010 | In review |
| [WO-012](WO-012-themes.md) | Two themes, `claude` and `not_claude`, chosen per user | — | In review |

## Running several WOs in one unattended session

The person who issued them is not available to answer questions while they run. These rules apply to every WO.

### Order and branches

1. Run the WOs in the table order. Each starts from the branch of the previous one (`feat/wo-002-…`, then `feat/wo-003-…` from it, and so on), so later WOs see earlier work.
2. Open one PR per WO. Its base is the previous WO's branch (WO-002's base is `main`), so each PR shows only its own changes. Do not merge anything into `main`.
3. If a WO cannot be finished, open its PR as a draft with a "Status" section saying what is done and what is not, then continue with the next WO if it does not depend on the missing part; otherwise stop and write a summary.

### Decisions without asking

- When the spec or the WO is silent, pick the simplest option consistent with them and record it under **"Decisions taken"** in the PR description. Do not stop to ask.
- Never stop to ask for a secret. Every external service (Anthropic API, France Travail, Adzuna, SMTP, API Recherche d'entreprises) sits behind an interface with a **fake implementation driven by fixtures**, used automatically when its environment variables are missing. All tests run on the fakes and never call the network. If a real key happens to be present, a manual smoke test may use it; say so in the PR.
- Hard stops, whatever the instructions: never touch a production database or a production `.env`, never run `deploy.sh`, never delete data outside a migration reviewed in the PR, never push to `main`.

### Conventions (all WOs)

- Migrations: `prisma/migrations/3_YYYYMMDD_short_name` (see README "Faire évoluer le schéma"); hand-written CHECK constraints in the SQL; renames with `ALTER TABLE … RENAME COLUMN`, never drop and re-add.
- UI copy in French; code, comments and docs in English; follow `docs/design/README.md` and use `docs/design/tokens.css` classes.
- Rights are enforced in server actions and data loaders, not only by hiding UI.
- Sensitive actions are written to `AuditLog`.
- Extend `prisma/seed.ts` so every new screen shows realistic demo data with fictional names.
- New environment variables go into `.env.example` with a comment, and into `docker-compose.yml` where the service needs them.

### Definition of done (every WO)

- [ ] The WO's acceptance criteria pass, checked by tests where they can be and by hand on seed data otherwise.
- [ ] `npm test` and `npm run build` pass; the migration applies on a fresh database and on top of the previous WO's schema.
- [ ] `scripts/screenshots.ts` covers each page the WO adds or changes; the PR description shows each capture next to its reference in `docs/design/screens/`, with the list of differences and why.
- [ ] The PR description has three sections: "What changed", "Decisions taken", "Not done / follow-ups".
