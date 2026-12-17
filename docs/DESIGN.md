# Requirements and design

Avreniq serves campus placement teams, graduate applicants and employer recruiters. The primary task is moving an eligible application through a hiring decision while protecting candidate information across colleges and employers.

| Phase | Deliverable |
| --- | --- |
| Requirements | Four roles, 12 workspace modules, eligibility criteria, hiring stages and department outcomes |
| Design | Dashboard overview and split candidate workspace with common typography, spacing, control styles and breakpoints |
| Frontend | Angular workspace and independent local-file demo with the same workflow and navigation conventions |
| Database | PostgreSQL schema, tenant-bound relationships, query indexes, audit records and SQL seed |
| Backend | Supabase Auth, role-scoped policies, private resume Storage and transactional hiring operations |
| Integration | Angular account sign-in, table hydration, role-specific actions and private resume access |
| Testing | Unit, SQL integration, browser workflow, accessibility and performance checks |
| Optimization | Paginated tables, bounded data requests, lazy-loaded Supabase client and production bundle budgets |
| Documentation | Setup, workflows, architecture, QA report and staging checks |
| Deployment | Netlify build configuration and Supabase migrations, with a prebuilt preview in the source ZIP |

## Interface

The dashboard leads with live counts, a six-month application chart, a hiring-stage distribution and recent applications. Applications keeps the record list and candidate detail side by side on wide screens and stacks the detail below the list on narrow screens. Applications support text search and stage filters. Record tables paginate at 25 rows.

The primary color is `#5755A5`, with a `#F7F8FC` background, white surfaces and `#202638` text. The font stack uses Segoe UI and available system fonts. Tables use headers, explicit labeled buttons and text labels on status badges. Native form controls, logical tab order, focus indicators, a skip link and native dialogs support keyboard navigation.

## Data ownership

| Entity | Relationship and access |
| --- | --- |
| Organization and profile | An authenticated person has one role and one college. College boundaries are enforced using organization IDs and composite foreign keys. |
| Departments and students | A department belongs to a college. Placement staff maintain academic eligibility fields. Linked students edit their own contact details and skills. |
| Companies and recruiters | A company belongs to a college. A recruiter has one assigned company and sees applicants to its jobs. |
| Jobs and eligibility rules | Job and eligibility changes commit together. A posting is tied to the same company once applications exist. |
| Applications | One record per student and job. The uniqueness constraint handles concurrent submissions. |
| Interviews and offers | The associated application authorizes access. The interview and its stage update commit together. Offer decisions update the offer and application in one transaction. |
| Notifications and audit logs | A recipient reads their own notifications. Organization audit events are visible to college admins. Audit entries record the actor, entity, operation and time. |
| Resumes | A private PDF object is stored at a fixed path under the student's user ID. Storage policies allow the student, college staff and authorized recruiters to read it. |

Connected workspaces fetch the rows allowed by PostgreSQL in batches of 500. Display pagination limits rendered rows. Reporting is calculated from the authorized dataset in the browser. At multi-campus or high-volume deployment scale, move list filtering and aggregations into paged queries and indexed database summaries.

The local demo uses browser storage and selectable synthetic personas. The full edition switches to Supabase when both public configuration values are supplied. Hosting and onboarding require an organization-owned Supabase project and a deployment target.

