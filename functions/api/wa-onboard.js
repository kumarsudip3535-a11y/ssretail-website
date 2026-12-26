// WhatsApp Embedded Signup — finishes onboarding a client business after the Facebook popup.
// The browser sends the one-time `code` (valid ~30 seconds) plus the session info Meta posted
// (waba_id, phone_number_id, which flow finished). This function, on the server:
//   1) swaps the code for the client's business token (needs META_APP_SECRET),
//   2) subscribes our app to the client's WhatsApp account (so messages reach our bot's webhook),
//   3a) new number   → registers the number on Cloud API with a 6-digit PIN,
//   3b) existing WhatsApp Business app number (Coexistence) → starts the one-time contacts + chat history sync,
//   4) saves the client in the CLIENTS KV store (token kept server-side only).
// Secrets (Cloudflare → Settings → Variables and Secrets, type Secret): META_APP_SECRET
import { json, randomHex } from '../_shared.js';

export const META = {
  appId: '1550545380188060',
  configId: '1744083160667059',
  graph: 'https://graph.facebook.com/v25.0'
};

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const id = (v) => (/^\d{5,25}$/.test(String(v || '')) ? String(v) : '');

async function graph(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(META.graph + path, {
    method,
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (e) { data = { raw: text }; }
  return { ok: res.ok, status: res.status, data };
}
const errMsg = (r) => (r.data && r.data.error && (r.data.error.error_user_msg || r.data.error.message)) || ('HTTP ' + r.status);

export async function onRequestPost({ request, env }) {
  const secret = env.META_APP_SECRET;
  if (!secret) return json(500, { ok: false, error: 'WhatsApp onboarding is not set up yet (missing app secret).' });

  let b;
  try { b = (await request.json()) || {}; } catch (e) { return json(400, { ok: false, error: 'Invalid request.' }); }
  const code = String(b.code || '');
  if (!/^[\w\-.#]{10,1200}$/.test(code)) return json(400, { ok: false, error: 'Signup code missing. Please try again.' });

  // Only businesses with a personal invite link from SS Retail Services can connect
  const inviteCode = String(b.invite || '');
  const inviteRaw = /^[A-Za-z0-9]{8,20}$/.test(inviteCode) && env.CLIENTS ? await env.CLIENTS.get('invite:' + inviteCode) : null;
  let invite = null; try { invite = inviteRaw ? JSON.parse(inviteRaw) : null; } catch (e) { invite = null; }
  if (!invite || invite.used_at || Date.parse(invite.expires_at) < Date.now()) {
    return json(403, { ok: false, error: 'This signup link is invalid, expired or already used. Please contact SS Retail Services on WhatsApp +91 99057 19715 for a new link.' });
  }

  const event = clean(b.event, 60);
  const coexist = event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' || b.mode === 'existing';
  let wabaId = id(b.waba_id);
  let phoneId = id(b.phone_number_id);
  const steps = [];

  // 1) code → business token
  const ex = await graph(`/oauth/access_token?client_id=${META.appId}&client_secret=${encodeURIComponent(secret)}&code=${encodeURIComponent(code)}`);
  const token = ex.data && (ex.data.access_token || (typeof ex.data.raw === 'string' && /^EA/.test(ex.data.raw) ? ex.data.raw.trim() : ''));
  if (!ex.ok || !token) {
    console.error('code exchange failed', ex.status, JSON.stringify(ex.data).slice(0, 300));
    return json(400, { ok: false, error: 'Could not finish the Facebook signup (' + errMsg(ex) + '). Please click the button again.' });
  }
  steps.push('token');

  // If the popup message was missed, find the WhatsApp account from the token's granted scopes.
  if (!wabaId) {
    const dbg = await graph(`/debug_token?input_token=${encodeURIComponent(token)}&access_token=${META.appId}|${encodeURIComponent(secret)}`);
    const scopes = (dbg.data && dbg.data.data && dbg.data.data.granular_scopes) || [];
    const s = scopes.find((g) => g.scope === 'whatsapp_business_management') || scopes.find((g) => g.scope === 'whatsapp_business_messaging');
    wabaId = id(s && s.target_ids && s.target_ids[0]);
  }
  if (!wabaId) return json(400, { ok: false, error: 'No WhatsApp account was shared during signup. Please try again and select your WhatsApp account.' });
  // Never trust the phone number ID sent by the browser: it must belong to the WhatsApp account
  // that this client's own token can read, and it can never be SS Retail's own number.
  const nums = await graph(`/${wabaId}/phone_numbers?fields=id,display_phone_number&limit=100`, { token });
  const owned = ((nums.ok && nums.data && nums.data.data) || []).map((n) => id(n.id)).filter(Boolean);
  if (!phoneId) phoneId = owned[0] || '';
  if (!phoneId || !owned.includes(phoneId) || phoneId === String(env.WA_PHONE_ID || '').trim()) {
    console.error('onboard rejected: phone number not verified for this account', phoneId, wabaId);
    return json(400, { ok: false, error: 'We could not confirm that this number belongs to your WhatsApp account. Please try again.' });
  }

  // 2) subscribe our app to the client's WhatsApp account
  const sub = await graph(`/${wabaId}/subscribed_apps`, { token, method: 'POST' });
  if (!sub.ok) console.error('subscribe failed', JSON.stringify(sub.data).slice(0, 300));
  steps.push(sub.ok ? 'subscribed' : 'subscribe_failed');

  let pin = '';
  const sync = {};
  if (phoneId && !coexist) {
    // 3a) new number → register on Cloud API with a fresh 6-digit two-step PIN
    pin = String(parseInt(randomHex(3), 16) % 900000 + 100000);
    const reg = await graph(`/${phoneId}/register`, { token, method: 'POST', body: { messaging_product: 'whatsapp', pin } });
    if (!reg.ok) console.error('register failed', JSON.stringify(reg.data).slice(0, 300));
    steps.push(reg.ok ? 'registered' : 'register_failed: ' + errMsg(reg));
  } else if (phoneId && coexist) {
    // 3b) Coexistence → one-time contacts and chat-history sync (must be within 24 hours of signup)
    for (const t of ['smb_app_state_sync', 'history']) {
      const r = await graph(`/${phoneId}/smb_app_data`, { token, method: 'POST', body: { messaging_product: 'whatsapp', sync_type: t } });
      sync[t] = r.ok ? 'started' : errMsg(r);
    }
    steps.push('coexistence_sync');
  }

  // Number details for the confirmation screen
  let info = {};
  if (phoneId) {
    const p = await graph(`/${phoneId}?fields=display_phone_number,verified_name,is_on_biz_app,platform_type`, { token });
    if (p.ok) info = p.data;
  }

  const now = new Date().toISOString();
  const record = {
    phone_number_id: phoneId,
    waba_id: wabaId,
    business_id: id(b.business_id),
    mode: coexist ? 'existing_whatsapp_business_app' : 'new_cloud_api_number',
    display_phone_number: info.display_phone_number || '',
    verified_name: info.verified_name || '',
    business_name: clean(b.business_name, 100) || invite.business_name || '',
    contact_name: clean(b.contact_name, 80),
    contact_phone: clean(b.contact_phone, 20),
    token,                       // business token — server side only, never returned to the browser
    token_obtained_at: now,
    token_expires_hint: new Date(Date.now() + 60 * 864e5).toISOString(), // config uses a 60-day token
    pin,
    steps,
    sync,
    onboarded_at: now
  };
  record.invite = inviteCode;
  record.invited_as = invite.business_name || '';
  if (env.CLIENTS) {
    await env.CLIENTS.put('client:' + phoneId, JSON.stringify(record));
    // the invite link works only once
    await env.CLIENTS.put('invite:' + inviteCode, JSON.stringify({ ...invite, used_at: now, phone_number_id: phoneId, number: record.display_phone_number }), { expirationTtl: 90 * 86400 });
  }
  else console.warn('CLIENTS KV not bound; client not saved', phoneId, wabaId);
  console.log('onboarded', record.mode, record.display_phone_number, steps.join(','));

  return json(200, {
    ok: true,
    mode: record.mode,
    display_phone_number: record.display_phone_number,
    verified_name: record.verified_name,
    steps,
    sync
  });
}

export const onRequest = () => json(405, { ok: false, error: 'Method not allowed' });
