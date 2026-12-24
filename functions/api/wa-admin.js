// Owner tools (need ?key=ADMIN_KEY):
//   GET  /api/wa-leads?key=…[&phone_id=…]           → latest 200 leads
//   GET  /api/wa-config?key=…&phone_id=…              → a number's bot settings
//   POST /api/wa-config?key=…&phone_id=…  (JSON body) → save a number's bot settings
import { json, safeEqual } from '../_shared.js';
import { ensureSchema } from '../bot/store.js';
import { getConfig } from '../bot/configs.js';

const allowed = (env, url) => { const k = url.searchParams.get('key') || ''; return env.ADMIN_KEY && k.length >= 12 && safeEqual(k, env.ADMIN_KEY); };

export const leads = {
  async onRequest({ request, env }) {
    const url = new URL(request.url);
    if (!allowed(env, url)) return json(401, { error: 'Not allowed' });
    await ensureSchema(env.DB);
    const pid = url.searchParams.get('phone_id');
    const q = pid ? env.DB.prepare('SELECT * FROM leads WHERE phone_id = ? ORDER BY id DESC LIMIT 200').bind(pid) : env.DB.prepare('SELECT * FROM leads ORDER BY id DESC LIMIT 200');
    const { results } = await q.all();
    return json(200, { count: results.length, leads: results.map((r) => ({ ...r, answers: JSON.parse(r.answers || '{}') })) });
  }
};

export const config = {
  async onRequest({ request, env }) {
    const url = new URL(request.url);
    if (!allowed(env, url)) return json(401, { error: 'Not allowed' });
    const pid = url.searchParams.get('phone_id') || '';
    if (!/^\d{5,25}$/.test(pid)) return json(400, { error: 'phone_id needed' });
    if (request.method === 'GET') return json(200, await getConfig(env, pid, null));
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
    let cfg; try { cfg = await request.json(); } catch (e) { return json(400, { error: 'Invalid JSON' }); }
    if (!cfg || !Array.isArray(cfg.steps) || !cfg.steps.length) return json(400, { error: 'steps[] required' });
    await env.CLIENTS.put('config:' + pid, JSON.stringify(cfg));
    return json(200, { ok: true });
  }
};
