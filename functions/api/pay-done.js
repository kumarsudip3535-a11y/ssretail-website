// Razorpay sends the customer here after paying a WhatsApp order's payment link.
// We verify Razorpay's signature, mark the order paid, confirm on WhatsApp and show a thank-you page.
import { hmacSha256Hex, safeEqual } from '../_shared.js';
import { ensureOrders, rzpKeys, markPaid, logOrderToSheet } from '../bot/restaurant.js';
import { getConfig } from '../bot/configs.js';
import { tokenFor } from '../bot/whatsapp.js';

const page = (title, body, wa) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b141a;color:#e9edef;font:17px/1.55 system-ui,sans-serif;padding:24px}main{max-width:420px;text-align:center}h1{font-size:26px;margin:12px 0}a{display:inline-block;margin-top:18px;background:#25D366;color:#05301f;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:12px}.i{font-size:56px}</style></head>
<body><main>${body}${wa ? `<a href="https://wa.me/${wa}">Back to WhatsApp</a>` : ''}</main></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function onRequest({ request, env }) {
  const q = new URL(request.url).searchParams;
  const p = {
    payment_id: q.get('razorpay_payment_id') || '', link_id: q.get('razorpay_payment_link_id') || '',
    ref: q.get('razorpay_payment_link_reference_id') || '', status: q.get('razorpay_payment_link_status') || '', sig: q.get('razorpay_signature') || ''
  };
  if (!env.DB || !/^[\w-]{4,40}$/.test(p.ref)) return page('Payment', '<div class="i">⚠️</div><h1>Order not found</h1><p>Please go back to WhatsApp and tap “I have paid”.</p>');
  await ensureOrders(env.DB);
  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(p.ref).first();
  if (!order) return page('Payment', '<div class="i">⚠️</div><h1>Order not found</h1><p>Please go back to WhatsApp and tap “I have paid”.</p>');

  const { token, client } = await tokenFor(env, order.phone_id);
  const cfg = await getConfig(env, order.phone_id, client);
  const k = rzpKeys(env, cfg);
  const expected = k.secret ? await hmacSha256Hex(k.secret, `${p.link_id}|${p.ref}|${p.status}|${p.payment_id}`) : '';
  const wa = (client && client.display_phone_number || '').replace(/\D/g, '');
  if (!expected || !safeEqual(expected, p.sig) || p.link_id !== order.link_id) {
    return page('Payment', '<div class="i">⚠️</div><h1>We could not verify this payment</h1><p>If money was deducted, go back to WhatsApp and tap “I have paid”. We will check it for you.</p>', wa);
  }
  if (p.status === 'paid') {
    if (await markPaid(env, env.DB, order, p.payment_id, token)) await logOrderToSheet(env, cfg, order, 'paid');
    return page('Payment received', `<div class="i">✅</div><h1>Payment received</h1><p>Order <b>${order.id}</b> · ₹${order.total}<br>${cfg.business_name} has confirmed your order. You'll get the details on WhatsApp.</p>`, wa);
  }
  return page('Payment', `<div class="i">⏳</div><h1>Payment ${p.status || 'pending'}</h1><p>Order <b>${order.id}</b> is not paid yet. Please try again from the link on WhatsApp.</p>`, wa);
}
