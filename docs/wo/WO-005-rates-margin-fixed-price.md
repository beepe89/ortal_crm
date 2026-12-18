# WO-005 — Dual rates, margin and fixed-price missions (F3)

- **Spec**: `docs/specs/next-features.md`, section **F3** including "Fixed-price missions", and decisions D3, D4.
- **Screens**: `docs/design/screens/finance.*`.
- **Branch**: `feat/wo-005-rates-margin` from `feat/wo-004-market-watch`. Read `docs/wo/README.md` first.

## Goal

Each staffing carries the client rate and the consultant rate; missions are billed by the day or at a fixed price on milestones; margin is computed from validated days, shown to ADMIN only, and never leaks to consultants.

## Deliverables

### 1. Schema (`3_YYYYMMDD_rates_margin`)

- Rename `Staffing.dailyRate` → `sellRate` and `Consultant.dailyRate` → `targetRate` with `ALTER TABLE … RENAME COLUMN` (values kept).
- Add `Staffing.consultantRate Decimal(10,2)?`, `Consultant.dailyCost Decimal(10,2)?`.
- Add `BillingType`, `Mission.billingType` (default `TIME_AND_MATERIALS`), `Mission.fixedAmount`, `MilestoneStatus`, `BillingMilestone`.
- CHECKs: rates and amounts > 0 when not null.
- Update every reference to the old field names (forms, seed, matching, F1 export).

### 2. Rules `lib/margin.ts`

- `costRate(staffing)`: FREELANCE → `staffing.consultantRate`; EMPLOYEE → `consultant.dailyCost`.
- Mission → ACTIVE is refused unless: T&M missions have `sellRate` on every staffing; every freelance staffing has `consultantRate`; every employee has `dailyCost`; fixed-price missions have `fixedAmount` equal to the sum of their milestones.
- Monthly figures per staffing from VALIDATED billable entries: days, revenue (T&M: days × `sellRate`; fixed price: milestones due that month, attributed to the mission), cost (days × `costRate`), margin, margin %.
- Forecast for the current and next three months: working days × allocation × rates for active staffings, plus planned milestones; never mixed with actuals.
- Employee idle cost: working days with no billable entry × `dailyCost`.
- Saving a staffing with `sellRate` < `costRate` asks for confirmation; every rate change writes `AuditLog` (`staffing.rate_change`, old and new).

### 3. Confidentiality (enforced in loaders and actions)

Apply the "Who sees what" table of the spec. A consultant's pages, server action responses and exports never include `sellRate`, `dailyCost`, milestones or margin; they include `consultantRate` only for their own staffings. COMMERCIAL sees `sellRate` and margin % but not amounts of cost.

### 4. Screens

- `/finance` (ADMIN) after `finance.*`: period switch (month, quarter, year), four KPI cards (revenue, cost, gross margin with change vs previous period, employee idle cost), monthly margin bars (actual vs forecast, eight months), table per staffing with both rates, margin and margin % bar, footer totals, XLSX export.
- Mission page: billing type, rates on each staffing (per rights), fixed amount and milestones editor for fixed price, margin to date, warning when cost to date exceeds 80 % of the fixed amount.
- Staffing form: `consultantRate` pre-filled from `targetRate`.
- Profile page (WO-002): `dailyCost` field for employees (ADMIN only).
- F1 XLSX export: rate, revenue, cost, margin columns when exported by ADMIN.

### 5. Check C7

Add C7 to `lib/activity-checks.ts` (WO-003): billable entry on a staffing whose rates are incomplete for its billing type → warning visible to ADMIN only.

### 6. Seed

Rates on all seeded staffings, one employee with `dailyCost`, one fixed-price mission with three milestones, validated reports for the two previous months so `/finance` has history.

## Acceptance criteria

- [ ] Spec F3 acceptance criteria.
- [ ] Old `dailyRate` values are found in `sellRate` and `targetRate` after migration (test on a pre-migration snapshot).
- [ ] A test logs in as a consultant and asserts that no loader or action used by their pages returns `sellRate`, `dailyCost` or margin fields.
- [ ] A fixed-price mission's monthly revenue equals its milestones due that month, independent of days.
- [ ] `/finance` totals equal the sum of the table rows on seed data (tested).
- [ ] Capture `finance` in the PR.

## Out of scope

Invoicing and payment tracking (D9), incentive rules.
