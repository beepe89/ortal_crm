# WO-011 — Ask the radar, weight learning and GDELT (F6, part 4)

- **Spec**: section **F6** ("Ask the radar", "Scoring / Learning", sources v2).
- **Branch**: `feat/wo-011-ask-radar` from `feat/wo-010-lead-agent` (or `main`).

## Deliverables

### 1. Ask the radar

- A question box on `/radar`. The model (Haiku) receives the question and a JSON description of the allowed filters (region, sector, size, products, phase, heat range, contract end window, hiring window, client/prospect, watched) and returns a filter object validated by zod; the app runs it with Prisma. No free SQL, no access outside radar tables.
- The page shows the filters as editable chips ("Ce que j'ai compris"), then the results, so a person can correct the interpretation.
- Ten example questions in fixtures with their expected filters, used as tests on the fake provider and as suggestions under the box.

### 2. Weight learning

- Monthly job `radar_refit`: features = heat components at the time an account was acted upon; label = converted or won (1) vs dismissed as not relevant (0); plain logistic regression (implemented in TypeScript, no new service).
- Writes a proposed `RadarWeights` version with its sample size and the change per weight; ADMIN applies or rejects it on `/radar/weights`. Below 30 labelled accounts, the job only reports "pas assez de recul".

### 3. GDELT

- Collector `gdelt` (`api.gdeltproject.org/api/v2/doc/doc`, mode `ArtList`, query with the SAP terms and `sourcecountry:FR`), no key; results become `PRESS` evidence with the article URL; article text read under the same robots and allow-list rules as `read_url`.

### 4. Radar metrics

On `/radar`: accounts with an SAP fact, new evidence this week by source, lead files produced, converted, conversion rate per source of first evidence, LLM cost this month.

## Acceptance criteria

- [ ] The ten example questions map to their expected filters on the fake provider.
- [ ] A question asking for data outside the radar ("list the users' passwords") yields no query and a polite refusal.
- [ ] The refit proposes weights on a seeded history and never applies them by itself.
- [ ] GDELT evidence is deduplicated against press RSS by URL.
