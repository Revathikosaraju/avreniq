# Avreniq verification report

Executed on 17 December 2026 against the reconstructed source from the uploaded ZIP, using Node.js 24, disposable PostgreSQL 19 with Auth/Storage database fixtures, and local Playwright Chromium.

| Check | Result | Coverage |
| --- | --- | --- |
| Angular production build | Pass | Compilation, strict templates and bundle budgets |
| Unit | 5 passed | Existing eligibility/workflow/report/scoping plus password policy |
| PostgreSQL integration | 7 passed (suite + 6 subtests) | Tenant and role policies, duplicate application race, workflow, audits, Storage, confirmed-email onboarding and review |
| Synthetic scale | 1 passed | Medium and large dataset counts and idempotency |
| Playwright | 12 passed | Existing Angular/offline workflows, responsive, accessibility, performance, mock Supabase, signup validation, recovery request, isolated demo, registration submission |

The SQL tests ran on an isolated PostgreSQL server, not the user's Supabase project. Auth and Storage were simulated at the database-contract level. Browser tests simulated the Supabase HTTP API; they did not send real mail. Hosted Auth configuration, recovery email completion, production migration history, live integration, external penetration testing, dependency advisory availability and deployment must be verified separately. The synthetic benchmark tests correctness at scale, not hosted load capacity.

Run `npm ci`, `npm run build`, `npm test`, `npm run test:integration`, `npm run test:scale` and `npm run test:e2e`. Set `AVRENIQ_TEST_DATABASE_URL` only to a disposable database server; install Playwright Chromium first. `npm run qa:full` writes a summary and fails for blocked checks.
