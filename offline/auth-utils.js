/** Shared validation for the Angular auth forms. Supabase enforces its own password policy server-side. */
export const validPassword = value => typeof value === 'string' && value.length >= 8 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9\s]/.test(value);
