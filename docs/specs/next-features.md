# Ortal CRM — Next features spec

Spec date: 2026-12-18 · Source of truth: [Claude Doc](https://claude.ai/artifact/XJj3pbzUs9UuR9pc1XpX9d) — this file is a snapshot; changes are made in the doc and re-exported here.

## Context and principles

The next five features realign the CRM on how Ortal actually earns money: consultants placed on client missions, billed and paid by the man-day, with the margin fixed on each staffing. They are specified against `main` at commit `0dca1be` (PR #5 merged) and ship as five PRs in the order below, F1 first because F2, F3 and F5 depend on it.

Ortal is one manager, about ten freelance consultants and a few employees. The app is used by the manager (ADMIN), commercial users, and consultants who log in to declare their days.

Principles that apply to every feature:

- **The man-day is the unit.** Time is declared in days and half-days, never hours.
- **Margin lives on the staffing.** A staffing carries the client rate and the consultant rate; everything financial is computed from validated days × those two rates.
- **AI proposes, a human validates.** No LLM output is written to master data (accounts, profiles, skills, opportunities) without an explicit accept. Every AI output stores its source, model, prompt version and timestamp, plus the evidence it relied on.
- **Only legitimate data sources.** Official APIs or data the person supplies themselves. No scraping of sites whose terms forbid it (LinkedIn, Indeed).
- **Schema changes go through versioned migrations**, as the README already requires; CHECK constraints are written by hand in the SQL.
- **Sensitive actions are audited** in the existing `AuditLog` (rate changes, report reopening, imports accepted).

| # | Feature | Depends on | Main schema change |
| --- | --- | --- | --- |
| F1 | Monthly activity report (CRA) in man-days | — | `ActivityReport`, `ActivityEntry` replace `Timesheet`, `TimesheetEntry` |
| F2 | Reminders and consistency checks | F1 | `Notification`, `JobRun`, worker service |
| F3 | Dual daily rates and margin | F1 | `Staffing.sellRate`, `Staffing.consultantRate`, `Consultant.dailyCost` |
| F4 | Contract type, supplier data, CV / LinkedIn import | — | `Consultant.contractType`, `SupplierProfile`, `ProfileImport` |
| F5 | Market watch: job offers to prospect signals | F2 (worker), F4 (LLM adapter) | `JobPosting`, `MarketSignal` |

## F1 — Monthly activity report (CRA) in man-days

One report per consultant per month, in days and half-days, each billable day tied to a staffing; it replaces the weekly hours timesheets entirely. A validated report is the single source for margin (F3) and, later, invoicing.

### Data model

```prisma
enum ActivityStatus { DRAFT SUBMITTED VALIDATED REJECTED }
enum ActivityKind   { BILLABLE INTERNAL ABSENCE }

model ActivityReport {
  id              String         @id @default(cuid())
  consultantId    String
  month           DateTime       @db.Date   // always the 1st of the month
  status          ActivityStatus @default(DRAFT)
  comment         String?
  submittedAt     DateTime?
  submittedById   String?        // consultant, or ADMIN entering on their behalf
  validatedById   String?
  validatedAt     DateTime?
  rejectionReason String?
  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt
  entries         ActivityEntry[]
  @@unique([consultantId, month])
  @@index([status])
}

model ActivityEntry {
  id         String       @id @default(cuid())
  reportId   String       // onDelete: Cascade
  date       DateTime     @db.Date
  kind       ActivityKind
  staffingId String?      // required when kind = BILLABLE; onDelete: Restrict
  days       Decimal      @db.Decimal(2, 1)  // CHECK (days IN (0.5, 1.0))
  comment    String?
  @@index([reportId])
  @@index([staffingId])
}
```

- Entries point to a **staffing, not a mission**: the staffing carries the rates (F3) and the period, and a rate change mid-mission is modelled as a new staffing.
- Invariants enforced in the server action (and in SQL where noted): `date` inside `month`; `staffing.consultantId = report.consultantId`; `date` within the staffing period; BILLABLE ⇒ `staffingId` not null (SQL CHECK); sum of `days` per date ≤ 1.
- ABSENCE carries no reason field: the app does not need to know why a day is off.

### Screens

- **My report** (`/activity/[month]`): month grid, one row per staffing active in the month plus one INTERNAL row and one ABSENCE row; one column per day. A cell cycles 0 → ½ → 1. Weekends and French public holidays are greyed (computed in `lib/calendar.ts`, Easter-based holidays included).
- **Pre-fill button**: “Fill my working days” puts `allocation / 100` day on each working day of each active staffing, rounded to the half-day. Most consultants work full-time on one mission, so a report is two clicks: pre-fill, submit.
- Header shows working days in the month, days declared, and the warnings from F2.
- **Admin month view** (`/activity?month=2027-01`): one row per active consultant with status, billable days, internal days, absence days, warning count; bulk validate for reports without warnings.
- **Export**: XLSX for a month, one row per consultant × staffing (consultant, client, mission, billable days); F3 adds the rate and amount columns.

### Workflow and rights

1. The consultant edits a DRAFT and submits it (status SUBMITTED, read-only for them).
2. ADMIN validates (VALIDATED, locked) or rejects with a mandatory reason (REJECTED, editable again, resubmittable).
3. ADMIN can reopen a VALIDATED report to DRAFT with a reason; this is written to `AuditLog`.
4. ADMIN can fill and submit a report on a consultant’s behalf (for those who send their days by email); `submittedById` records it.

| Role | Own report | Others’ reports |
| --- | --- | --- |
| CONSULTANT | edit, submit | none |
| MANAGER | edit, submit (if also a consultant) | read-only, only entries on missions they manage |
| COMMERCIAL | — | none |
| ADMIN | all | all, validate, reject, reopen |

### Removal of the hours model

- `Timesheet`, `TimesheetEntry`, `TSStatus`, the `/timesheets` routes and the “Timesheets” nav entry are removed in the same PR.
- Dashboard KPIs become “Reports to validate” and, for a consultant, “My report for \<month>: status”.
- Existing timesheet data: see decision D1.

### Acceptance criteria

- [ ] A full-time consultant on one mission produces a correct report in two clicks.
- [ ] A half-day on mission A and a half-day on mission B the same date is accepted; 1 + ½ on one date is refused with a clear message.
- [ ] A billable entry outside the staffing period, or on another consultant’s staffing, is refused.
- [ ] A VALIDATED report cannot be edited by anyone until an ADMIN reopens it; the reopen appears in the audit log.
- [ ] The XLSX export of a month sums to the same billable days as the admin month view.

## F2 — Reminders and consistency checks

Consultants with an active staffing get targeted reminders until their report is submitted, and every report is checked by deterministic rules before submission and validation. No AI is needed here: the “smart” part is that each reminder carries a pre-filled proposal computed from the staffing.

### Reminder schedule

Offsets are counted in working days relative to the last working day of the month (M).

| When | To | Condition | Content |
| --- | --- | --- | --- |
| M−5 | consultant | report missing or DRAFT | working days in the month, active staffings with allocation, “your pre-filled report is ready”, link |
| M−2 | consultant | still missing or DRAFT | same, shorter |
| M+1 | consultant | still missing, DRAFT or REJECTED | overdue notice |
| M+3 | ADMIN | any consultant still not submitted | list of missing reports, link to the admin month view |
| On reject | consultant | report REJECTED | the rejection reason, link |

- Recipients: consultants with at least one staffing overlapping the month. Inactive users and consultants are skipped.
- Offsets are configurable (`REMINDER_OFFSETS=-5,-2,+1`, `REMINDER_ESCALATION=+3`).
- Links open the report after normal login; no magic-link tokens in this version.
- Each send is recorded; a reminder of a given type is never sent twice for the same report.

### Channels

The sender goes through a `NotificationChannel` interface so channels can be added without touching the jobs.

- **v1: email** over SMTP (`nodemailer`, credentials in `.env`).
- **v1.1: web push** once the app is installable as a PWA (manifest + service worker + VAPID keys; subscription stored per user).
- **Later: WhatsApp or SMS** through a provider adapter; see decision D5.

```prisma
enum NotificationStatus { PENDING SENT FAILED SKIPPED }

model Notification {
  id        String             @id @default(cuid())
  userId    String
  channel   String             // email | webpush | sms | whatsapp
  type      String             // e.g. activity.reminder.m-5, activity.rejected
  dedupKey  String             @unique // e.g. activity.reminder.m-5:<reportOrConsultant>:<month>
  payload   Json
  status    NotificationStatus @default(PENDING)
  error     String?
  createdAt DateTime           @default(now())
  sentAt    DateTime?
  @@index([userId])
}
```

### Consistency checks

One pure function, `checkReport(report, staffings, calendar) → Finding[]`, used on every save, on submit, in the admin month view and by the nightly job. Findings are computed, not stored.

| Code | Rule | Severity |
| --- | --- | --- |
| C1 | More than 1 day declared on a date | Block |
| C2 | Billable entry outside its staffing period, or on another consultant’s staffing | Block |
| C3 | Billable entry on a weekend or public holiday without a comment | Block (warning once commented) |
| C4 | Billable days on a staffing above working days × allocation, by more than 1 day | Warning |
| C5 | Working days of a staffing at 100% left empty (no billable, internal or absence entry) | Warning |
| C6 | Billable entry on a mission whose status is not ACTIVE | Warning |
| C7 | Billable entry on a staffing with no sell rate or no consultant rate (after F3) | Warning, ADMIN only |

A report with warnings can still be submitted; the consultant sees them first and the ADMIN sees the count in the month view. Bulk validation is offered only for reports with no warnings.

### Acceptance criteria

- [ ] On M−5 a consultant with an active staffing and no report receives exactly one email; a consultant who already submitted receives none.
- [ ] Running the reminder job twice on the same day sends nothing new.
- [ ] A rejected report triggers an email carrying the rejection reason.
- [ ] Each rule C1–C7 has a unit test with one passing and one failing case.

## F3 — Dual daily rates and margin

Each staffing carries two daily rates, the one billed to the client and the one paid to the consultant, so the margin is fixed when the consultant is placed and computed from validated days. Rates are confidential: a consultant never sees the client rate, and the margin is computed server-side.

### Data model

| Field | Change | Meaning |
| --- | --- | --- |
| `Staffing.sellRate` | rename of `Staffing.dailyRate` | Daily rate billed to the client, excl. VAT |
| `Staffing.consultantRate` | new, `Decimal(10,2)` | Daily rate paid to a freelance consultant, excl. VAT (“in his pocket”) |
| `Consultant.targetRate` | rename of `Consultant.dailyRate` | The consultant’s reference rate; pre-fills `consultantRate` on a new staffing |
| `Consultant.dailyCost` | new, `Decimal(10,2)`, employees only | Fully loaded daily cost of an employee, entered by ADMIN; the app never stores a salary |

- Renames are done with `ALTER TABLE … RENAME COLUMN` in the migration, not drop and add, so existing values survive.
- SQL CHECK: rates > 0 when not null.
- Both rates are required to move a mission to ACTIVE, except `consultantRate` for an employee.
- Cost rate used everywhere: `costRate(staffing) = consultant.contractType === "FREELANCE" ? staffing.consultantRate : consultant.dailyCost` (contract type comes from F4; until F4 ships, everyone counts as FREELANCE).

### Margin

For validated billable entries, per staffing and month: revenue = days × `sellRate`, cost = days × `costRate`, margin = revenue − cost, margin % = margin ÷ revenue.

- **Mission page**: one row per staffing with validated days, revenue, cost, margin, margin %; totals for the mission.
- **Finance month view** (`/finance?month=`, ADMIN): one row per consultant × staffing; month totals; previous months to compare.
- **Forecast**: for the current and next three months, working days × allocation × rates of active staffings, labelled “forecast” and never mixed into actuals.
- **Employee idle cost**: working days of an employee with no billable entry × `dailyCost`, shown as its own line in the month view.
- Saving a staffing with `sellRate` < `costRate` asks for confirmation (negative margin).
- Every change to a rate writes an `AuditLog` entry with old and new values.
- The F1 XLSX export gets rate, revenue, cost and margin columns when exported by an ADMIN.

### Fixed-price missions

A mission is billed either by the day or as a fixed price paid on milestones; days are still declared in both cases, because they are the cost and the proof of delivery.

```prisma
enum BillingType { TIME_AND_MATERIALS FIXED_PRICE }
// Mission
billingType  BillingType @default(TIME_AND_MATERIALS)
fixedAmount  Decimal?    @db.Decimal(12, 2) // required when FIXED_PRICE

enum MilestoneStatus { PLANNED INVOICED CANCELLED }

model BillingMilestone {
  id        String          @id @default(cuid())
  missionId String          // onDelete: Cascade
  label     String
  amount    Decimal         @db.Decimal(12, 2)
  dueDate   DateTime        @db.Date
  status    MilestoneStatus @default(PLANNED)
  @@index([missionId, dueDate])
}
```

- On a FIXED\_PRICE mission, `Staffing.sellRate` is optional and ignored for revenue; `consultantRate` (or `dailyCost`) stays required, since it is the cost.
- Revenue of a fixed-price mission in a month = sum of milestones due that month (PLANNED or INVOICED); cost = validated days × cost rate, as for any staffing.
- The mission page shows the fixed amount, the milestones, the days consumed and the margin to date (milestones due so far minus cost so far). A warning appears when cost to date exceeds 80 % of the fixed amount.
- Sum of milestone amounts must equal `fixedAmount` before the mission can go ACTIVE.

### Who sees what

Filtering happens in the server queries (Prisma `select`), not only in the UI.

| Data | ADMIN | COMMERCIAL | MANAGER | CONSULTANT |
| --- | --- | --- | --- | --- |
| `sellRate` | all | all | missions they manage | never |
| `consultantRate` | all | never | never | their own staffings only |
| `dailyCost` | all | never | never | never |
| Margin amounts | all | margin % only | never | never |

### Out of scope

Incentive rules (`ConsultantSponsorship.sharePercent`) can be written once margin exists; they stay behind `FEATURE_INCENTIVES` until Ortal fixes the rules.

### Acceptance criteria

- [ ] Existing `dailyRate` values are found in `sellRate` and `targetRate` after migration.
- [ ] Logged in as a consultant, no page, server action response or export contains a `sellRate` or a margin.
- [ ] A mission cannot go ACTIVE while a freelance staffing lacks either rate.
- [ ] The finance month view total equals the sum of validated days × rates, checked by a test on seed data.

## F4 — Contract type, supplier data, CV and LinkedIn import

Every consultant is marked employee or freelance; a freelance gets a supplier record with the compliance documents Ortal must collect; and any profile can be pre-filled from a CV or a LinkedIn PDF export, reviewed field by field before saving. A direct LinkedIn import is not possible: the API only returns name, headline and photo of the signed-in member, and positions or skills require an approved LinkedIn partner program ([LinkedIn docs](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access)).

### Contract type

```prisma
enum ContractType { EMPLOYEE FREELANCE }
// Consultant
contractType ContractType @default(FREELANCE)
```

- Existing consultants become FREELANCE in the migration; ADMIN corrects the employees.
- Badge and filter on the profiles list; EMPLOYEE requires `dailyCost` (F3) before staffing on an ACTIVE mission.

### Supplier record (freelance only)

```prisma
model SupplierProfile {
  id                String    @id @default(cuid())
  consultantId      String    @unique
  companyName       String
  legalForm         String?   // SASU, EURL, EI...
  siren             String?   @unique  // 9 digits, CHECK
  siret             String?            // 14 digits, CHECK
  vatNumber         String?
  address           String?
  paymentTermsDays  Int?      // agreed payment term
  contractStart     DateTime? @db.Date // framework contract
  contractEnd       DateTime? @db.Date
  notes             String?
  documents         ComplianceDocument[]
}

enum ComplianceDocType { URSSAF_VIGILANCE REGISTRATION_PROOF RC_PRO_INSURANCE FRAMEWORK_CONTRACT OTHER }

model ComplianceDocument {
  id           String            @id @default(cuid())
  supplierId   String
  type         ComplianceDocType
  issuedAt     DateTime          @db.Date
  expiresAt    DateTime?         @db.Date // vigilance: issuedAt + 6 months
  filePath     String            // private volume on the VPS, never under /public
  verifiedById String?           // ADMIN who checked the security code on urssaf.fr
  verifiedAt   DateTime?
  createdAt    DateTime          @default(now())
}
```

- **SIREN autofill**: typing a SIREN or company name calls the free, keyless API Recherche d’entreprises (`recherche-entreprises.api.gouv.fr`, about 7 requests per second) and fills name, legal form, address and head-office SIRET.
- **Duty of vigilance**: for contracts of at least 5,000 € excl. VAT, the client company must obtain the URSSAF vigilance certificate and a registration proof at signature, then every six months until the end of the contract (Code du travail L8222-1, D8222-5). The app tracks expiry and, through the F2 channels, reminds the consultant 30 days before and the ADMIN on the day it lapses. The supplier page shows a green, orange or red compliance status.
- **Bank details are not stored** (decision D7): they stay in Ortal’s accounting.

### CV and LinkedIn PDF import

The consultant, or an ADMIN or COMMERCIAL user, uploads a PDF or DOCX: a CV, or the profile PDF that LinkedIn generates from “More → Save to PDF”. The same flow creates a new profile from `/profiles/new`.

1. Text extraction (`pdf-parse` for PDF, `mammoth` for DOCX); scanned PDFs without text are refused with a message.
2. LLM extraction into a fixed JSON schema: title, location, summary, experiences (client, title, dates, description), certifications (name, issuer, date), skills (name, years of practice, evidence quote).
3. Skill mapping against the `Skill` catalog: exact, then normalised (case, accents, “S/4” ≈ “S/4HANA”), then an alias table. Unknown skills become proposals that an ADMIN accepts into the catalog or maps to an existing skill.
4. **Levels are never invented.** The import proposes a level from years of practice (under 2 years = 2, 2–5 = 3, 5–10 = 4, over 10 = 5), shown as a suggestion that a person confirms.
5. Review screen: current value next to proposed value for every field, accept, edit or reject per line; “Apply” writes everything in one transaction and logs it in `AuditLog`.

```prisma
enum ImportStatus { PENDING_REVIEW APPLIED DISCARDED FAILED }

model ProfileImport {
  id            String       @id @default(cuid())
  consultantId  String?      // null when creating a new profile
  sourceType    String       // LINKEDIN_PDF | CV
  fileName      String
  fileHash      String
  extracted     Json         // raw LLM output
  model         String
  promptVersion String
  status        ImportStatus @default(PENDING_REVIEW)
  createdById   String
  createdAt     DateTime     @default(now())
  appliedAt     DateTime?
}
```

- The uploaded file is deleted 30 days after the import is applied or discarded; `extracted` is kept for audit.
- The LLM call goes through the shared adapter (Claude Haiku on the Anthropic API, D6). The upload screen tells the person that the CV is processed by an external AI provider.

### Acceptance criteria

- [ ] Entering a valid SIREN fills company name, legal form and address.
- [ ] A vigilance certificate issued on 1 January shows orange from 1 June and red from 1 July, and both reminders are sent.
- [ ] Importing a LinkedIn PDF export of a seed consultant proposes experiences and skills, and nothing is written before “Apply”.
- [ ] A skill absent from the catalog never creates a `Skill` row without an ADMIN accepting it.

## F5 — Market watch: job offers to prospect signals

A daily job collects SAP job offers (permanent and freelance) from legitimate APIs, has an LLM read each one, groups them by company and scores each company against Ortal’s bench; a commercial user turns the best signals into accounts and opportunities in one click. An offer is not a lead: it is evidence that a company has an SAP need, a budget and often a project, and the value comes from aggregating and qualifying those signals, which is where the AI earns its place.

### Two kinds of signal

- **End client** (the company hires directly): a prospect. A permanent SAP hire often means a project starting or a team short-staffed, which Ortal can fill with a freelance while the position stays open.
- **Intermediary** (an IT services firm or recruitment agency posts the mission): not a prospect but a placement channel, since Ortal can propose a consultant to that intermediary. It also reveals where competitors are staffing. When the offer names the end client, the signal is attached to that client too.

### Sources

| Source | Access | What it brings | Status |
| --- | --- | --- | --- |
| [France Travail – API Offres d’emploi](https://www.data.gouv.fr/dataservices/api-offres-demploi) | Free, licence accepted on francetravail.io | Active offers collected by France Travail and partner sites that consented to API redistribution; mostly permanent and fixed-term contracts | v1 |
| [Adzuna API](https://developer.adzuna.com/overview) | Free app id and key, rate-limited | Aggregated job ads, France index | v1 |
| Free-Work | No public API found | The main French board for SAP freelance missions | Only through an agreement with them (D8) |
| LinkedIn Jobs, Indeed | Terms forbid automated collection | — | Excluded |

v1 will therefore surface mostly permanent-hire signals; freelance mission coverage depends on D8.

### Pipeline (daily, in the worker)

1. **Fetch** each saved `WatchQuery` (keywords such as “SAP S/4HANA”, “SAP SD”, “SAP FI CO”, “SAP CCM”; location; contract types), editable by ADMIN. Upsert `JobPosting` by (source, externalId).
2. **Pre-filter** without AI: keep offers that mention SAP in title or description; the rest is stored as `FILTERED` and never sent to the LLM.
3. **De-duplicate** across sources: same normalised company, title and city within 14 days ⇒ `duplicateOfId`.
4. **Enrich with the LLM**, one call per offer, cached by content hash, structured output: relevant (bool); poster type (END\_CLIENT, IT\_SERVICES, RECRUITMENT\_AGENCY, UNKNOWN); end client name if stated; contract type; SAP modules and skills mapped to `Skill` ids with a required level; project type (S/4 migration, rollout, upgrade, run/AMS, greenfield, other); seniority; start date; duration; daily rate if stated; remote policy; confidence; one evidence quote per field.
5. **Resolve the company**: match an existing `Account` by SIREN or name; otherwise look it up in API Recherche d’entreprises and store the SIREN candidate with its confidence. No `Account` is ever created automatically.
6. **Aggregate** into one `MarketSignal` per company over a rolling 60 days: offer count, modules, project types, first and last seen.
7. **Score** 0–100 with a visible breakdown: fit of extracted skills with the bench (reusing `lib/matching.ts`), availability of matching consultants in the start window, poster type (end client above intermediary), freshness, and account status (existing client above unknown company).
8. **Inbox** for COMMERCIAL and ADMIN (`/signals`), sorted by score: Convert (creates the `Account` as PROSPECT if needed and an `Opportunity` at LEAD with required skills pre-filled and the offers linked), Dismiss with a reason (not SAP, competitor, too small, already known, wrong company), Snooze 30 days, Watch.
9. **Weekly digest** every Monday by email: the ten best new or rising signals.

### Availability, needed by step 7 and by existing pre-matching

The current pre-matching ranks profiles on skills only. A new `lib/availability.ts` returns, per consultant and month, free capacity = 100 % minus the allocations of overlapping staffings. The opportunity page’s pre-matching shows it next to the score, and F5 uses it to say “2 matching consultants free from February”.

### Data model

```prisma
model WatchQuery {
  id            String   @id @default(cuid())
  label         String
  keywords      String
  location      String?
  contractTypes String[]
  active        Boolean  @default(true)
}

enum PostingStatus { NEW FILTERED ENRICHED DUPLICATE FAILED }

model JobPosting {
  id            String        @id @default(cuid())
  source        String        // france_travail | adzuna
  externalId    String
  url           String
  title         String
  companyRaw    String?
  location      String?
  contractType  String?
  publishedAt   DateTime?
  description   String
  contentHash   String
  status        PostingStatus @default(NEW)
  duplicateOfId String?
  enrichment    Json?         // LLM output incl. evidence quotes
  model         String?
  promptVersion String?
  signalId      String?
  fetchedAt     DateTime      @default(now())
  @@unique([source, externalId])
  @@index([contentHash])
}

enum SignalStatus { OPEN CONVERTED DISMISSED SNOOZED WATCHED }

model MarketSignal {
  id               String       @id @default(cuid())
  companyName      String
  siren            String?
  accountId        String?      // set when matched or converted
  kind             String       // END_CLIENT | INTERMEDIARY
  score            Int
  scoreBreakdown   Json
  summary          String       // one line written by the LLM, evidence-backed
  status           SignalStatus @default(OPEN)
  dismissReason    String?
  snoozedUntil     DateTime?
  opportunityId    String?      // set on conversion
  firstSeenAt      DateTime
  lastSeenAt       DateTime
  postings         JobPosting[]
  @@index([status, score])
}
```

### Showing the AI at work

This is the part of the app that demonstrates AI to Ortal’s consultants, so every result explains itself.

- A signal page shows each extracted field with the quote it came from, the model and prompt version, and the score breakdown.
- An “AI runs” page lists each nightly run (`JobRun`): offers fetched, filtered, enriched, duplicates, signals created, tokens used and estimated cost.
- Precision is tracked from user actions: converted signals against signals dismissed as “not SAP” or “wrong company”, per month and per prompt version.

### Retention

Postings are deleted after 90 days unless their signal was converted. Recruiter names or emails found in a description are not extracted into fields.

### Acceptance criteria

- [ ] A run with France Travail and Adzuna keys stores postings, enriches only SAP offers, and records counts in `JobRun`.
- [ ] Running the job twice in a day calls the LLM zero times for already-enriched content.
- [ ] The same offer published on both sources produces one signal entry, not two.
- [ ] Converting a signal creates exactly one account (or reuses the matched one) and one LEAD opportunity with skills pre-filled and the source links attached.
- [ ] Every field shown on a signal page has its evidence quote.

## Cross-cutting building blocks

Three pieces are shared by several features and should land with the first feature that needs them: the worker with F2, the LLM adapter and file storage with F4.

### Worker service

- A `worker` service in `docker-compose.yml`, built from the same image, running `worker/index.ts` with `node-cron`; scheduled jobs never run inside the Next.js process.
- Schedules (Europe/Paris): reminders 07:00 daily, market watch 06:00 daily, digest Monday 08:00, compliance expiry 07:30 daily, file cleanup 02:00 daily.
- Every job is idempotent and takes a Postgres advisory lock, so a restart or a double trigger sends nothing twice.
- ADMIN can trigger any job by hand from `/admin/jobs`.

```prisma
model JobRun {
  id         String    @id @default(cuid())
  job        String    // reminders | market_watch | digest | compliance | cleanup
  startedAt  DateTime  @default(now())
  finishedAt DateTime?
  status     String    // RUNNING | OK | FAILED
  stats      Json?     // counts, tokens, estimated cost
  error      String?
  @@index([job, startedAt])
}
```

### LLM adapter

- `lib/llm/` exposes one function: `extract(schema, input, { prompt, promptVersion })` returning `{ data, model, usage }`. `schema` is a zod schema; output that fails validation is retried once, then the item is marked FAILED.
- One provider for now: the Anthropic API with Claude Haiku, model set by LLM\_MODEL (D6). The interface stays provider-neutral so another endpoint can be added later without touching the features.
- Prompts live in the repo (`lib/llm/prompts/`) with a version constant; changing a prompt bumps the version stored on every result.
- Token usage is added to the current `JobRun` or `ProfileImport`.

### File storage

- Uploads (CVs, compliance documents) go to a named Docker volume mounted at `UPLOAD_DIR`, outside `/public`.
- Files are served only through an authenticated route that applies the same rights as the page showing them.

### New environment variables

`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `APP_BASE_URL`, `REMINDER_OFFSETS`, `REMINDER_ESCALATION`, `UPLOAD_DIR`, `ANTHROPIC_API_KEY`, `LLM_MODEL` (default `claude-haiku-5-5`), `FRANCE_TRAVAIL_CLIENT_ID`, `FRANCE_TRAVAIL_CLIENT_SECRET`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`. All are added to `.env.example` with a comment.

## F6 — SAP market radar and lead agent

F6 turns the job-offer watch of F5 into a radar of SAP accounts in France: it collects evidence of SAP use and SAP projects from several legitimate public sources, keeps one living picture per company (what SAP it runs, what project it is in, how urgent), and lets an agent prepare a complete lead file that a person checks and acts on. The unit moves from the offer to the account: an offer, a tender, a press article or a merger notice is one piece of evidence about a company.

The market has a clock. SAP mainstream maintenance for SAP ERP 6.0 (ECC) ends at the end of 2027, paid extended maintenance runs to the end of 2030, and a private-edition transition option reaches 2033 ([SAPinsider](https://sapinsider.org/blogs/sap-support-deadlines-2027-2030-2033/)). Every French company still on ECC therefore has a migration project ahead of it; the radar’s first job is to know who they are and where each stands.

### Sources

| Source | Access | What it reveals | Phase |
| --- | --- | --- | --- |
| Job offers: Adzuna (live), France Travail | APIs from F5 | Hiring for SAP roles, modules, project type | In place |
| [BOAMP](https://www.data.gouv.fr/datasets/api-boamp) (DILA) | Free open-data API, Licence Ouverte | French public tenders and award notices mentioning SAP (maintenance, migration, licences); buyer SIRET, deadlines, winners | v1 |
| [TED Search API](https://docs.ted.europa.eu/api/latest/search.html) | Anonymous access for published notices | Above-threshold EU notices by French buyers | v1 |
| [DECP consolidated](https://www.data.gouv.fr/datasets/donnees-essentielles-de-la-commande-publique-consolidees-format-tabulaire) | Open data, daily Parquet/CSV | Awarded public contracts with amount, duration and holder: SAP support contracts reaching their end become renewal opportunities | v1 |
| [BODACC](https://www.data.gouv.fr/dataservices/api-bulletin-officiel-des-annonces-civiles-et-commerciales-bodacc) (DILA) | Free open-data API | Mergers, sales of business, restructurings of companies already known to run SAP: carve-out and integration triggers | v1 |
| French IT press and newsroom RSS feeds | Public RSS, list kept in the app | “X chooses S/4HANA”, go-lives, programme launches, integrator wins | v1 |
| [GDELT DOC 2.0](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) | Free, no key | Wider news coverage, filtered on French sources | v2 |
| API Recherche d’entreprises | Free (in place, F4) | SIREN, size bracket, sector, head office, public officers | In place |
| Documents a user drops in (annual report, article, PDF) | Upload or URL | Anything the sources miss; read by the same extraction | v1 |
| Paid company data (financials) | Decision D10 | Revenue and growth for sizing | Optional |

Excluded, as in F5: LinkedIn, Indeed and any site whose terms forbid automated collection.

### Evidence and account picture

1. Every collected item becomes an `Evidence` row (source, URL, date, raw text, licence) linked to an `Account` resolved by SIREN; unmatched companies wait in a resolution queue with a candidate SIREN, never auto-created.
2. The LLM extracts typed **facts** from each evidence, each with its quote: `SAP_PRODUCT` (ECC, S/4HANA, BW, SuccessFactors, Ariba, Concur, CCM, TPM…, with version when stated), `PROJECT` (type: migration, rollout, upgrade, run/AMS, carve-out, greenfield; phase: study, tender, selection, build, rollout, hypercare, run; dates), `PARTNER` (integrator, with role), `CONTRACT` (public contract with amount, start, duration, holder), `TRIGGER` (merger, sale, new site, leadership change in a public release), `HIRING` (role, module, contract type).
3. An account’s **SAP picture** is recomputed from its facts: installed base with confidence, current project and phase, integrators in place, contract end dates, open roles; each line links to its evidence. Contradictions are shown, not hidden.
4. A **timeline** per account lists every evidence by date, so a person sees how the story built up.

### Scoring

- **Heat** (0–100) per account, with its breakdown: need (project or migration pressure: ECC without S/4 signal scores higher as 2027 approaches), timing (phase and dates), fit (modules against Ortal’s bench), access (existing relationship, contacts in the CRM), momentum (evidence volume in the last 30 days against the 90 before).
- Public SAP support contracts ending within 12 months raise timing; an integrator already engaged lowers access but makes the account a subcontracting route.
- **Learning**: each month the weights are refitted on outcomes (converted, won, lost, dismissed with reason) with a plain logistic regression; the new weights are shown next to the old ones and an ADMIN applies them.

### Lead agent

On demand, or automatically when an account crosses a heat threshold, an agent prepares a **lead file**. It works in steps with tools and stops at the file: it never sends anything and never creates records without a person.

- Tools: search the account’s evidence; run new targeted searches in the sources above; read an allowed URL; look up the company register; match and check availability of Ortal consultants; read CRM history (contacts, past opportunities, missions); write a section of the file.
- The file contains: an executive summary in five lines; the SAP picture and timeline with sources; the need hypothesis (what, when, why now) with its confidence; Ortal’s angle (two or three consultants with availability, comparable past missions); whom to approach (roles, CRM contacts, names only when they appear in a public professional source, with that source); competition and integrators in place; qualification questions; a three-step approach plan; draft messages (email and a short note) that quote real evidence.
- Every statement is tied to evidence or marked as an assumption. A person reviews the file section by section, edits it, then converts it into an opportunity with its tasks.
- Watched accounts get an alert when new evidence arrives, with a one-paragraph “what changed”.

### Ask the radar

A question box over the evidence base (“which ECC companies in food and drink are hiring SAP people in Brittany?”, “which public SAP support contracts end in 2027?”): the model turns the question into filters and queries on the radar’s tables, shows the filters it used, and returns accounts with their evidence. It reads only the app’s data.

### Compliance

- Only open-licence data, official APIs and public RSS, each source’s licence recorded on its evidence.
- B2B prospecting under legitimate interest: minimal personal data (role, public professional source), a do-not-contact list checked before any draft, information and opt-out sentence in every draft message, retention of personal data limited to 24 months without contact.
- Evidence text is kept for 24 months; facts and links stay.

### Models

Haiku extracts facts at scale; the lead agent runs on Haiku by default with the option of a larger model for the file synthesis only (D11). Every call is logged with tokens and cost per account and per lead file.

### Acceptance criteria

- [ ] A public tender mentioning SAP, a job offer and a press article about the same company end up as three evidences on one account, with one SAP picture and one timeline.
- [ ] An awarded public SAP support contract ending within 12 months appears in a “renewals” view with its holder and end date.
- [ ] A lead file shows a source or an “assumption” tag on every factual sentence; converting it creates exactly one opportunity.
- [ ] Asking the radar returns accounts and shows the filters used; it cannot read outside the app’s tables.
- [ ] Tests run on recorded fixtures for every source; no test calls the network.

## Open decisions

Each decision has a proposed default, which the spec already follows; changing one only changes the feature named.

| # | Decision | Proposed default | Affects |
| --- | --- | --- | --- |
| D1 | Existing timesheet data in production | Drop it if it is only seed or test data; otherwise convert hours ÷ 8 rounded to the half-day onto the matching staffing | F1 |
| D2 | Who validates reports | ADMIN only; mission managers have read-only access | F1 |
| D3 | Employee cost model | One `dailyCost` per employee, entered by ADMIN, current value used for all months (no history) | F3 |
| D4 | Consultants seeing their own rate | Yes, their own `consultantRate` only | F3 |
| D5 | Reminder channels | Email in v1, web push in v1.1; WhatsApp or SMS only if email proves insufficient, since it adds a paid provider | F2 |
| D6 | Which model reads CVs and offers | Decided: Claude Haiku (claude-haiku-5-5) on the Anthropic API for both CVs and job offers; no self-hosted model for now | F4, F5 |
| D7 | Storing freelancers’ bank details | No; they stay in Ortal’s accounting | F4 |
| D8 | Freelance mission source | Ask Free-Work for a partner feed; until then, freelance coverage is limited to what France Travail and Adzuna carry | F5 |
| D9 | Invoicing from validated reports (client invoice, freelance payment tracking) | Next spec, once F1 and F3 are in use | — |

Decisions for F6:

| # | Decision | Proposed default | Affects |
| --- | --- | --- | --- |
| D10 | Paid company data (financials, e.g. a company-data API) | Not in v1; free sources only, revisit when scoring needs company size beyond the register’s brackets | F6 |
| D11 | Model for the lead file synthesis | Haiku by default; a setting allows a larger model for the synthesis step only, with cost shown per file | F6 |
| D12 | Automatic lead files | Generated automatically for accounts whose heat crosses 75, at most 5 a day; others on demand | F6 |
| D13 | Press feeds | Start with a short list of French IT press and SAP ecosystem newsroom RSS feeds, editable by ADMIN; each checked for a working public feed at setup | F6 |

## Sources

- [LinkedIn API — getting access and permissions](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access)
- [API Offres d’emploi (France Travail) on data.gouv.fr](https://www.data.gouv.fr/dataservices/api-offres-demploi)
- [Adzuna API overview](https://developer.adzuna.com/overview)
- [API Recherche d’entreprises on data.gouv.fr](https://www.data.gouv.fr/dataservices/api-recherche-dentreprises)
- [Attestation de vigilance — service-public.fr](https://entreprendre.service-public.gouv.fr/vosdroits/F31422?profil=tout)
