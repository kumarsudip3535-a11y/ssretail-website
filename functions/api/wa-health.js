// Public health check for the WhatsApp bot. Shows only yes/no facts and Meta's error text,
// never secret values or message contents. Open: https://ssretailservices.in/api/wa-health
import { json } from '../_shared.js';

export async function onRequest({ env }) {
  const s = (v) => typeof v === 'string' && v.length > 0;
  const out = {
    time: new Date().toISOString(),
    secrets: {
      META_APP_SECRET: !s(env.META_APP_SECRET) ? 'missing' : /^[a-f0-9]{32}$/i.test(env.META_APP_SECRET.trim()) ? (env.META_APP_SECRET === env.META_APP_SECRET.trim() ? 'ok' : 'has spaces/newline') : 'wrong format (should be 32 letters/numbers)',
      WA_TOKEN: !s(env.WA_TOKEN) ? 'missing' : /^EA/.test(env.WA_TOKEN.trim()) ? (env.WA_TOKEN === env.WA_TOKEN.trim() ? 'set' : 'has spaces/newline') : 'wrong format (should start with EAA)',
      WA_PHONE_ID: !s(env.WA_PHONE_ID) ? 'missing' : /^\d{10,20}$/.test(env.WA_PHONE_ID.trim()) ? (env.WA_PHONE_ID.trim() === '1487772127759370' ? 'ok (1487772127759370)' : 'set, but not 1487772127759370') : 'wrong format',
      WA_VERIFY_TOKEN: s(env.WA_VERIFY_TOKEN) ? 'set' : 'missing',
      GEMINI_API_KEY: s(env.GEMINI_API_KEY) ? 'set' : 'missing',
      ADMIN_KEY: s(env.ADMIN_KEY) ? 'set' : 'missing'
    },
    bindings: { DB: !!env.DB, CLIENTS: !!env.CLIENTS }
  };
  if (s(env.WA_TOKEN) && s(env.WA_PHONE_ID)) {
    try {
      const r = await fetch(`https://graph.facebook.com/v25.0/${env.WA_PHONE_ID.trim()}?fields=display_phone_number,verified_name,quality_rating,status`, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN.trim() } });
      const j = await r.json().catch(() => ({}));
      out.token_check = r.ok ? { ok: true, number: j.display_phone_number, name: j.verified_name, status: j.status, quality: j.quality_rating }
        : { ok: false, http: r.status, meta_error: j.error && j.error.message, code: j.error && j.error.code, subcode: j.error && j.error.error_subcode };
    } catch (e) { out.token_check = { ok: false, error: String(e) }; }
  }
  if (env.DB) {
    try {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS diag (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, outcome TEXT)').run();
      out.last_webhook_events = (await env.DB.prepare('SELECT at, outcome FROM diag ORDER BY id DESC LIMIT 15').all()).results;
      const l = await env.DB.prepare('SELECT created_at, score FROM leads ORDER BY id DESC LIMIT 1').first().catch(() => null);
      out.last_lead = l || null;
    } catch (e) { out.db_error = String(e).slice(0, 200); }
  }
  return json(200, out);
}
