# Ortal CRM — UI reference

This folder is the reference for how the app looks and behaves. Any work order that touches a page follows it. The design itself lives in a Claude Design canvas owned by Gilles ([Ortal CRM — UX](https://claude.ai/artifact/5J2SX1MTxzVTz4hK78y9hZ)); this folder is its exported copy, refreshed when the canvas changes.

The app has two themes, `claude` (default) and `not_claude`; see [themes.md](themes.md). The tables below describe the `claude` references; each screen has a `not_claude` twin in `screens/nc-<screen>.*`.

## What is here

| Path | What it is | How to use it |
| --- | --- | --- |
| `tokens.css` | Colours, radii, shadows, type, and the base component classes (shell, card, KPI, button, chip, table, AI patterns) | Import it from `app/globals.css`, or move its content there. Use its variables and classes; do not introduce new colours. |
| `screens/<screen>.png` | Picture of each reference screen | The target layout. Compare your page with it. |
| `screens/<screen>.dc.html` | Source of each reference screen | Exact values (spacing, sizes, colours, copy). Each style is inline on its element. `{{…}}`, `<sc-for>`, `<sc-if>` and `<dc-import>` are template syntax of the design tool; the sample data is in the `<script>` at the bottom. Read it for values, never copy it as code. |

The pictures of the first six screens are half-resolution captures; when a detail is unclear, the `.dc.html` source is authoritative.

## Screens and the features they belong to

| Screen | Files | Feature / WO |
| --- | --- | --- |
| Navigation (shared) | `_sidebar.dc.html` | Shell, every page |
| Dashboard (admin) | `dashboard.*` | WO-006 |
| My activity (consultant CRA) | `activity.*` | F1 — WO-001 |
| Activity, admin month view | `activity-admin.*` | F1 — WO-001; reminders card and warnings: WO-003 |
| Margin | `finance.*` | F3 — WO-005 |
| AI signals | `signals.*` | F5 — WO-004 |
| Opportunity detail | `opportunity.*` | Availability column: WO-004; full page: WO-006 |
| Consultant and supplier profile | `consultant-profile.*` | F4 — WO-002 |
| CV import review | `cv-import.*` | F4 — WO-002 |

Pages that have no reference screen yet (accounts, contacts, missions, admin, login) use the same shell, cards, tables and chips. Do not invent a new pattern for them; ask in the PR if one is missing.

## Layout

- Shell: dark sidebar `var(--sidebar-w)` (248 px) on the left, content to its right with 28 px top and 36 px side padding, 20 px between blocks. The content is fluid; no max-width.
- The sidebar groups links under "Commercial", "Delivery" and "Pilotage", shows only the links a role can open, and marks the current page with `aria-current="page"`. A consultant sees "Tableau de bord" and "Mon activité" only.
- Page header: optional eyebrow (13 px muted), `h1` (28 px, 600), optional subtitle line; actions on the right (secondary buttons first, one primary button last).
- Desktop only for now. Pages must not break below 1280 px, but no mobile layout is designed.

## Typography and numbers

- Geist for the whole UI, Geist Mono only for model names and quoted evidence. Load both with `next/font/google` and expose them as `--font-geist` and `--font-geist-mono`.
- Sizes: page title 28, card title 16, body 14, secondary 13, captions and chips 12. Weights 400, 500, 600 only.
- Every number in a table, KPI or total uses `.num` (tabular figures). French formats: `13,5`, `41 200 €`, `31 %`, dates as `18 déc.` in tables and `18 décembre 2026` in titles.

## Status colours

One meaning per colour, everywhere.

| Meaning | Class | Used for |
| --- | --- | --- |
| Draft, neutral | `.chip` | `ActivityStatus.DRAFT`, staffed / unavailable |
| Waiting for someone else | `.chip--violet` | `SUBMITTED` |
| Done, OK | `.chip--success` | `VALIDATED`, "Aucune alerte", document valid, end client |
| Needs a look | `.chip--warning` | warnings (C3–C6), document expiring, partial availability |
| Blocking or wrong | `.chip--danger` | `REJECTED`, blocking checks (C1, C2), missing rate |
| Not started | `.chip--outline` | no report yet |
| Informative accent | `.chip--accent` | freelance, existing client, skill requirement |
| AI-produced | `.chip--ai` | anything created or proposed by the LLM |

## AI patterns (F4, F5 and anything that uses the LLM)

These are what makes the app a showcase; keep them on every AI surface.

1. **Mark it.** AI-derived content carries the dark `.chip--ai` with the cyan sparkle icon, or sits in an `.ai-summary` block.
2. **Prove it.** Every extracted value is shown next to the passage it came from, in `.evidence`.
3. **Say who.** An `.ai-footer` gives the date, the model name in mono and the prompt version.
4. **A person decides.** AI output is applied only through an explicit button ("Appliquer à la fiche", "Créer l'opportunité"); proposals that would lower existing data are unticked by default.
5. **Say where data went.** When personal data is sent to the external model (CV import), a `.notice-dark` says so before the review.

## Interaction rules

- Grid cell in the activity report: click cycles empty → 1 → ½ → empty. Weekends and public holidays are greyed and not clickable.
- Blocking checks disable the submit button and are listed under "Contrôles"; warnings never block.
- Lists that can be bulk-validated show checkboxes and a primary "Valider la sélection (n)".
- Destructive or sending actions use `.btn--danger-ghost` and ask for a reason when the spec requires one.
- Icons: stroke icons at 1.8 px width, 16–18 px (the `lucide-react` set matches the references). No emoji.
- Text contrast at least 4.5:1: use `--muted` on white and `--muted-tinted` on grey or tinted backgrounds.

## Definition of done for UI work

Every PR that adds or changes a page:

1. Builds the page from `tokens.css` variables and classes; any new class goes into `tokens.css`, not into a page.
2. Includes in its description a screenshot of each touched page at 1440 × 900 on seed data, next to the matching `screens/*.png`. Take them with a small Playwright script (`scripts/screenshots.ts`, added by the first UI PR) that logs in with the seed admin or consultant account, opens each page and saves `screenshots/<page>.png`.
3. Lists every visible difference from the reference and why (missing data, spec change, technical limit).
