# WO-008 — Radar: sources, evidence and facts (F6, part 1)

- **Spec**: `docs/specs/next-features.md`, section **F6** ("Sources", "Evidence and account picture" steps 1–2, "Compliance"), decisions D10, D13.
- **Branch**: `feat/wo-008-radar-sources` from `main`. Rules of `docs/wo/README.md` apply.

## Goal

Collect SAP evidence about French companies from every v1 source, resolve each to an account, and extract typed facts with quotes. No new screens except the source admin page; WO-009 builds the radar views on top.

## Deliverables

### 1. Schema (`3_YYYYMMDD_radar_evidence`)

```prisma
enum EvidenceSource { JOB_POSTING BOAMP TED DECP BODACC PRESS UPLOAD }
enum FactType { SAP_PRODUCT PROJECT PARTNER CONTRACT TRIGGER HIRING }
enum ResolutionStatus { RESOLVED PENDING IGNORED }

model Evidence {
  id            String           @id @default(cuid())
  source        EvidenceSource
  externalId    String           // id at the source (posting id, idweb, notice number, DECP uid, BODACC id, URL hash)
  url           String?
  title         String
  publishedAt   DateTime
  rawText       String           // purged after 24 months (cleanup job), facts and links stay
  licence       String           // e.g. "Licence Ouverte 2.0", "TED reuse", "Adzuna API terms"
  companyName   String?          // as found
  siren         String?
  accountId     String?          // set when resolved
  resolution    ResolutionStatus @default(PENDING)
  jobPostingId  String?          @unique // link to F5 postings
  enrichedAt    DateTime?
  model         String?
  promptVersion String?
  createdAt     DateTime         @default(now())
  facts         Fact[]
  @@unique([source, externalId])
  @@index([accountId, publishedAt])
  @@index([resolution])
}

model Fact {
  id         String   @id @default(cuid())
  evidenceId String   // onDelete: Cascade
  accountId  String?
  type       FactType
  data       Json     // typed payload, zod-validated per type (see spec F6 step 2)
  quote      String   // the passage that supports it
  confidence Float    // 0..1 from the model
  observedAt DateTime // evidence date, or the date stated in the text
  @@index([accountId, type])
}

model RadarSource {
  id        String   @id @default(cuid())
  kind      EvidenceSource
  label     String
  config    Json     // query terms, CPV codes, feed URL…
  active    Boolean  @default(true)
  lastRunAt DateTime?
  lastError String?
}
```

Also `DoNotContact { id, email?, domain?, siren?, reason, createdAt }` (used by WO-010).

### 2. Collectors `lib/radar/sources/` (one file each, common interface `collect(source, since) → RawEvidence[]`)

- **Job postings**: create an `Evidence` for every enriched SAP `JobPosting` from F5 (backfill existing ones), keep F5 running unchanged.
- **BOAMP**: the DILA open-data API (see data.gouv.fr "API BOAMP"); full-text "SAP", plus configurable terms ("S/4HANA", "progiciel de gestion intégré", "ERP") and CPV codes for software and IT services; both contract notices and award notices; buyer SIRET gives the SIREN directly.
- **TED**: `POST https://api.ted.europa.eu/v3/notices/search` (anonymous for published notices), expert query on buyer country FRA and the same terms; map buyer identifiers to SIREN when present.
- **DECP**: the consolidated daily Parquet from data.gouv.fr ("Données essentielles de la commande publique consolidées"); filter on object text containing the SAP terms; keep amount, notification date, duration in months, holder SIRET; compute end date.
- **BODACC**: the DILA open-data API; only for SIRENs already in the radar (accounts with at least one SAP fact); notice families for mergers, sales of business, transfers and collective procedures.
- **Press**: RSS feeds listed in `RadarSource` (ADMIN-editable). Seed the list with French IT press and SAP ecosystem newsrooms; at setup, check each candidate for a working public RSS URL and keep only those that answer (record the others under "Not done"). Store title, link, date and the feed's summary; fetch the article page only when the feed's terms and the site's robots.txt allow it, else work from the summary.
- **Upload**: a PDF, DOCX or URL dropped by a user on an account or on the radar (reuse `lib/files.ts` and the text extraction of WO-002).
- Every collector has a fixture-driven fake (recorded responses under `tests/fixtures/radar/<source>/`) used when `RADAR_DEMO=true` or in tests; in production a source without what it needs is skipped and reported, as F5 does since PR #19.

### 3. Resolution `lib/radar/resolve.ts`

SIREN when the source gives it; else exact or normalised name against `Account`; else `lookupCompany` with a candidate and its confidence. High confidence → `RESOLVED` and linked; otherwise `PENDING`, listed on `/radar/resolve` (ADMIN, COMMERCIAL) to confirm, change or ignore. No `Account` is created automatically; confirming an unknown company creates it as PROSPECT.

### 4. Fact extraction `lib/radar/extract.ts`

- One Haiku call per evidence through `lib/llm`, cached by text hash; zod schema with one discriminated union per `FactType` (payloads as in the spec), each fact with `quote` and `confidence`.
- A fact whose quote is not found in the evidence text (normalised whitespace) is dropped and counted in the run stats.
- Prompt in `lib/llm/prompts/radar-facts.ts` with `PROMPT_VERSION`.

### 5. Jobs and admin

- Worker job `radar_collect` daily 05:30: collectors, resolution, extraction; `JobRun.stats` per source (fetched, new, resolved, pending, facts, tokens).
- Cleanup: purge `rawText` older than 24 months.
- `/radar/sources` (ADMIN): list, edit and test each source (a "Tester" button runs it on the last 7 days without saving and shows the count).

## Acceptance criteria

- [ ] With `RADAR_DEMO=true`, one run creates evidence from all six sources, resolves the fixture companies, and extracts facts with quotes.
- [ ] Re-running the job creates no duplicate evidence and makes no LLM call for unchanged text.
- [ ] A fact whose quote is absent from the text is never stored (unit test).
- [ ] BODACC is queried only for SIRENs with an SAP fact (asserted on the fake's calls).
- [ ] Each evidence carries its licence.

## Out of scope

Account picture, scoring and screens (WO-009), lead agent (WO-010), GDELT and the question box (WO-011).
