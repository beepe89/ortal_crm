# WO-009 — Radar: SAP picture, heat and screens (F6, part 2)

- **Spec**: section **F6** ("Evidence and account picture" steps 3–4, "Scoring").
- **Branch**: `feat/wo-009-radar-accounts` from `feat/wo-008-radar-sources` (or `main` if WO-008 is merged).
- **UI**: no reference screen yet; follow `docs/design/README.md` and `docs/design/themes.md` (both themes), reuse the patterns of `screens/signals.*` (list + detail, evidence quotes, AI footer).

## Goal

One page per company showing what SAP it runs, what project it is in and why it matters now, and one radar list ranking accounts by heat.

## Deliverables

### 1. SAP picture `lib/radar/picture.ts`

Pure function from an account's facts to:
- installed base: products with version and a confidence (more and fresher evidence → higher; contradictions listed);
- current project: type, phase, start, expected end; integrators in place;
- public contracts: holder, amount, start, end;
- open roles in the last 90 days;
- migration pressure: `ECC` known and no `S/4HANA` fact → pressure rises as the end of 2027 approaches, with the 2030 and 2033 horizons shown.
Stored as `Account.sapPicture Json` and `Account.pictureUpdatedAt`, recomputed when a fact is added.

### 2. Heat `lib/radar/heat.ts`

- `Account.heat Int`, `Account.heatBreakdown Json`, `Account.heatHistory Json` (last 12 weekly values for the sparkline).
- Components and default weights: need 30, timing 25, fit 20 (`lib/matching.ts` on the modules in facts), access 15 (existing client, CRM contacts, past missions), momentum 10.
- Contracts ending within 12 months add to timing; an integrator in place lowers access and sets a "sous-traitance" flag.
- Weights in a `RadarWeights` row (versioned); WO-011 adds the monthly refit.

### 3. Screens

- `/radar`: accounts with at least one SAP fact, sorted by heat: name, sector, size bracket, heat with sparkline, installed base chips, project and phase, last evidence date, flags (renewal, sous-traitance, client). Filters: region, sector, size, product, phase, client/prospect, "watched". Replaces `/signals` in the sidebar ("Radar"); `/signals` stays reachable from the radar for job-offer signals.
- `/radar/renewals`: public SAP contracts ending in the next 18 months: buyer, object, holder, amount, end date, link.
- `/accounts/[id]` gets a "Radar" tab: SAP picture with each line linked to its evidence, heat breakdown, timeline of evidence (newest first, source chip, quote), "Suivre" (watch) toggle, "Préparer le dossier" button (disabled until WO-010).
- `/radar/resolve` from WO-008, styled.

### 4. Watch and alerts

- `AccountWatch { userId, accountId }`. A daily job emails each watcher a digest of new evidence on their watched accounts, with a short "ce qui a changé" paragraph written by the model from the new facts (Haiku).

## Acceptance criteria

- [ ] On demo data, an account with a tender, an offer and a press article shows one picture whose every line links to evidence.
- [ ] An ECC account with no S/4HANA fact gets a higher need score than the same account with an S/4HANA go-live fact (unit test).
- [ ] The renewals view lists a DECP contract ending within 18 months with its holder.
- [ ] Captures of `/radar`, `/radar/renewals` and the account radar tab in both themes in the PR.

## Out of scope

Lead files (WO-010), question box and weight learning (WO-011).
