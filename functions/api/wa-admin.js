// Owner tools for /admin. Send the ADMIN_KEY in the "X-Admin-Key" header (or ?key=).
//   GET    /api/wa-businesses             → numbers the bot runs on, with names
//   GET    /api/wa-config?phone_id=…      → a number's current bot settings
//   POST   /api/wa-config?phone_id=…      → save settings (JSON body)
//   DELETE /api/wa-config?phone_id=…      → remove saved settings (back to defaults)
//   GET    /api/wa-leads[?phone_id=…]     → latest 200 leads
//   GET    /api/wa-orders[?phone_id=…]    → latest 200 restaurant orders
import { json, safeEqual, randomHex } from '../_shared.js';
import { ensureSchema } from '../bot/store.js';
import { getConfig, defaultConfig } from '../bot/configs.js';
import { listPurchases } from './buy.js';

function allowed(env, request) {
  const url = new URL(request.url);
  const k = request.headers.get('x-admin-key') || url.searchParams.get('key') || '';
  return !!env.ADMIN_KEY && k.length >= 12 && safeEqual(k, env.ADMIN_KEY);
}
const pidOf = (request) => { const p = new URL(request.url).searchParams.get('phone_id') || ''; return /^\d{5,25}$/.test(p) ? p : ''; };

async function clientRecord(env, pid) {
  if (!env.CLIENTS) return null;
  const raw = await env.CLIENTS.get('client:' + pid);
  try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}

export const businesses = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    const list = [];
    if (env.WA_PHONE_ID) {
      const cfg = await getConfig(env, env.WA_PHONE_ID, null);
      list.push({ phone_id: env.WA_PHONE_ID, name: cfg.business_name, number: 'SS Retail bot number', type: cfg.type || 'leads' });
    }
    if (env.CLIENTS) {
      const page = await env.CLIENTS.list({ prefix: 'client:' });
      for (const k of page.keys) {
        const c = JSON.parse((await env.CLIENTS.get(k.name)) || '{}');
        if (!c.phone_number_id || c.phone_number_id === env.WA_PHONE_ID) continue;
        const cfg = await getConfig(env, c.phone_number_id, c);
        list.push({ phone_id: c.phone_number_id, name: cfg.business_name || c.verified_name, number: c.display_phone_number || '', type: cfg.type || 'leads' });
      }
    }
    return json(200, { businesses: list });
  }
};

function validate(cfg) {
  if (!cfg || typeof cfg !== 'object') return 'Invalid settings';
  if (!String(cfg.business_name || '').trim()) return 'Business name is required';
  if (!String(cfg.welcome || '').trim()) return 'Welcome message is required';
  if (cfg.type === 'restaurant') {
    if (!Array.isArray(cfg.menu) || !cfg.menu.length) return 'Add at least one menu category';
    if (cfg.menu.length > 10) return 'Maximum 10 categories (WhatsApp limit)';
    for (const c of cfg.menu) {
      if (!String(c.category || '').trim()) return 'Every category needs a name';
      if (!Array.isArray(c.items) || !c.items.length) return `Category "${c.category}" has no items`;
      if (c.items.length > 10) return `Category "${c.category}" has more than 10 items (WhatsApp limit)`;
      for (const it of c.items) {
        if (!String(it.name || '').trim()) return `An item in "${c.category}" has no name`;
        if (!(Number(it.price) > 0)) return `"${it.name}" needs a price above 0`;
      }
    }
  } else {
    if (!Array.isArray(cfg.steps) || !cfg.steps.length) return 'Add at least one question';
    for (const st of cfg.steps) {
      if (!String(st.ask || '').trim() || !String(st.key || '').trim()) return 'Every question needs text';
      if ((st.type === 'list' || st.type === 'buttons') && !(st.options && st.options.length)) return `"${st.ask}" needs options`;
      if (st.type === 'buttons' && st.options.length > 3) return `"${st.ask}": buttons allow max 3 options (use List for more)`;
      if (st.type === 'list' && st.options.length > 10) return `"${st.ask}": max 10 options`;
    }
  }
  return '';
}

export const config = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    const pid = pidOf(request);
    if (!pid) return json(400, { error: 'phone_id needed' });
    const client = await clientRecord(env, pid);
    if (request.method === 'GET') {
      const saved = env.CLIENTS && await env.CLIENTS.get('config:' + pid);
      return json(200, { config: await getConfig(env, pid, client), customised: !!saved });
    }
    if (request.method === 'DELETE') { await env.CLIENTS.delete('config:' + pid); return json(200, { ok: true, config: defaultConfig(env, pid, client) }); }
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
    let cfg; try { cfg = await request.json(); } catch (e) { return json(400, { error: 'Invalid JSON' }); }
    const err = validate(cfg);
    if (err) return json(400, { error: err });
    if (cfg.type === 'restaurant') cfg.menu = cfg.menu.map((c) => ({ category: String(c.category).trim().slice(0, 24), items: c.items.map((it) => ({ name: String(it.name).trim().slice(0, 24), price: Math.round(Number(it.price)), ...(String(it.desc || '').trim() ? { desc: String(it.desc).trim().slice(0, 60) } : {}), ...(/^\/img\/[a-f0-9]{24}\.(jpg|png|webp)$/.test(String(it.img || '')) ? { img: it.img } : {}) })) }));
    await env.CLIENTS.put('config:' + pid, JSON.stringify(cfg));
    return json(200, { ok: true });
  }
};

