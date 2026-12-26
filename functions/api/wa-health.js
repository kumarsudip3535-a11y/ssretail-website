// Owner-only health check for the WhatsApp bot. Never shows secret values or message contents.
// Open: https://ssretailservices.in/api/wa-health?key=YOUR_ADMIN_KEY
import { json, safeEqual } from '../_shared.js';

export async function onRequest({ request, env }) {
  const key = new URL(request.url).searchParams.get('key') || '';
  if (!env.ADMIN_KEY || key.length < 12 || !safeEqual(key, env.ADMIN_KEY)) return json(401, { error: 'Not allowed' });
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
      const o = await env.DB.prepare('SELECT id, status, total, created_at FROM orders ORDER BY created_at DESC LIMIT 3').all().catch(() => null);
      if (o) out.last_orders = o.results;
    } catch (e) { out.db_error = String(e).slice(0, 200); }
  }
  if (env.CLIENTS) {
    try {
      const page = await env.CLIENTS.list({ prefix: 'client:' });
      out.connected_numbers = [];
      for (const k of page.keys.slice(0, 20)) {
        const c = JSON.parse((await env.CLIENTS.get(k.name)) || '{}');
        let saved = null;
        try { if (env.DB) saved = ((await env.DB.prepare('SELECT COUNT(*) AS n FROM contacts WHERE phone_id = ?').bind(c.phone_number_id).first()) || {}).n; } catch (e) { /* table may not exist yet */ }
        let live = null;
        if (c.token && c.phone_number_id) {
          live = {};
          const g = async (path) => { try { const r = await fetch('https://graph.facebook.com/v25.0' + path, { headers: { Authorization: 'Bearer ' + c.token } }); const d = await r.json(); return d.error ? { error: d.error.message } : d; } catch (e) { return { error: String(e).slice(0, 120) }; } };
          const ph = await g('/' + c.phone_number_id + '?fields=status,code_verification_status,quality_rating,platform_type,is_on_biz_app,throughput');
          live.number = ph.error ? { error: ph.error } : { status: ph.status, platform: ph.platform_type, on_biz_app: ph.is_on_biz_app, quality: ph.quality_rating };
          if (c.waba_id) {
            const sa = await g('/' + c.waba_id + '/subscribed_apps');
            live.webhook_subscribed = sa.error ? { error: sa.error } : (sa.data || []).map(a => (a.whatsapp_business_api_data || {}).name || (a.whatsapp_business_api_data || {}).id || 'app');
          }
        }
        out.connected_numbers.push({ phone_number_id: c.phone_number_id, number: c.display_phone_number, name: c.verified_name || c.business_name, mode: c.mode, connected: c.onboarded_at, steps: c.steps, sync: c.sync, saved_contacts: saved, live });
      }
    } catch (e) { out.clients_error = String(e).slice(0, 200); }
  }
  return json(200, out);
}
