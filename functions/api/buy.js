// Online purchase of AI service packages (setup fee) with Razorpay.
// POST /api/buy-order  → creates a Razorpay order for a package (prices are fixed here, never from the browser)
// POST /api/buy-verify → verifies the payment, records it and, for bot packages, creates a one-time connect link
// Uses the same RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET as service bookings.
import { json, basicAuth, randomHex, hmacSha256Hex, safeEqual } from '../_shared.js';

export const PLANS = {
  bot:     { name: 'WhatsApp Bot — setup',          amount: 4999, bot: true,  monthly: 999 },
  combo:   { name: 'Bot + Website — setup',         amount: 9999, bot: true,  monthly: 1499 },
  website: { name: 'Business Website — one-time',   amount: 6999, bot: false, monthly: 299 }
};

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

async function ensure(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS purchases (id TEXT PRIMARY KEY, plan TEXT, amount INTEGER, business TEXT, name TEXT, phone TEXT, email TEXT,
    order_id TEXT, payment_id TEXT, status TEXT, invite TEXT, created_at TEXT, paid_at TEXT)`).run();
  for (const col of ['coupon TEXT', 'discount INTEGER', 'list_price INTEGER']) {
    try { await db.prepare('ALTER TABLE purchases ADD COLUMN ' + col).run(); } catch (e) { /* already there */ }
  }
}

// ---------- coupons (KV "coupon:CODE") ----------
// { type: 'percent' | 'flat', value, plans: ['bot','combo','website'] (empty = all), max_uses, uses, expires_at, active, note }
export async function checkCoupon(env, rawCode, planKey) {
  const code = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  if (!code) return { error: 'Enter a coupon code.' };
  const raw = env.CLIENTS && await env.CLIENTS.get('coupon:' + code);
  let c = null; try { c = raw ? JSON.parse(raw) : null; } catch (e) { c = null; }
  if (!c || c.active === false) return { error: 'This coupon code is not valid.' };
  if (c.expires_at && Date.parse(c.expires_at) < Date.now()) return { error: 'This coupon has expired.' };
  if (c.max_uses && (c.uses || 0) >= c.max_uses) return { error: 'This coupon has already been used the maximum number of times.' };
  if (Array.isArray(c.plans) && c.plans.length && !c.plans.includes(planKey)) return { error: 'This coupon is not valid for this package.' };
  const plan = PLANS[planKey];
  if (!plan) return { error: 'Choose a package.' };
  let discount = c.type === 'percent' ? Math.round(plan.amount * Math.min(100, Number(c.value) || 0) / 100) : Math.round(Number(c.value) || 0);
  discount = Math.max(0, Math.min(discount, plan.amount - 1)); // Razorpay needs at least ₹1
  return { code, coupon: c, discount, final: plan.amount - discount, label: c.type === 'percent' ? `${c.value}% off` : `₹${Number(c.value).toLocaleString('en-IN')} off` };
}

export const coupon = {
  async onRequest({ request, env }) {
    const q = new URL(request.url).searchParams;
    const r = await checkCoupon(env, q.get('code'), q.get('plan'));
    if (r.error) return json(400, { error: r.error });
    return json(200, { code: r.code, discount: r.discount, final: r.final, label: r.label });
  }
};

export const order = {
  async onRequest({ request, env }) {
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
    const keyId = env.RAZORPAY_KEY_ID, secret = env.RAZORPAY_KEY_SECRET;
    if (!keyId || !secret || !env.DB) return json(500, { error: 'Online payment is not available right now. Please WhatsApp +91 99057 19715.' });
    let b; try { b = (await request.json()) || {}; } catch (e) { return json(400, { error: 'Invalid request.' }); }
    const plan = PLANS[b.plan];
    const business = clean(b.business, 80), name = clean(b.name, 60), email = clean(b.email, 100);
    const phone = clean(b.phone, 20).replace(/\D/g, '').slice(-10);
    if (!plan) return json(400, { error: 'Choose a package.' });
    if (business.length < 2) return json(400, { error: 'Enter your business name.' });
    if (name.length < 2) return json(400, { error: 'Enter your name.' });
    if (!/^[6-9]\d{9}$/.test(phone)) return json(400, { error: 'Enter a valid 10-digit mobile number.' });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Check the email address.' });
    if (!b.agree) return json(400, { error: 'Please accept the terms to continue.' });
    let amount = plan.amount, couponCode = '', discount = 0;
    if (String(b.coupon || '').trim()) {
      const c = await checkCoupon(env, b.coupon, b.plan);
      if (c.error) return json(400, { error: c.error });
      amount = c.final; couponCode = c.code; discount = c.discount;
    }

    await ensure(env.DB);
    const id = 'AI-' + new Date(Date.now() + 330 * 60000).toISOString().slice(2, 10).replace(/-/g, '') + '-' + randomHex(3).toUpperCase();
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: basicAuth(keyId, secret) },
      body: JSON.stringify({ amount: amount * 100, currency: 'INR', receipt: id, notes: { purchase_id: id, package: plan.name, business, customer_name: name, mobile: '+91 ' + phone, email: email || '-', coupon: couponCode || '-', discount: String(discount) } })
    });
    const o = await res.json().catch(() => ({}));
    if (!res.ok || !o.id) { console.error('buy order failed', res.status, JSON.stringify(o).slice(0, 200)); return json(502, { error: 'Could not start the payment. Please try again in a minute.' }); }
    await env.DB.prepare('INSERT INTO purchases (id, plan, amount, business, name, phone, email, order_id, status, created_at, coupon, discount, list_price) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, b.plan, amount, business, name, phone, email, o.id, 'created', new Date().toISOString(), couponCode, discount, plan.amount).run();
    return json(200, { keyId, orderId: o.id, amount: o.amount, currency: o.currency, purchaseId: id, plan: plan.name, discount });
  }
};

export const verify = {
  async onRequest({ request, env }) {
    if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' });
    const keyId = env.RAZORPAY_KEY_ID, secret = env.RAZORPAY_KEY_SECRET;
    let b; try { b = (await request.json()) || {}; } catch (e) { return json(400, { ok: false, error: 'Invalid request.' }); }
    const orderId = String(b.razorpay_order_id || ''), paymentId = String(b.razorpay_payment_id || ''), sig = String(b.razorpay_signature || '');
    if (!/^order_\w+$/.test(orderId) || !/^pay_\w+$/.test(paymentId) || !/^[a-f0-9]{64}$/.test(sig)) return json(400, { ok: false, error: 'Payment details are incomplete.' });
    if (!safeEqual(await hmacSha256Hex(secret, orderId + '|' + paymentId), sig)) return json(400, { ok: false, error: 'Payment could not be verified.' });

    await ensure(env.DB);
    const p = await env.DB.prepare('SELECT * FROM purchases WHERE order_id = ?').bind(orderId).first();
    if (!p) return json(404, { ok: false, error: 'Purchase not found.' });
    const plan = PLANS[p.plan] || {};
    if (p.status === 'paid') return json(200, { ok: true, purchaseId: p.id, paymentId: p.payment_id, amount: p.amount, plan: plan.name, invite: p.invite ? 'https://ssretailservices.in/connect?invite=' + p.invite : '' });

    const auth = basicAuth(keyId, secret);
    const api = (path, opts = {}) => fetch('https://api.razorpay.com/v1' + path, { ...opts, headers: { Authorization: auth, 'Content-Type': 'application/json' } }).then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }));
    let { ok, data: pay } = await api('/payments/' + paymentId);
    if (!ok || pay.order_id !== orderId) return json(400, { ok: false, error: 'Payment does not match this purchase.' });
    if (pay.status === 'authorized') { const c = await api('/payments/' + paymentId + '/capture', { method: 'POST', body: JSON.stringify({ amount: pay.amount, currency: pay.currency }) }); if (c.ok) pay = c.data; }
    if (!['captured', 'authorized'].includes(pay.status)) return json(400, { ok: false, error: 'Payment is ' + pay.status + '.' });

    let invite = '';
    if (plan.bot && env.CLIENTS) {
      invite = randomHex(6).toUpperCase();
      const now = Date.now();
      await env.CLIENTS.put('invite:' + invite, JSON.stringify({ business_name: p.business, created_at: new Date(now).toISOString(), expires_at: new Date(now + 30 * 864e5).toISOString(), purchase_id: p.id }), { expirationTtl: 120 * 86400 });
    }
    await env.DB.prepare("UPDATE purchases SET status = 'paid', payment_id = ?, paid_at = ?, invite = ? WHERE id = ?").bind(paymentId, new Date().toISOString(), invite, p.id).run();
    if (p.coupon && env.CLIENTS) {
      try { const raw = await env.CLIENTS.get('coupon:' + p.coupon); if (raw) { const c = JSON.parse(raw); c.uses = (c.uses || 0) + 1; await env.CLIENTS.put('coupon:' + p.coupon, JSON.stringify(c)); } } catch (e) { /* ignore */ }
    }
    return json(200, { ok: true, purchaseId: p.id, paymentId, amount: p.amount, plan: plan.name, invite: invite ? 'https://ssretailservices.in/connect?invite=' + invite : '' });
  }
};

export async function listPurchases(env) {
  await ensure(env.DB);
  return (await env.DB.prepare('SELECT id, plan, amount, business, name, phone, email, status, payment_id, invite, created_at, paid_at, coupon, discount, list_price FROM purchases ORDER BY created_at DESC LIMIT 100').all()).results;
}
