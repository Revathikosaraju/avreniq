# Avreniq

**Where potential meets opportunity.**

Avreniq connects colleges, students and recruiters through campus recruitment. The Angular edition can run as a sample workspace or connect to Supabase. The separate offline edition runs from a local file and stores changes in the browser.

## Open the project

| Edition | Start here | Data |
| --- | --- | --- |
| Offline demo | Open `offline/index.html` directly in Chrome, Edge or another modern browser. Keep the files in that folder together. | Synthetic records and local browser storage |
| Bundled Angular preview | With Node.js 24, run `node scripts/serve.mjs` at the project root and open `http://127.0.0.1:4173`. Run `npm run build` first. Generated build output is not committed. | Synthetic records and local browser storage |
| Angular from source | With Node.js 24, run `npm ci`, then `npm start` and open `http://localhost:4200`. | Sample data until Supabase is configured |

In PowerShell use `npm.cmd` if script execution blocks the `npm` shim. Select **Sample role** in Angular or **Demo role** in the offline edition to switch among the four sample accounts. The editions use separate LocalStorage keys. The current workspace opens as Placement Officer after reloading either sample edition.

## Recruitment workflow

| Role | Main responsibilities |
| --- | --- |
| College Admin | Manage college records and the placement pipeline, export outcomes and inspect organization audit logs through the database |
| Placement Officer | Maintain academic records, manage companies and jobs, review candidates, schedule interviews, issue offers and export outcomes |
| Recruiter | Post jobs for their assigned company and review, shortlist, interview and make offers to their applicants |
| Student | Maintain contact details and skills, browse eligible postings, apply, track interviews, respond to offers and read notifications |

The workspace includes Dashboard, Students, Departments, Companies, Jobs, Applications, Interviews, Offers, Placement Reports, Notifications, Profile and Settings. Role-specific navigation follows the student's or recruiter's access. Placement reports count unique students with an accepted offer and group them by their current department. The report can be downloaded as CSV.

```text
Applied → Under Review → Shortlisted → Interview Scheduled → Selected
            ↓                ↓               ↓                   ↓
          Rejected         Rejected         Rejected       Offer Accepted / Offer Declined
```

Review the academic profile, including department, CGPA, graduation year and active backlogs, in the split Applications view. The server verifies eligibility and prevents repeat applications to the same job. A selection allows an authorized user to issue one offer. The student can accept or decline it before its response deadline.

### Try the full sample flow

1. Switch to **Student** and apply to **Product Analyst** under **Jobs**.
2. Switch to **Placement Officer** and search for Product Analyst in **Applications**. Choose Aarav Mehta.
3. Start review, shortlist, schedule a future interview, select the candidate and issue an offer with a future response deadline.
4. Switch back to **Student**, open **Offers**, choose the offer and accept it. Check **Notifications** for the workflow updates.
5. Switch to **Placement Officer** and download the **Placement Reports** CSV.

## Connect to Supabase

The browser uses a Supabase publishable key or the legacy anon key. Keep secret and service-role keys in trusted server or administration tooling.

### Local stack

Install the Supabase CLI and Docker, then run from the project directory:

```sh
supabase start
supabase status
```

