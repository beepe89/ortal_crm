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
| 5 | `feat/wo-006-dashboard-ui` | `feat/wo-005-rates-margin` | — |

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
