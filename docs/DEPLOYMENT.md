# Hosted synchronization and Netlify release checklist

## Recovered migration history

On 17 December 2026 the existing healthy Avreniq Supabase project was inspected with read-only metadata queries. All nine original migration statements were recovered from `supabase_migrations.schema_migrations` (serialized as SQL with statement delimiters). Versions 202612150001 through 202612150009 are already applied; do **not** reset, seed or reapply them to the hosted database. The former reconstructed migration is intentionally absent from the active directory and remains available in Git history.

The Angular client uses the hosted registration contract: `registration_requests.user_id`, `request_registration` with `applicant_name`, the administrator-only `registration_admin_queue`, and `decide_registration` with a version check. The college reviewer cannot choose an arbitrary tenant or roster target from the browser. Existing catalog tables are recovered in the database migration history; this baseline UI does not recreate every newer catalog screen from the unavailable source.

## Security review (read-only)

- All 21 public tables have row-level security enabled.
- The registration, placement, resume and queue RPCs inspected are not executable by anonymous users. The legacy direct review RPC is also unavailable to authenticated users; the admin queue/decision RPCs apply tenant/role checks.
- Supabase security advisors report one anonymously executable SECURITY DEFINER function (`public.rls_auto_enable`), eleven authenticated SECURITY DEFINER findings (including application RPCs), and a leaked-password protection warning. Review the functions before changing grants: some intentionally provide narrowly authorized operations. Do not blanket revoke the application RPCs. Confirm whether the auto-enable routine is an event trigger before remediation, and enable leaked-password protection if available. No hosted grants or data were changed.
- [Supabase anonymous definer warning](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable) and [authenticated definer warning](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
- [Password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)

## Netlify deployment

1. Wait for the current GitHub QA run to pass. Import the repository into Netlify with production branch `main` (or test a preview branch first).
2. Use the tracked `netlify.toml`: Node 24, build `node --env-file-if-exists=.env scripts/configure.mjs && npm run build`, publish `dist/avreniq/browser`.
3. Set build environment variables in Netlify: `SUPABASE_URL` (existing project URL) and `SUPABASE_PUBLISHABLE_KEY` (public browser key only). Never add a privileged secret/service key or database password to the client or public repository. Without variables, the site is a synthetic demo.
4. In Supabase Auth URL configuration, set the exact deployed HTTPS Site URL and allowlisted redirect URL. Review confirmation and recovery email templates, SMTP/delivery, and email confirmation requirements before enabling public signup. No hosted Auth settings were changed during source synchronization.
5. Test using separately authorized staging accounts: signup/confirmation, recovery, approval, login for each role, read isolation, and non-destructive read-only live views. Test writes using fictional data in a disposable staging environment, not real college records.
6. Verify deployed build and security headers before sharing the live link. [Netlify build variables](https://docs.netlify.com/build/configure-builds/environment-variables/) · [Supabase redirects](https://supabase.com/docs/guides/auth/redirect-urls)

Hosted Auth email delivery, actual role sessions, live browser configuration, Netlify publishing and production security remediation are not yet verified.
