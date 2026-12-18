# End-to-end scripts (Playwright)

Scenario scripts run against a throw-away Docker stack on seed data. They are not part of `npm test`
(no browser, no database there); each prints `OK`/`FAIL` per check and a final `n/m OK`.

| Script | Covers |
| --- | --- |
| `activity2.mjs` | F1 activity report (grid, rules, submission, validation, reopen, rights) |
| `fiches.mjs` | Profile and mission editing, history, rights |
| `admin2.mjs` | Admin console (accounts, roles, resets) and form validation |
| `edit2.mjs` | Opportunity editing, history, stage changes (run with Bob as MANAGER, see below) |
| `crm2.mjs` | Accounts, contacts, opportunities, missions, incentives |
| `wo2.mjs` | WO-002: profile page, supplier record, compliance, CV import |
| `wo3.mjs` | WO-003: reminder jobs at fixed dates, notifications, checks C1–C6, `/admin/jobs` |
| `wo4.mjs` | WO-004: market watch pipeline, signals inbox, conversion, digest, retention |
| `wo5.mjs` | WO-005: rates confidentiality (consultant payloads), ACTIVE rules, fixed price, `/finance` totals |
| `skills.mjs` | Skill catalogue: categories, rename, aliases, merge, delete, rights |
| `wo12.mjs` | WO-012: theme switch, persistence, server-side data-theme, login cookie, admin default |
| `wo11.mjs` | WO-011: ask the radar (fake provider), chips, refusal, metrics, weight refit and apply, GDELT dedup |
| `wo10.mjs` | WO-010: lead agent (fake provider), sections, sources, review, conversion, limits, do-not-contact, automatic files |
| `wo9.mjs` | WO-009: radar list, filters, account radar tab, watch alerts (renewals page removed) (needs RADAR_DEMO=true) |
| `wo8.mjs` | WO-008: radar sources, evidence, facts, resolution queue, rights (needs RADAR_DEMO=true) |
| `wo7.mjs` | WO-007: end client behind intermediary offers (chips, filter, evidence, decisions, conversion) |
| `wo6.mjs` | WO-006: dashboard KPIs and "À traiter" against SQL, "Relancer maintenant", opportunity page |

Run one from the repository root (needs Docker and `npx playwright install chromium` once):

```bash
export SESSION_SECRET=testsecret-0123456789abcdef POSTGRES_PASSWORD=testpw APP_PORT=3999 COMPANY_LOOKUP=fake APP_BASE_URL=http://localhost:3999 MARKET_DEMO=true MARKET_SOURCES=france_travail,adzuna ADZUNA_APP_ID= ADZUNA_APP_KEY= FRANCE_TRAVAIL_CLIENT_ID= ANTHROPIC_API_KEY= END_CLIENT_WEB_SEARCH=false RADAR_DEMO=true
docker compose -p ortaltest --profile seed build
docker compose -p ortaltest down -v && FEATURE_INCENTIVES=true docker compose -p ortaltest up -d && sleep 10
docker compose -p ortaltest --profile seed run --rm seed
# edit2 only: docker compose -p ortaltest exec -T db psql -U ortal -d ortal_crm -c "update \"User\" set role='MANAGER' where email='bob@ortal.fr';"
node tests/e2e/wo5.mjs
```

Each script changes data: reset the stack (`down -v`, `up`, seed) before running another one.

The `.env` of the repository is read by the test stack too: the empty keys above keep it offline.
