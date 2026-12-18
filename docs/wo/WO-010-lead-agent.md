# WO-010 — Lead agent and lead files (F6, part 3)

- **Spec**: section **F6** ("Lead agent", "Compliance", "Models"), decisions D11, D12.
- **Branch**: `feat/wo-010-lead-agent` from `feat/wo-009-radar-accounts` (or `main`).

## Goal

From an account, an agent prepares a complete, sourced lead file; a person reviews it section by section and turns it into an opportunity. The agent never sends a message, never creates a record and never contacts anyone.

## Deliverables

### 1. Agent runtime `lib/agent/`

- A tool-use loop on the Anthropic Messages API (`tools` parameter), model from `LEAD_AGENT_MODEL` (default `LLM_MODEL`, i.e. Haiku; D11 allows a larger model for the synthesis step via `LEAD_AGENT_SYNTH_MODEL`).
- Hard limits per run: 25 tool calls, 3 minutes, a token budget from `LEAD_AGENT_MAX_TOKENS`; the run stops cleanly and saves what it has when a limit is reached.
- Every step is stored (`AgentRun { id, accountId, status, model, startedAt, finishedAt, tokensIn, tokensOut, costEur }`, `AgentStep { runId, index, tool, input Json, output Json (truncated), durationMs }`) and shown in a collapsible "Comment l'agent a travaillé" panel.
- Fake provider for tests: a scripted sequence of tool calls from fixtures.

### 2. Tools (each a typed function with a zod input schema)

| Tool | Does |
| --- | --- |
| `search_evidence` | Account's evidence and facts, filtered by type and date |
| `search_sources` | Targeted search in BOAMP, TED, press feeds and job postings for this company (WO-008 collectors in query mode), new results saved as evidence |
| `read_url` | Fetches an http(s) URL only if its domain is in an allow-list (sources, press domains, the company's own website from the register) and robots.txt allows it; returns text |
| `company_register` | `lookupCompany` (WO-002) |
| `bench_match` | Consultants matching given modules, with availability (`lib/availability.ts`) |
| `crm_history` | Contacts, opportunities, missions and notes for the account |
| `write_section` | Saves one section of the lead file with its sources |

### 3. Lead file

- `LeadFile { id, accountId, runId, status (DRAFT, REVIEWED, CONVERTED, DISCARDED), sections Json, createdById, reviewedById, opportunityId }`.
- Sections, in order: executive summary (5 lines); SAP picture and timeline; need hypothesis (what, when, why now, confidence); Ortal's angle (2–3 consultants with availability, comparable past missions from the CRM); whom to approach (roles; CRM contacts; a name only when it appears in a public professional source, with that source); competition and integrators; qualification questions; three-step approach plan; draft email and short note.
- Every factual sentence carries a source reference (evidence id) or an "hypothèse" tag; a validator rejects a section with an unsourced factual claim and asks the agent to fix it once.
- Draft messages: French, short, quote one real piece of evidence, end with the information and opt-out sentence; never generated for a domain, email or SIREN on the `DoNotContact` list.

### 4. Screens

- "Préparer le dossier" on the account radar tab starts a run; progress shows live (polling is fine) with the current step.
- `/leads/[id]`: the file, one card per section, each editable, with "Valider la section"; sources open the evidence in a side panel; "Convertir en opportunité" (enabled when every section is validated) creates one `Opportunity` at LEAD with required skills, contacts linked, the approach plan as tasks (`Opportunity` notes if no task model exists), and the drafts attached; "Écarter" with a reason.
- `/leads`: list of files with status, heat, date, owner.
- `/admin/do-not-contact` (ADMIN): manage the list.

### 5. Automatic files (D12)

Worker job daily 06:30: for accounts whose heat crossed 75 since the last run and with no file in the last 30 days, start at most `LEAD_AGENT_DAILY_MAX` (default 5) runs; the digest email lists the new files.

## Acceptance criteria

- [ ] With the fake provider, a run on a demo account produces all nine sections, each factual sentence sourced or tagged as hypothesis.
- [ ] `read_url` refuses a domain outside the allow-list (unit test) and the run continues.
- [ ] A run hitting the tool-call limit stops, saves its sections and shows "incomplet".
- [ ] No draft is produced for a contact on the do-not-contact list.
- [ ] Converting a file twice is impossible; conversion creates exactly one opportunity.
- [ ] Cost per run is shown on the file and summed on `/admin/jobs`.
- [ ] Captures of `/leads/[id]` (in progress and done) in both themes.

## Out of scope

Sending messages, LinkedIn, any contact enrichment from paid sources.
