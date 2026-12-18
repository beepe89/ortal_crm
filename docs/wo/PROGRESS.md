# Unattended run — progress log

Run started 2026-12-18 (night). Rules: `docs/wo/README.md`. This file is committed on every WO branch; the latest branch has the full log.

## Branch chain

| Order | Branch | PR base | PR |
| --- | --- | --- | --- |
| 0 | `feat/edition-profils-missions-tutoiement` (profile and mission editing, "tu" everywhere; requested before the run) | `main` | #11 |
| 1 | `feat/wo-002-profiles-cv-import` | `feat/edition-profils-missions-tutoiement` | — |
| 2 | `feat/wo-003-worker-reminders` | `feat/wo-002-profiles-cv-import` | — |
| 3 | `feat/wo-004-market-watch` | `feat/wo-003-worker-reminders` | — |
| 4 | `feat/wo-005-rates-margin` | `feat/wo-004-market-watch` | — |
| 5 | `feat/wo-006-dashboard-ui` | `feat/wo-005-rates-margin` | — |

## Run-level decisions

- **WO-002 starts from PR #11's branch instead of `main`.** PR #11 (profile and mission editing, informal "tu" in the UI) was finished right before the run; WO-002 rebuilds the same profile page, so branching from `main` would create conflicts at merge time. PR #11 merged `main` (WO docs), so each PR still shows only its own changes. Merge order: #11, then WO-002 … WO-006.

## Log

### WO-002 — done (PR opened, not merged)

Done: migration `3_20261218_profiles_suppliers`; `lib/llm` (Anthropic SDK structured outputs + fake from fixtures); `lib/files` + `/files/[id]`; `lib/companies` (live keyless API, fake in tests); `lib/profile-import` pipeline; `lib/compliance`, `lib/availability`, `lib/profile-access`; profile page rebuilt after `consultant-profile`; supplier form with SIREN lookup; compliance upload/verify; CV import upload + review after `cv-import`; "Créer depuis un CV"; profiles list (contract chip, compliance dot, filter); seed + fixtures (synthetic PDF/DOCX CVs, fake LLM answers, two companies); captures `consultant-profile`, `cv-import`.
Tests: vitest 79; e2e 37/37 (acceptance criteria and rights); regression suites re-run.
Key decisions (details in the PR): `SkillProposal` model for pending off-catalogue skills; new profile from a CV creates the account with a temporary password; supplier and compliance details visible to ADMIN and the consultant only; `server-only` removed from shared libs so the seed and the worker can import them; fixtures shipped in the image so demo mode works without a key.
Not done: no live smoke test of the Anthropic API or the company directory (no key, network calls forbidden in tests).
