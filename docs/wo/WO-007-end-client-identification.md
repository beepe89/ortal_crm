# WO-007 — Identify the end client behind intermediary offers

- **Builds on**: WO-004 (market watch, `lib/market/`), spec F5. This WO is self-contained: the rules below are the spec.
- **Screens**: `/signals` (WO-004, reference `docs/design/screens/signals.*`): a new block in the detail panel; no new page.
- **Branch**: `feat/wo-007-end-client` from `main`. Read `docs/wo/README.md` first.

## Goal

Most SAP offers are posted by intermediaries: IT services firms (ESN), freelance platforms, umbrella companies (portage) and recruitment agencies. They rarely name the client. Ortal wants that client, because it can approach it directly.

For every intermediary offer, the app proposes **up to three probable end clients**. Each candidate has a score and the evidence behind it. A person confirms or rejects each one, and the app learns from that answer: it is reused on every offer for the same mission.

The rule is to propose nothing rather than propose something wrong: a vague offer yields no candidate.

## Current state

- `job-enrich@2` reads `endClient` only when the offer names it. `aggregate()` copies it into `MarketSignal.endClients`, which is a list of names with nothing else attached.
- `posterType` takes the values `END_CLIENT`, `IT_SERVICES`, `RECRUITMENT_AGENCY` and `UNKNOWN`. In the first live Adzuna run (2026-12-18), Collective.work and Freelance.com came out as companies, and one offer's company was read as « Stage ».
- Production uses Adzuna only (`MARKET_SOURCES=adzuna`).

## Deliverables

### 1. Poster types

- Add `PLATFORM` (freelance marketplaces: Collective.work, Freelance.com, Malt…) and `UMBRELLA` (portage). Both count as `INTERMEDIARY` in `kindOf()`.
- Keep a short, editable list of known intermediaries in `lib/market/intermediaries.ts` (name patterns → type). It overrides the model's reading.
- A company name that is a common word or a contract type (« Stage », « CDI », « Freelance ») is treated as unknown, never as a company.

### 2. Clues (`job-enrich@3`)

Extend the enrichment schema with a `clues` object. Every field is nullable and comes with an evidence quote, as in WO-004.

| Field | What it holds |
| --- | --- |
| `sector` | Free text plus a NAF section letter when clear, e.g. « cosmétique » / C |
| `companySize` | `TPE`, `PME`, `ETI` or `GE`, and the quote (« groupe de 20 000 collaborateurs ») |
| `site` | City, department number and a named site (« usine de Saint-Priest », « siège à La Défense ») |
| `descriptors` | Up to five phrases that identify the client (« leader européen de la cosmétique », « acteur majeur du rail ») |
| `program` | Programme or project name when given (« programme Phoenix ») |
| `stack` | SAP modules and versions, plus other named tools (Salesforce, Kyriba…) |
| `startDate`, `durationMonths` | Already present; reuse them |

Prompt rule: copy what the text says, never guess the company. Guessing is the job of step 3.

### 3. Mission grouping

Several intermediaries often post the same mission, and the end client may post it too.

- `JobPosting.missionKey` groups postings with similar text: shingles over the normalised description, Jaccard ≥ 0.5, within 45 days. Use a plain implementation (MinHash is not required at this volume).
- When text similarity misses, two postings also share a `missionKey` when all of these hold: same department, at least two common SAP modules, start dates less than 31 days apart, and same `projectType`.
- Put the grouping in a pure, unit-tested function in `lib/market/mission.ts`.

### 4. Candidates `lib/market/end-client.ts`

For each relevant intermediary posting, collect candidates from the generators below. The order is the order of trust.

| Method | How it works | Score |
| --- | --- | --- |
| `NAMED` | The offer names the client (the existing `endClient`) | 95 |
| `SIBLING` | Another posting with the same `missionKey` names the client, or is an end-client posting | 85 |
| `DIRECT_MATCH` | An end-client posting from the last 60 days, scored on its similarity to this one: department +25, module overlap (Jaccard × 30), start date within 30 days +15, same project type +10, a shared descriptor or programme name +20 | ≤ 90 |
| `DIRECTORY` | `lookupCompany` (WO-002), searched by NAF section, commune or department and size band. Only when sector, site and size are all known; at most three results | ≤ 60 |
| `ACCOUNT` | Bonus added to any candidate that matches an existing Ortal `Account` (same SIREN or normalised name) | +10 |
| `WEB` | See step 5 | ≤ 80 |

Rules:

- Merge candidates by SIREN, or by normalised name when there is no SIREN. The best method sets the base score; each further independent method adds 5 (cap 95).
- Keep only candidates scoring at least 40, and at most three per posting.
- Never propose the intermediary itself, or another known intermediary.
- Store each candidate in a new table `EndClientGuess`:
  - `id`, `postingId`, `missionKey`, `companyName`, `siren?`, `accountId?`
  - `score`, `method` (`EndClientMethod` enum), `evidence` (Json: a list of `{ kind, text, postingId?, url? }`)
  - `status`: `PROPOSED`, `CONFIRMED` or `REJECTED`
  - `decidedById?`, `decidedAt?`, `createdAt`
  - unique on `(postingId, normalised name)`