export const leads = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    await ensureSchema(env.DB);
    const pid = pidOf(request);
    const q = pid ? env.DB.prepare('SELECT * FROM leads WHERE phone_id = ? ORDER BY id DESC LIMIT 200').bind(pid) : env.DB.prepare('SELECT * FROM leads ORDER BY id DESC LIMIT 200');
    const { results } = await q.all();
    return json(200, { count: results.length, leads: results.map((r) => ({ ...r, answers: JSON.parse(r.answers || '{}') })) });
  }
};

export const orders = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    const pid = pidOf(request);
    try {
      const q = pid ? env.DB.prepare('SELECT * FROM orders WHERE phone_id = ? ORDER BY created_at DESC LIMIT 200').bind(pid) : env.DB.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200');
      const { results } = await q.all();
      return json(200, { count: results.length, orders: results.map((o) => ({ ...o, items: JSON.parse(o.items || '[]') })) });
    } catch (e) { return json(200, { count: 0, orders: [] }); }
  }
};

// Invite links for new clients: POST {business_name} → one-time link valid 7 days. GET → recent invites.
export const invites = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    if (request.method === 'POST') {
      let b = {}; try { b = await request.json(); } catch (e) { /* empty */ }
      const name = String(b.business_name || '').trim().slice(0, 80);
      if (name.length < 2) return json(400, { error: 'Enter the business name' });
      const code = randomHex(6).toUpperCase();
      const now = Date.now();
      const inv = { business_name: name, created_at: new Date(now).toISOString(), expires_at: new Date(now + 7 * 864e5).toISOString() };
      await env.CLIENTS.put('invite:' + code, JSON.stringify(inv), { expirationTtl: 90 * 86400 });
      return json(200, { ok: true, code, link: 'https://ssretailservices.in/connect?invite=' + code, ...inv });
    }
    const page = await env.CLIENTS.list({ prefix: 'invite:' });
    const out = [];
    for (const k of page.keys.slice(0, 50)) {
      const v = JSON.parse((await env.CLIENTS.get(k.name)) || '{}');
      out.push({ code: k.name.slice(7), ...v });
    }
    out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return json(200, { invites: out });
  }
};

export const purchases = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    return json(200, { purchases: await listPurchases(env) });
  }
};

// Coupons: GET list · POST {code?, type, value, plans[], max_uses, days, note} create · POST {code, active:false} switch off
export const coupons = {
  async onRequest({ request, env }) {
    if (!allowed(env, request)) return json(401, { error: 'Wrong admin key' });
    if (request.method === 'POST') {
      let b = {}; try { b = await request.json(); } catch (e) { /* empty */ }
      if (b.code && b.active === false) {
        const code = String(b.code).toUpperCase().replace(/[^A-Z0-9]/g, '');
        const raw = await env.CLIENTS.get('coupon:' + code);
        if (!raw) return json(404, { error: 'Coupon not found' });
        await env.CLIENTS.put('coupon:' + code, JSON.stringify({ ...JSON.parse(raw), active: false }));
        return json(200, { ok: true });
      }
      const code = (String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20)) || ('SS' + randomHex(3).toUpperCase());
      if (code.length < 4) return json(400, { error: 'Code must be at least 4 letters/numbers' });
      if (await env.CLIENTS.get('coupon:' + code)) return json(400, { error: 'This code already exists' });
      const type = b.type === 'flat' ? 'flat' : 'percent';
      const value = Math.round(Number(b.value));
      if (!(value > 0) || (type === 'percent' && value > 90)) return json(400, { error: type === 'percent' ? 'Discount must be 1–90%' : 'Enter a discount amount in ₹' });
      const plans = (Array.isArray(b.plans) ? b.plans : []).filter((p) => ['bot', 'combo', 'website'].includes(p));
      const days = Math.max(0, Math.min(365, Math.round(Number(b.days) || 0)));
      const c = { type, value, plans, max_uses: Math.max(0, Math.round(Number(b.max_uses) || 0)), uses: 0, active: true, note: String(b.note || '').slice(0, 80),
        created_at: new Date().toISOString(), expires_at: days ? new Date(Date.now() + days * 864e5).toISOString() : '' };
      await env.CLIENTS.put('coupon:' + code, JSON.stringify(c));
      return json(200, { ok: true, code, ...c });
    }
    const page = await env.CLIENTS.list({ prefix: 'coupon:' });
    const out = [];
    for (const k of page.keys.slice(0, 100)) out.push({ code: k.name.slice(7), ...JSON.parse((await env.CLIENTS.get(k.name)) || '{}') });
    out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return json(200, { coupons: out });
  }
};
