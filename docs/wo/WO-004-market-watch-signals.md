# WO-004 — Market watch and AI signals (F5)

- **Spec**: `docs/specs/next-features.md`, section **F5**, and decisions D6, D8.
- **Screens**: `docs/design/screens/signals.*`; the availability column of `docs/design/screens/opportunity.*`.
- **Branch**: `feat/wo-004-market-watch` from `feat/wo-003-worker-reminders`. Read `docs/wo/README.md` first.

## Goal

Every morning the worker collects SAP job offers from France Travail and Adzuna, has the LLM read each relevant one, groups them by company into scored signals, and a commercial user turns the good ones into an account and an opportunity in one click. This is the app's AI showcase: every result explains itself.

## Deliverables

### 1. Schema (`3_YYYYMMDD_market_watch`)

`WatchQuery`, `PostingStatus`, `JobPosting`, `SignalStatus`, `MarketSignal` as in the spec. Add `MarketSignal.kind` as an enum (`END_CLIENT`, `INTERMEDIARY`), `JobPosting.posterType` (`END_CLIENT`, `IT_SERVICES`, `RECRUITMENT_AGENCY`, `UNKNOWN`), `MarketSignal.dismissedById`, `convertedById`.

### 2. Sources `lib/market/sources/`

- Common interface `JobSource.search(query: WatchQuery, since: Date) → RawPosting[]`.
- `france-travail.ts`: OAuth2 client credentials (`FRANCE_TRAVAIL_CLIENT_ID`, `FRANCE_TRAVAIL_CLIENT_SECRET`) and the "Offres d'emploi" search API, per its official documentation on francetravail.io.
- `adzuna.ts`: `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, France index, per developer.adzuna.com.
- Each source has a fake reading `tests/fixtures/jobs/<source>/*.json` (about 20 fictional offers: SAP and non-SAP, end clients, IT services firms, a recruitment agency, one offer published on both sources), used when its keys are missing.
- If an official endpoint or field differs from what you expect and the docs are not reachable, implement against the fixture shape, isolate the mapping in one function, and list it under "Not done / follow-ups".

### 3. Pipeline `lib/market/pipeline.ts` (spec steps 1–7)

1. Fetch active `WatchQuery` rows; upsert `JobPosting` by `(source, externalId)`.
2. Pre-filter: "SAP" (word match) in title or description, else `FILTERED`.
3. De-duplicate: normalised company + title + city within 14 days → `DUPLICATE` with `duplicateOfId`.
4. Enrich with `lib/llm` (`extract()` from WO-002), one call per posting, cached by `contentHash`; zod schema with every field of the spec and one evidence quote per field; store `enrichment`, `model`, `promptVersion`.
5. Resolve the company: existing `Account` by SIREN or normalised name, else `lookupCompany` (WO-002); never create an `Account` here.
6. Aggregate into one `MarketSignal` per company and kind over a rolling 60 days; the LLM writes a one-line `summary` from the grouped enrichments (evidence-backed, French).
7. Score 0–100 with `scoreBreakdown`: skill fit with the bench (`lib/matching.ts`) 40, availability at start 25, poster type 15, freshness 10, existing relationship 10.

Jobs registered in the worker: market watch daily 06:00, weekly digest Monday 08:00 (top 10 new or rising signals by email to ADMIN and COMMERCIAL), and posting purge (90 days unless converted) added to the cleanup job. Each run's `JobRun.stats`: fetched, filtered, duplicates, enriched, signals created/updated, tokens in/out.

### 4. Availability `lib/availability.ts`

- `freeCapacity(consultantId, month) → 0..100` = 100 − sum of allocations of overlapping staffings (floor 0).
- `availableFrom(consultantId, minPercent = 50) → Date | null`.
- Used by the scoring, the signal page and the opportunity pre-matching ("Disponibilité" column after `opportunity.*`).

### 5. Screens

- `/signals` after `signals.*`: list (score ring, company, one-line summary, kind chip, offer count, age), filters (Tous / Clients finaux / Intermédiaires), detail panel (score and breakdown bars, AI summary, compatible consultants with availability, "Ce que l'IA a lu" table with evidence quotes, grouped offers with source chips and links, AI footer with model and prompt version).
- Actions: "Créer l'opportunité" (creates the `Account` as PROSPECT when unmatched, after showing the SIREN candidate for confirmation, and an `Opportunity` at LEAD with `requiredSkills` from the enrichment and the offer links in its description; sets `CONVERTED`), "Ignorer…" (reason: pas SAP, concurrent, trop petit, déjà connu, mauvaise entreprise), "Dans 30 jours" (snooze), "Suivre" (watch).
- `/signals/queries` (ADMIN): CRUD of `WatchQuery`. Link "Journal des exécutions" to `/admin/jobs?job=market_watch`.
- Sidebar badge: number of OPEN signals.
- Precision line on `/signals`: converted vs dismissed as "pas SAP" or "mauvaise entreprise", this month, per prompt version.

### 6. Seed

Run the pipeline once on the fixtures with the fake LLM during seeding, so `/signals` shows about six signals of both kinds without any key.

## Acceptance criteria

- [ ] Spec F5 acceptance criteria, on fixtures and the fake LLM.
- [ ] Re-running the pipeline the same day makes zero LLM calls for already enriched content (asserted on the fake provider's call count).
- [ ] The same offer from both sources yields one entry in the signal.
- [ ] Converting a signal twice is impossible; converting an unmatched company creates exactly one PROSPECT account.
- [ ] The opportunity page shows availability per profile.
- [ ] Captures `signals` and `opportunity` (pre-matching table) in the PR.

## Out of scope

Free-Work or any scraping (D8), LinkedIn or Indeed, signal pages for consultants.
