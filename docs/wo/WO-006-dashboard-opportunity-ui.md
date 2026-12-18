# WO-006 — Dashboard and opportunity page from the reference

- **Screens**: `docs/design/screens/dashboard.*`, `docs/design/screens/opportunity.*`; `docs/design/README.md` for every other page.
- **Branch**: `feat/wo-006-dashboard-ui` from `feat/wo-005-rates-margin`. Read `docs/wo/README.md` first.

## Goal

The first page people see tells them what needs their attention, from real data produced by WO-001 to WO-005; the opportunity page and the remaining list pages match the reference.

## Deliverables

### 1. Admin dashboard (`/dashboard`, ADMIN and COMMERCIAL) after `dashboard.*`

- Header: date, working days left before month end, global search (accounts, opportunities, missions, consultants by name; simple `ILIKE`, results in a dropdown), "Nouvelle opportunité".
- KPI cards: reports submitted for the current month (x / y, progress bar, next automatic reminder date from WO-003); reports to validate (link to month view); forecast margin for the month (WO-005; hidden for COMMERCIAL amounts, shown as %); new AI signals (dark card, count of OPEN, count with score ≥ 80).
- "À traiter" list, each item with one action button, built from:
  - consultants who have not submitted (count, "Relancer maintenant" triggers the reminder job for them now, with dedup);
  - compliance documents expiring within 30 days or expired (WO-002);
  - staffings ending within 45 days with no follow-up staffing, with the number of OPEN signals matching that consultant;
  - staffings with incomplete rates (WO-005).
  Show at most six items, most urgent first; "Tout est à jour" when empty.
- Pipeline: four open stages with count, amount and weighted amount.
- Best AI signals: top three OPEN signals.
- Upcoming availability: free capacity per consultant for the next two months (`lib/availability.ts`), colours as in the reference.

### 2. Consultant dashboard (`/dashboard`, CONSULTANT)

Not in the reference; build it with the same components: their current report status with a link, days declared vs working days, next reminder date, their compliance documents status (freelance), and their current staffing with end date.

### 3. Opportunity page (`/opportunities/[id]`) after `opportunity.*`

Breadcrumb, title, AI origin chip when created from a signal (link to the signal), stage stepper with the next-stage button, key figures, pre-matching table with score bar, skills, availability (WO-004) and "Proposer" (creates a DRAFT staffing proposal or opens the staffing form pre-filled, whichever exists in the code), needs, contacts, history (from `AuditLog` and stage changes).

### 4. Remaining pages

Accounts, contacts, missions, opportunities list, profiles list, admin users and login: restyle with `docs/design/tokens.css` classes (page head, cards, tables, chips, buttons, segmented filters). No new layout, no behaviour change.

## Acceptance criteria

- [ ] Every number on the dashboard comes from a query, none is hard-coded; a test seeds a known state and checks the KPI values and the "À traiter" items.
- [ ] A COMMERCIAL user sees no cost or margin amount on the dashboard.
- [ ] "Relancer maintenant" sends nothing to a consultant already reminded today.
- [ ] Captures `dashboard`, `dashboard-consultant`, `opportunity` and one capture per restyled list page in the PR.

## Out of scope

Mobile layout, new features.
