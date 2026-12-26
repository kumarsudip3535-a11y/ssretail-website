// Restaurant ordering on WhatsApp: menu → cart → delivery/pickup → Razorpay payment link → confirmation.
// Settings come from the business config (type: 'restaurant'):
//   menu: [{ category, items: [{ name, price, desc?, img? }] }], delivery_fee, free_delivery_above, min_order,
//   delivery_area, hours, razorpay: 'BG' → uses secrets RZP_BG_KEY_ID / RZP_BG_KEY_SECRET
//   (no razorpay prefix → RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).
// Money goes to the Razorpay account whose keys are used — use the restaurant's own keys for clients.
import { saveSession } from './store.js';
import { sendText, sendButtons, sendList } from './whatsapp.js';
import { askGemini } from './gemini.js';
import { basicAuth, randomHex, sheetSafe } from '../_shared.js';

const SITE = 'https://ssretailservices.in';
const rs = (n) => '₹' + Number(n).toLocaleString('en-IN');

export function rzpKeys(env, cfg) {
  const p = cfg.razorpay ? 'RZP_' + String(cfg.razorpay).toUpperCase() + '_' : 'RAZORPAY_';
  return { id: env[p + 'KEY_ID'] || '', secret: env[p + 'KEY_SECRET'] || '' };
}