The first start applies all included migrations and loads synthetic seed data. To restore the initial state of a disposable local database, use `supabase db reset`. [Supabase local development guide](https://supabase.com/docs/guides/local-development)

1. Open local Studio and create confirmed Auth users for `admin@avreniq.example`, `officer@avreniq.example`, `recruiter@avreniq.example` and `student@avreniq.example`. Set unique local passwords in Studio.
2. Run the contents of `supabase/link-demo-accounts.sql` in the local SQL editor to link those Auth users to the seeded college, student and company records.
3. Copy `.env.example` to `.env`. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` using `supabase status`. Run `node --env-file-if-exists=.env scripts/configure.mjs`, then `npm start`.
4. Sign in with a linked user. A connected student can upload a PDF resume up to 5 MB. Staff and recruiters assigned to the student's applications can access it through short-lived signed links.

The configuration script writes `public/config.js`, which is copied into the Angular build. Reset the values to empty strings to return to sample mode.

### Hosted deployment

Read the [deployment and live security review](docs/DEPLOYMENT.md) before connecting Netlify.

1. Use a new isolated staging project, or verify the existing project migration history with `supabase migration list --linked` and `supabase db push --dry-run`. All nine original migration versions (202612150001–202612150009) were recovered from the existing hosted migration history. No reconstructed migration is active. The existing hosted project already has these nine versions; do not reset or reapply them. Use a dry run to confirm no pending migrations; never include synthetic seeds in production.
2. In Supabase, configure the deployed site URL and exact allowed redirects. Configure confirmed email, an SMTP sender, password rules (minimum 8, lowercase, uppercase, digit, symbol), and email rate limits. Keep public signup disabled until the migration and staging email tests are complete. An administrator creates confirmed Auth users and assigns trusted profile roles. Insert an `organizations` record, assign its ID in `profiles.organization_id`, and use each Auth user ID as its profile ID. For students, link their existing `students.profile_id` after verifying the enrollment record. For recruiters, insert a `recruiters` row using the member's organization, profile and assigned company. These writes use the trusted SQL editor or a server-side admin process.
3. Import the source project into Netlify and define `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as build variables. `netlify.toml` builds Angular and publishes `dist/avreniq/browser`. Update its content-security policy if the Supabase API uses a custom hostname.
4. Sign in as one user per role in a staging organization. Confirm each role's record visibility, then run a complete application-to-offer workflow and check resume upload and download. Apply synthetic seed data only to an isolated demo database.

[Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations) · [Netlify file-based configuration](https://docs.netlify.com/build/configure-builds/file-based-configuration/)

## Public registration and password recovery

Connected mode provides sign up, email verification, password recovery, and a separate synthetic demo. The application does **not** assign roles at signup. A confirmed user without a profile requests student or recruiter access and checks the status. Unrouted requests remain visible only to their applicants and trusted service administrators.

An administrator with access to the SQL editor independently identifies the college and routes a request:

```sql
select avreniq_private.route_registration(
  'REQUEST_UUID'::uuid, 'VERIFIED_COLLEGE_UUID'::uuid, 'VERIFIED_STUDENT_OR_COMPANY_UUID'::uuid
);
```

The college's admin sees routed pending requests in **Registration requests**. Verify the student enrollment or employer authority independently; review the pre-routed matching student or company shown in the queue, and enter an internal verification case reference. Unique email-matched student enrollment records can be routed automatically; recruiter routing requires a database owner. Approve or decline explicitly. The database rejects cross-college access, duplicate requests, role escalation, and mismatched student emails; verification evidence is private. Never store documents or personal secrets in the case reference.

Use the Supabase confirmation and recovery templates with allowlisted callback URLs. In a staging project, test email delivery, confirmation, signup, request routing, approvals, and password reset via the recovery email. The local PostgreSQL fixture and mocked browser tests do not prove actual email delivery or hosted Auth configuration.

## Synthetic scale checks

`npm run test:scale` creates a uniquely named disposable database, loads 500/5,000 synthetic students, 60/500 jobs, 24/150 companies and 1,000/15,000 applications, and verifies idempotency and counts. It requires a disposable database URL, never a live college database. The included benchmark targets the recovered placement schema, not modules absent from the uploaded ZIP.

`npm run qa:full` reports checks as passed, failed or blocked in `.qa/full/report.json`. It returns nonzero if any check is blocked or failed.

## Source layout

| Path | Contents |
| --- | --- |
| `src/` | Angular workspace, templates and Supabase integration |
| `offline/` | Standalone HTML, CSS and vanilla JavaScript edition, plus shared sample workflow logic |
| `supabase/migrations/` | Schema, tenant policies, application operations, audit triggers and private Storage policies |
| `supabase/seed.sql` | Synthetic college, department, employer, job and candidate records |
| `tests/` | Node unit and PostgreSQL integration suites, Playwright, axe and browser performance budgets |
| `docs/` | Requirements, design and QA results |
| `netlify.toml`, `.github/workflows/qa.yml` | Hosting and continuous verification configuration |

The workspace uses Segoe UI, Inter when installed, and a system sans-serif fallback. The sample and offline editions are intended for synthetic data. Connected account roles and data access are enforced by PostgreSQL. In-app notifications are delivered to the linked student's account. Settings persists the email preference on the profile. Outbound email delivery would require a mail service.

## Run the checks

```sh
npm ci
npm run build
npm test
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

The integration suite requires `AVRENIQ_TEST_DATABASE_URL` for a disposable PostgreSQL server and a user with database creation and role creation permissions. It creates and removes a uniquely named test database. Playwright expects the production build from `npm run build`. Use `npm run test:a11y` or `npm run test:performance` to run those subsets. See [Testing report](docs/TESTING.md) for executed checks and coverage limits.

