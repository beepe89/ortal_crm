# WO-001 — Monthly activity report (CRA) in man-days

- **Spec**: [`docs/specs/next-features.md`](../specs/next-features.md), section **F1**. Read "Context and principles" first.
- **Issued**: 2026-12-18
- **Branch**: `feat/activity-report` from `main`, one PR.
- **Next WOs**: F2 (reminders and checks) and F3 (dual rates and margin) will be issued once this one is merged. Do not start them here.

## Goal

Replace the weekly hours timesheets with one monthly report per consultant, declared in days and half-days, each billable day tied to a staffing, validated by an ADMIN.

## Deliverables

1. **Migration** (`npm run db:migrate -- --name activity_report`): `ActivityStatus`, `ActivityKind`, `ActivityReport`, `ActivityEntry` as in the spec. Hand-written SQL CHECKs: `days IN (0.5, 1.0)`, `kind <> 'BILLABLE' OR "staffingId" IS NOT NULL`. Drop `Timesheet`, `TimesheetEntry`, `TSStatus` and the `User.approvedTimesheets` relation in the same migration (see decision D1 below).
2. **`lib/calendar.ts`**: working days of a month, French public holidays (fixed dates plus Easter Monday, Ascension Thursday, Whit Monday), `isWorkingDay(date)`.
3. **`lib/activity.ts`**: loading a report with its staffings, the invariants from the spec (date in month, staffing belongs to the consultant, date inside staffing period, total ≤ 1 day per date), pre-fill from allocations, status transitions.
4. **Screens**: `/activity/[month]` (consultant grid, pre-fill, submit), `/activity?month=` (ADMIN month view, validate, reject with reason, reopen, bulk validate), entering a report on a consultant's behalf for ADMIN.
5. **XLSX export** of a month for ADMIN (one row per consultant × staffing: consultant, client, mission, billable days). Use `exceljs`.
6. **Navigation and dashboard**: "Timesheets" becomes "Activity"; dashboard KPIs as in the spec.
7. **Seed**: replace timesheet seed data with activity reports for the demo consultants (one VALIDATED past month, one DRAFT current month).
8. **Tests**: add `vitest`; unit tests for `lib/calendar.ts` (2027 holidays) and for each invariant in `lib/activity.ts`.
9. **README**: "Timesheets" module description updated.

## Decisions applied (see "Open decisions" in the spec)

- **D1**: before writing the migration, check whether the production database holds timesheet rows other than seed data. If it does, stop and report the row count instead of dropping the tables.
- **D2**: only ADMIN validates, rejects and reopens. MANAGER gets read-only access to entries on missions they manage.

## Rules

- No hours anywhere in the UI or the model.
- Rights are enforced in server actions and queries, not only by hiding buttons.
- Reopening a VALIDATED report writes an `AuditLog` entry (`activity.reopen`) with the reason.
- No `prisma db push`; the migration SQL is reviewed and committed.

## Definition of done

- [ ] All F1 acceptance criteria in the spec pass, checked by hand on the seed data.
- [ ] `npm run build` passes and `vitest` is green.
- [ ] Migration applies cleanly on a fresh database and on a copy of the current one.
- [ ] PR description lists any deviation from the spec and why.

## Out of scope

Reminders, consistency warnings beyond the blocking invariants (F2), rates and margin (F3), contract type (F4).