export async function ensureOrders(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, phone_id TEXT, wa_id TEXT, name TEXT, items TEXT, subtotal INTEGER, delivery INTEGER, total INTEGER,
    mode TEXT, address TEXT, status TEXT, link_id TEXT, link_url TEXT, payment_id TEXT, created_at TEXT, paid_at TEXT)`).run();
}

const items = (cfg) => cfg.menu.flatMap((c, ci) => c.items.map((it, ii) => ({ ...it, key: ci + '_' + ii, category: c.category })));
const findItem = (cfg, key) => items(cfg).find((i) => i.key === key);

function totals(cfg, cart, mode) {
  const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0);
  const fee = mode === 'Delivery' && !(cfg.free_delivery_above && subtotal >= cfg.free_delivery_above) ? (cfg.delivery_fee || 0) : 0;
  return { subtotal, fee, total: subtotal + fee };
}
const cartText = (cart) => cart.map((l) => `• ${l.qty} × ${l.name} — ${rs(l.price * l.qty)}`).join('\n');

const showCategories = (ctx, prefix) => sendList(ctx.token, ctx.phoneId, ctx.to,
  (prefix ? prefix + '\n\n' : '') + 'Choose a category 👇', 'View menu',
  ctx.cfg.menu.map((c, i) => ({ id: 'cat_' + i, title: c.category, description: c.items.slice(0, 3).map((x) => x.name).join(', ') })));

const showItems = (ctx, ci) => {
  const c = ctx.cfg.menu[ci];
  return sendList(ctx.token, ctx.phoneId, ctx.to, `*${c.category}* — pick an item`, 'Choose item',
    c.items.slice(0, 10).map((it, ii) => ({ id: 'item_' + ci + '_' + ii, title: it.name, description: rs(it.price) + (it.desc ? ' · ' + it.desc : '') })));
};

const cartButtons = (ctx, s, head) => sendButtons(ctx.token, ctx.phoneId, ctx.to,
  `${head ? head + '\n\n' : ''}🛒 *Your order*\n${cartText(s.answers.cart)}\n\nSubtotal: *${rs(totals(ctx.cfg, s.answers.cart).subtotal)}*`,
  [{ id: 'more', title: '➕ Add more' }, { id: 'checkout', title: '✅ Checkout' }, { id: 'clear', title: '🗑️ Clear' }]);

async function createPaymentLink(env, cfg, order) {
  const k = rzpKeys(env, cfg);
  if (!k.id || !k.secret) return { error: 'Online payment is not set up yet.' };
  const res = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { Authorization: basicAuth(k.id, k.secret), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: order.total * 100, currency: 'INR', accept_partial: false, reference_id: order.id,
      description: `${cfg.business_name} order ${order.id}`.slice(0, 255),
      customer: { name: (order.name || 'Customer').slice(0, 50), contact: '+' + order.wa_id },
      notify: { sms: false, email: false }, reminder_enable: false,
      callback_url: `${SITE}/api/pay-done`, callback_method: 'get',
      expire_by: Math.floor(Date.now() / 1000) + 60 * 60,
      notes: { order_id: order.id, business: cfg.business_name.slice(0, 100), mode: order.mode }
    })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.short_url) { console.error('payment link failed', res.status, JSON.stringify(j).slice(0, 300)); return { error: 'Could not create the payment link.' }; }
  return { id: j.id, url: j.short_url };
}

export async function markPaid(env, db, order, paymentId, token) {
  if (order.status === 'paid') return false;
  const now = new Date().toISOString();
  const r = await db.prepare("UPDATE orders SET status = 'paid', payment_id = ?, paid_at = ? WHERE id = ? AND status != 'paid'").bind(paymentId || '', now, order.id).run();
  if (!(r.meta && r.meta.changes)) return false;
  await sendText(token, order.phone_id, order.wa_id,
    `✅ *Payment received — ${rs(order.total)}*\nOrder *${order.id}* is confirmed and the kitchen has started preparing it.\n\n${cartText(JSON.parse(order.items))}\n${order.mode === 'Delivery' ? '🛵 Delivery to: ' + order.address : '🏪 Pickup'}\n\nThank you! Type *menu* to order again.`);
  return true;
}

export async function logOrderToSheet(env, cfg, order, status) {
  const url = cfg.sheet_url || env.SHEET_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sheetSafe({
      type: 'order', business: cfg.business_name, order_id: order.id, status, whatsapp: '+' + order.wa_id, name: order.name,
      items: JSON.parse(order.items).map((l) => l.qty + ' x ' + l.name).join(', '), total: order.total, mode: order.mode, address: order.address, time: new Date().toISOString() })) });
  } catch (e) { console.error('sheet failed', e); }
}

export async function checkPaid(env, db, cfg, order, token) {
  const k = rzpKeys(env, cfg);
  if (!order.link_id || !k.secret) return false;
  const res = await fetch('https://api.razorpay.com/v1/payment_links/' + order.link_id, { headers: { Authorization: basicAuth(k.id, k.secret) } });
  const j = await res.json().catch(() => ({}));
  if (j.status !== 'paid') return false;
  const pid = (j.payments && j.payments[0] && j.payments[0].payment_id) || '';
  if (await markPaid(env, db, order, pid, token)) await logOrderToSheet(env, cfg, order, 'paid');
  return true;
}

export async function handleRestaurant(env, { db, token, phoneId, cfg, msg, s, fresh }) {
  await ensureOrders(db);
  const ctx = { token, phoneId, cfg, to: msg.from };
  const a = s.answers;
  a.cart = a.cart || [];
  const save = () => saveSession(db, phoneId, msg.from, s);
  const id = msg.replyId || '';
  const text = (msg.text || '').trim();
  const low = text.toLowerCase();

  if (fresh) {
    await save();
    return showCategories(ctx, cfg.welcome);
  }
  if (id === 'more' || /^(menu|order)$/i.test(low)) { a.state = 'browse'; await save(); return showCategories(ctx); }
  if (id === 'clear' || low === 'cancel') { s.answers = { cart: [] }; await save(); return showCategories(ctx, 'Order cleared.'); }
  if (low === 'cart') { return a.cart.length ? cartButtons(ctx, s) : showCategories(ctx, 'Your cart is empty.'); }

  if (id === 'paid_check') {
    const order = a.order_id && await db.prepare('SELECT * FROM orders WHERE id = ?').bind(a.order_id).first();
    if (!order) return sendText(token, phoneId, msg.from, 'I could not find your order. Type *menu* to start again.');
    if (order.status === 'paid') return sendText(token, phoneId, msg.from, `Order *${order.id}* is already paid and confirmed ✅`);
    if (await checkPaid(env, db, cfg, order, token)) return;
    return sendButtons(token, phoneId, msg.from, `Payment not received yet for order *${order.id}*.\nPlease complete it here:\n${order.link_url}`, [{ id: 'paid_check', title: 'I have paid' }]);
  }

  if (id.startsWith('cat_')) { const ci = Number(id.slice(4)); if (cfg.menu[ci]) { a.state = 'browse'; await save(); return showItems(ctx, ci); } }

  if (id.startsWith('item_')) {
    const it = findItem(cfg, id.slice(5));
    if (it) {
      a.pending = it.key; a.state = 'qty'; await save();
      return sendButtons(token, phoneId, msg.from, `*${it.name}* — ${rs(it.price)}${it.desc ? '\n' + it.desc : ''}\nHow many?`, [{ id: 'qty_1', title: '1' }, { id: 'qty_2', title: '2' }, { id: 'qty_3', title: '3' }], it.img ? SITE + it.img : undefined);
    }
  }

  if (a.state === 'qty' && (id.startsWith('qty_') || /^\d{1,2}$/.test(text))) {
    const qty = Math.min(20, Math.max(1, Number(id.startsWith('qty_') ? id.slice(4) : text)));
    const it = findItem(cfg, a.pending);
    if (it) {
      const line = a.cart.find((l) => l.key === it.key);
      if (line) line.qty += qty; else a.cart.push({ key: it.key, name: it.name, price: it.price, qty });
      a.state = 'cart'; delete a.pending; await save();
      return cartButtons(ctx, s, `Added ${qty} × ${it.name} 👍`);
    }
  }

  if (id === 'checkout') {
    if (!a.cart.length) return showCategories(ctx, 'Your cart is empty.');
    const sub = totals(cfg, a.cart).subtotal;
    if (cfg.min_order && sub < cfg.min_order) return cartButtons(ctx, s, `Minimum order is ${rs(cfg.min_order)}. Please add a little more.`);
    a.state = 'mode'; await save();
    const btns = [{ id: 'mode_d', title: '🛵 Delivery' }, { id: 'mode_p', title: '🏪 Pickup' }];
    const feeNote = cfg.delivery_fee ? `Delivery fee ${rs(cfg.delivery_fee)}${cfg.free_delivery_above ? ` (free above ${rs(cfg.free_delivery_above)})` : ''}.` : '';
    return sendButtons(token, phoneId, msg.from, `Delivery or pickup?${cfg.delivery_area ? '\nWe deliver in: ' + cfg.delivery_area + '.' : ''} ${feeNote}`.trim(), btns);
  }

  if (a.state === 'mode' && (id === 'mode_d' || id === 'mode_p')) {
    a.mode = id === 'mode_d' ? 'Delivery' : 'Pickup';
    if (a.mode === 'Delivery') { a.state = 'address'; await save(); return sendText(token, phoneId, msg.from, '📍 Please type your full delivery address with a landmark.'); }
    a.address = ''; return placeOrder(env, ctx, db, s, msg, save);
  }

  if (a.state === 'address' && text.length >= 8) { a.address = text.slice(0, 300); return placeOrder(env, ctx, db, s, msg, save); }
  if (a.state === 'address') return sendText(token, phoneId, msg.from, 'Please type the complete address (house / street / area / landmark).');

  // Anything else: answer with AI, then guide back
  const ans = text ? await askGemini(env, cfg.about + '\nMenu: ' + items(cfg).map((i) => `${i.name} ${rs(i.price)}`).join('; '), text) : '';
  return sendButtons(token, phoneId, msg.from, (ans || 'I can take your order here 🙂') + '\n\nWhat would you like to do?',
    a.cart.length ? [{ id: 'more', title: '📋 Menu' }, { id: 'checkout', title: '✅ Checkout' }] : [{ id: 'more', title: '📋 View menu' }]);
}

async function placeOrder(env, ctx, db, s, msg, save) {
  const a = s.answers, cfg = ctx.cfg;
  const t = totals(cfg, a.cart, a.mode);
  const order = {
    id: (cfg.order_prefix || 'OD') + new Date(Date.now() + 330 * 60000).toISOString().slice(5, 10).replace('-', '') + '-' + randomHex(2).toUpperCase(),
    phone_id: ctx.phoneId, wa_id: msg.from, name: msg.profileName || '', items: JSON.stringify(a.cart), subtotal: t.subtotal, delivery: t.fee, total: t.total,
    mode: a.mode, address: a.address || '', status: 'pending', created_at: new Date().toISOString()
  };
  const link = await createPaymentLink(env, cfg, order);
  await db.prepare('INSERT INTO orders (id, phone_id, wa_id, name, items, subtotal, delivery, total, mode, address, status, link_id, link_url, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(order.id, order.phone_id, order.wa_id, order.name, order.items, order.subtotal, order.delivery, order.total, order.mode, order.address, link.error ? 'unpaid' : 'pending', link.id || '', link.url || '', order.created_at).run();
  s.answers = { cart: [], order_id: order.id, state: 'paying' };
  await save();
  await logOrderToSheet(env, cfg, order, link.error ? 'unpaid (no payment link)' : 'awaiting payment');
  const summary = `🧾 *Order ${order.id}*\n${cartText(a.cart)}\n${t.fee ? `Delivery: ${rs(t.fee)}\n` : ''}*Total: ${rs(t.total)}*\n${a.mode === 'Delivery' ? '🛵 ' + a.address : '🏪 Pickup'}`;
  if (link.error) return sendText(ctx.token, ctx.phoneId, msg.from, summary + '\n\nWe have received your order. Our team will call you to confirm and take payment.');
  await sendText(ctx.token, ctx.phoneId, msg.from, summary);
  return sendButtons(ctx.token, ctx.phoneId, msg.from, `👉 Pay *${rs(t.total)}* to confirm your order (UPI / card / net banking):\n${link.url}\n\nAfter paying, you'll get a confirmation here.`, [{ id: 'paid_check', title: 'I have paid' }]);
}
