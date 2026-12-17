import { writeFileSync } from 'node:fs';

const { SUPABASE_URL: supabaseUrl = '', SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey = '' } = process.env;
if (!supabaseUrl && !supabasePublishableKey) {
  writeFileSync(new URL('../public/config.js', import.meta.url), "window.AVRENIQ_CONFIG = { supabaseUrl: '', supabasePublishableKey: '' };\n");
  process.exit(0);
}
if (!supabaseUrl || !supabasePublishableKey) throw Error('Set both Supabase build variables.');
const url = new URL(supabaseUrl);
if (url.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(url.hostname)) throw Error('Use HTTPS for hosted Supabase.');
if (url.username || url.password || url.search || url.hash) throw Error('Use a plain project URL without credentials or query parameters.');
if (!supabasePublishableKey.startsWith('sb_publishable_') && !supabasePublishableKey.includes('.')) throw Error('Use a publishable or legacy anon key.');
if (supabasePublishableKey.startsWith('sb_secret_')) throw Error('Use a publishable key in the browser.');
if (supabasePublishableKey.includes('.')) {
  const payload = JSON.parse(Buffer.from(supabasePublishableKey.split('.')[1], 'base64url').toString());
  if (payload.role !== 'anon') throw Error('Use a publishable or legacy anon key in the browser.');
}
writeFileSync(new URL('../public/config.js', import.meta.url), 'window.AVRENIQ_CONFIG = '+JSON.stringify({supabaseUrl,supabasePublishableKey})+';\n');

