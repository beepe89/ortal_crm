# WO-002 — Profiles, suppliers, compliance and CV import (F4)

- **Spec**: `docs/specs/next-features.md`, section **F4**, plus "Cross-cutting building blocks" (LLM adapter, file storage) and decisions D6, D7.
- **Screens**: `docs/design/screens/consultant-profile.*`, `docs/design/screens/cv-import.*`.
- **Branch**: `feat/wo-002-profiles-cv-import` from `main`. Read `docs/wo/README.md` first.

## Goal

Every consultant is marked employee or freelance; a freelance has a supplier record and tracked compliance documents; any profile can be created or updated from a CV or a LinkedIn PDF export, through a review screen where a person accepts each proposed change. This WO also delivers the shared LLM adapter and file storage that WO-004 reuses.

## Deliverables

### 1. Schema (one migration `3_YYYYMMDD_profiles_suppliers`)

- `ContractType` enum and `Consultant.contractType` (default `FREELANCE`; existing rows become FREELANCE).
- `SupplierProfile`, `ComplianceDocType`, `ComplianceDocument`, `ImportStatus`, `ProfileImport` as in the spec.
- `SkillAlias { id, skillId, alias @unique }` for skill mapping (lower-cased, accent-free alias).
- `StoredFile { id, path, originalName, mime, size, sha256, uploadedById, createdAt, deleteAfter DateTime? }`; `ComplianceDocument.fileId` and `ProfileImport.fileId` point to it instead of a raw path.
- CHECKs: SIREN 9 digits, SIRET 14 digits when not null.

### 2. LLM adapter `lib/llm/`

- `extract<T>(schema: ZodSchema<T>, input: string, opts: { prompt: string; promptVersion: string }): Promise<{ data: T; model: string; usage: { inputTokens: number; outputTokens: number } }>`.
- Provider `anthropic`: Messages API, model from `LLM_MODEL` (default `claude-haiku-5-5`), key `ANTHROPIC_API_KEY`. Ask for JSON only; validate with zod; on validation failure retry once with the error appended, then throw.
- Provider `fake`: used when `ANTHROPIC_API_KEY` is missing or `LLM_PROVIDER=fake`; returns fixtures from `tests/fixtures/llm/<promptVersion>/*.json` matched by a hash of the input, or a deterministic default.
- Prompts in `lib/llm/prompts/` with an exported `PROMPT_VERSION` each.
- Add `zod` as a dependency.

### 3. File storage `lib/files.ts`

- Saves uploads under `UPLOAD_DIR` (default `./var/uploads`, a named Docker volume in `docker-compose.yml`), never under `public/`.
- Route `app/files/[id]/route.ts` streams a file after checking that the user may see the page that owns it.
- `cleanupExpiredFiles()` deletes files whose `deleteAfter` has passed (called by the worker in WO-003; callable by hand now).

### 4. Company lookup `lib/companies.ts`

- `lookupCompany({ siren } | { query })` against `https://recherche-entreprises.api.gouv.fr/search` (free, no key, about 7 requests per second): returns name, legal form, address, head-office SIRET, SIREN.
- Fake implementation from `tests/fixtures/companies/*.json` in tests. On network error the form stays editable by hand.

### 5. CV import pipeline `lib/profile-import.ts`

1. Text extraction: `pdf-parse` (PDF), `mammoth` (DOCX). A PDF with no text layer is refused with a clear message.
2. `extract()` with the schema from the spec (title, location, summary, experiences, certifications, skills with years and an evidence quote; one evidence quote per proposed field).
3. Skill mapping: exact name, then normalised (case, accents, punctuation; "S/4" ≈ "S/4HANA"), then `SkillAlias`. Unmatched skills become "Hors catalogue" proposals.
4. Level suggestion from years: < 2 → 2, 2–5 → 3, 5–10 → 4, > 10 → 5. Never written without a person confirming.
5. Diff against the current profile: each proposal is `NEW`, `CHANGED`, `UNCHANGED` (hidden by default), `LOWER` (a level below the current one: unticked by default) or `OFF_CATALOG`.
6. `applyImport(importId, acceptedIds, userId)`: one transaction, writes only accepted lines, writes `AuditLog` (`profile.import_apply`), sets `appliedAt`, sets the file's `deleteAfter` to +30 days. An off-catalogue skill is created only if the user is ADMIN; otherwise it stays pending and is listed on the profile for an ADMIN.

### 6. Screens (follow the references)

- `/profiles/[id]`: rebuilt after `consultant-profile.*` — header with contract chip, compliance chip, availability chip; tabs (Vue d'ensemble active; the others may be anchors on the same page); skills with 5-step bars; last experiences and certifications; "Charge à venir" (6 months, allocation from staffings); supplier block; compliance block.
- Supplier form (ADMIN): SIREN field with "Rechercher" filling the other fields from `lookupCompany`; contract dates; payment terms. Bank details are not stored (D7).
- Compliance: upload a document with type and issue date; expiry computed (URSSAF vigilance: +6 months; others: optional expiry entered by hand); status green (valid), orange (expires within 30 days), red (expired or missing vigilance certificate); ADMIN marks "vérifié sur urssaf.fr".
- `/profiles/[id]/import` (upload: PDF or DOCX, up to 10 MB) → `/profiles/[id]/import/[importId]` (review) after `cv-import.*`: sections, checkboxes, current vs proposed, evidence quote, dark notice about the external model, sticky bar with count and "Appliquer à la fiche".
- `/profiles/new`: adds "Créer depuis un CV", which runs the same pipeline with no current profile (everything `NEW`).
- Profiles list: contract chip and compliance dot per row; filter by contract type.

### 7. Rights

| Action | ADMIN | COMMERCIAL | MANAGER | CONSULTANT |
| --- | --- | --- | --- | --- |
| Import a CV | any profile | any profile | — | own profile |
| Apply an import | any | any | — | own (off-catalogue skills stay pending) |
| Edit supplier record | yes | no | no | no (read-only on own) |
| Upload compliance document | yes | no | no | own |
| Mark document verified | yes | no | no | no |

### 8. Seed and fixtures

- Seed: contract types (at least one employee), supplier records for freelancers, compliance documents in each state (valid, expiring, expired), a few skill aliases.
- Fixtures: a synthetic CV for a fictional person as PDF and DOCX, the matching fake LLM output, two company lookups.

## Acceptance criteria

- [ ] Spec F4 acceptance criteria.
- [ ] With no `ANTHROPIC_API_KEY`, importing the fixture CV produces the review screen from the fake provider; nothing is written before "Appliquer".
- [ ] A `LOWER` proposal is unticked by default; applying with it unticked leaves the current level.
- [ ] A consultant cannot open another consultant's import, file or supplier record (tested on the loaders).
- [ ] Captures `consultant-profile` and `cv-import` added to `scripts/screenshots.ts` and shown in the PR.

## Out of scope

Compliance reminders by email (WO-003), the worker (WO-003), `dailyCost` for employees (WO-005).