- The step runs inside the daily pipeline, after enrichment and before aggregation. It is idempotent: a re-run updates scores but never reverses a decision.

### 5. Web search (optional, off by default)

- `END_CLIENT_WEB_SEARCH=true` enables the Anthropic web search tool for postings that have no candidate at 60 or above but have at least two of these: descriptor, site, programme.
- Use one request per mission (not per posting), with prompt `end-client-web@1`. It returns up to three companies, each with the source URLs and the quoted passage that supports it. A company without a quoted source is dropped.
- Cap the cost with `END_CLIENT_WEB_MAX_PER_RUN` (default 10). Record calls and tokens in `JobRun.stats`.
- Use the current SDK and the current web search tool version, per the official documentation. The fake provider answers from `tests/fixtures/llm/end-client-web@1/`.

### 6. Learning from decisions

- **Confirm**: the guess becomes `CONFIRMED`. Every posting with the same `missionKey` gets the same client as `CONFIRMED` (method `SIBLING`, evidence « confirmé par X le … »). The other candidates of those postings become `REJECTED`.
- **Reject**: only that guess becomes `REJECTED`. The same company is not proposed again for that mission.
- Both actions are written to `AuditLog`.
- Precision line on `/signals`, this month: confirmed and rejected per method (`NAMED`, `SIBLING`, `DIRECT_MATCH`, `DIRECTORY`, `WEB`). This is the real-world measure.

### 7. Screens (`/signals`)

- **List**: an intermediary signal with a candidate at 70 or above shows the chip « Client probable : X · 78 ». A filter « Client final identifié » keeps signals that have a confirmed client or a candidate at 70 or above.
- **Detail panel of an intermediary signal**: a « Client final probable » block, one row per mission. Each row shows:
  - the candidates, with score ring, name, method and evidence quotes (each linking to its posting or URL);
  - the buttons « C'est lui » and « Pas lui ».
  - When there is no candidate: « Pas assez d'indices dans l'offre » followed by the clues that were found.
- **Conversion**: once a client is confirmed, « Créer l'opportunité chez <client> » creates or links the end client's `Account` (as in WO-004, SIREN shown for confirmation) and an opportunity. Its description names the intermediary and links the offers. The intermediary signal keeps its own conversion button.
- **Rights**: ADMIN and COMMERCIAL decide. MANAGER can see but not decide, as for signals in WO-004.

### 8. Evaluation set and script

- Add `tests/fixtures/jobs/end-client/`: about 25 fictional offers with fictional companies in the directory fixtures. Mix them as follows:
  - named clients;
  - sibling postings of the same mission;
  - intermediary offers matching a direct end-client offer;
  - vague offers that must yield nothing;
  - traps: a different client in the same city with the same modules, and an intermediary posting about itself.
- `expected.json` gives the right answer (or `null`) per posting.
- `npm run eval:end-client` runs the generators on that set with the fake LLM and prints:
  - **hit@1** and **hit@3**;
  - **wrong-top**: the share of postings whose top candidate scores 70 or more and is wrong;
  - **silence on vague offers**.
- Targets on the fixtures: hit@3 ≥ 80 %, wrong-top ≤ 5 %, silence on vague offers = 100 %.
- The script never calls the network. With `ANTHROPIC_API_KEY` set and `EVAL_LIVE=1`, it may run the real model on the same set. Report that run in the PR if done.

### 9. Seed

Seed postings so that `/signals` shows:

- one intermediary signal with a confirmed client;
- one with a candidate at 70 or above;
- one with « Pas assez d'indices ».

## Acceptance criteria

- [ ] Unit tests cover mission grouping, candidate merging and scoring, the 40-point floor and three-candidate cap, and exclusion of intermediaries and junk names such as « Stage ».
- [ ] `npm run eval:end-client` meets the targets on the fixtures, and its output is pasted in the PR.
- [ ] Confirming a client on one posting confirms it on every posting of the same mission. Re-running the pipeline does not reverse a decision.
- [ ] With `END_CLIENT_WEB_SEARCH` unset, there is no web call. With it set, the per-run cap holds (asserted on the fake provider).
- [ ] « Créer l'opportunité chez <client> » creates exactly one account and one opportunity, and cannot run twice.
- [ ] Captures of `signals` show the list chip and the « Client final probable » block, next to the WO-004 reference.

## Out of scope

- Scraping any site, LinkedIn included. LinkedIn job alerts by email will be a separate WO.
- Contacting anyone automatically.
- Paid company databases.
- Guessing a client from the intermediary's past clients (no data yet). A follow-up can use confirmed history: « ESN X placed 4 people at client Y ».
