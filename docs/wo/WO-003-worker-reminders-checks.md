# WO-003 — Worker, reminders and consistency checks (F2)

- **Spec**: `docs/specs/next-features.md`, section **F2**, plus "Cross-cutting building blocks" (worker service, `JobRun`) and decision D5.
- **Screens**: `docs/design/screens/activity-admin.*` (warnings column, "Relances automatiques" card), `docs/design/screens/activity.*` ("Contrôles" block).
- **Branch**: `feat/wo-003-worker-reminders` from `feat/wo-002-profiles-cv-import`. Read `docs/wo/README.md` first.

## Goal

A worker runs scheduled jobs; consultants with an active staffing get targeted reminders until their monthly report is submitted; every report is checked by deterministic rules; compliance documents are chased before they expire.

## Deliverables

### 1. Worker service

- `worker/index.ts` run with `tsx` (or compiled) by a new `worker` service in `docker-compose.yml` built from the same image, sharing `DATABASE_URL` and `UPLOAD_DIR`.
- `node-cron` schedules in `Europe/Paris`: reminders 07:00 daily, compliance 07:30 daily, cleanup 02:00 daily. WO-004 adds market watch and digest.
- Each job: idempotent, runs inside a Postgres advisory lock (`pg_try_advisory_lock` on a constant per job), writes a `JobRun` row (status, stats JSON, error).
- `/admin/jobs` (ADMIN): last runs per job with stats, and a "Lancer maintenant" button per job that runs it in the app process with the same lock.
- A job function takes `now` as a parameter, so tests run it at any date.

### 2. Notifications

- `Notification` model as in the spec (with `dedupKey @unique`).
- `NotificationChannel` interface; `email` channel with `nodemailer` and `SMTP_*` / `MAIL_FROM` variables.
- When `SMTP_HOST` is missing, a `dev-mail` channel writes each message as an `.eml` file under `var/mail/` and marks it SENT; tests use an in-memory channel.
- Email templates in French, plain and short, with the app link (`APP_BASE_URL`). Web push and SMS/WhatsApp are out of scope.

### 3. Reminder job

- Offsets from `REMINDER_OFFSETS` (default `-5,-2,+1`) and `REMINDER_ESCALATION` (default `+3`), in working days relative to the month's last working day (use `lib/calendar.ts`).
- Recipients: active consultants with at least one staffing overlapping the month whose report is missing, DRAFT or (from M+1) REJECTED.
- Content: working days in the month, active staffings with allocation, "ton rapport pré-rempli t'attend" when pre-fill applies (same rule as F1, including the over-allocation rule), link to `/activity/<month>`.
- Escalation to every ADMIN at M+3: list of missing reports with links.
- Rejection email sent when a report is rejected (from the F1 action, through the same channel and dedup).
- `dedupKey` = `<type>:<consultantId>:<month>`: a second run the same day sends nothing.

### 4. Consistency checks `lib/activity-checks.ts`

- Pure function `checkReport(report, staffings, calendar) → Finding[]` implementing C1–C6 from the spec (C7 comes with WO-005). Findings have `code`, `severity` (`block` | `warning`), `message` (French), `dates`.
- Used on save, on submit (blocks submit on `block`), in the consultant "Contrôles" block, in the admin month view (warnings column with the first finding as chip, count on hover) and in bulk validation (only reports with no warnings are selectable).
- Replace any duplicated invariant code from WO-001 with calls to this function where it fits; keep server-side enforcement.

### 5. Compliance job

- For each `ComplianceDocument` (from WO-002): email the consultant 30 days and 7 days before `expiresAt`, and every ADMIN on the day it lapses; dedup per document and threshold.
- A freelance with an ACTIVE staffing and no valid vigilance certificate appears in the admin escalation email.

### 6. Cleanup job

- Calls `cleanupExpiredFiles()` from WO-002.

### 7. Admin month view

- "Relances automatiques" card after the reference: the next scheduled reminders for the month with recipient counts, computed from the same logic as the job (dry run).
- Warnings column and filters as in the reference.

## Acceptance criteria

- [ ] Spec F2 acceptance criteria, with tests that run the reminder job at fixed dates (M−5, M−2, M+1, M+3) on seed-like data.
- [ ] Running any job twice the same day creates a second `JobRun` but no second notification.
- [ ] With no SMTP configured, reminders land as `.eml` files and `/admin/jobs` shows the counts.
- [ ] C1–C6 each have one passing and one failing unit test.
- [ ] `docker compose up` starts `db`, `app` and `worker`; the worker logs its schedule at start.
- [ ] Captures `activity` and `activity-admin` updated in the PR.

## Out of scope

Web push, SMS/WhatsApp, market watch jobs (WO-004), C7 (WO-005).
