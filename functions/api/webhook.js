// WhatsApp webhook for every connected number (SS Retail + clients).
// Meta callback URL: https://ssretailservices.in/webhook
// Secrets: WA_VERIFY_TOKEN (any word you choose, same as in Meta), META_APP_SECRET,
//          WA_TOKEN + WA_PHONE_ID (SS Retail's own number), GEMINI_API_KEY, optional SHEET_WEBHOOK_URL.
import { hmacSha256Hex, safeEqual } from '../_shared.js';
import { ensureSchema, firstTime, pause, saveContact, removeContact, isSavedContact, contactCount } from '../bot/store.js';
import { tokenFor, markRead } from '../bot/whatsapp.js';
import { getConfig } from '../bot/configs.js';
import { handleMessage } from '../bot/flow.js';

export async function onRequest({ request, env, ctx }) {
  if (request.method === 'GET') {
    const u = new URL(request.url);
    const ok = u.searchParams.get('hub.mode') === 'subscribe' && env.WA_VERIFY_TOKEN && u.searchParams.get('hub.verify_token') === env.WA_VERIFY_TOKEN;
    return ok ? new Response(u.searchParams.get('hub.challenge') || '', { status: 200 }) : new Response('Forbidden', { status: 403 });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const raw = await request.text();
  if (env.META_APP_SECRET) {
    const sig = (request.headers.get('x-hub-signature-256') || '').replace(/^sha256=/, '');
    const expected = await hmacSha256Hex(env.META_APP_SECRET, raw);
    if (!sig || !safeEqual(expected, sig)) {
      console.error('webhook rejected: bad signature (check META_APP_SECRET = Meta App secret)');
      await note(env, 'bad_signature');
      return new Response('Bad signature', { status: 401 });
    }
  }
  let body; try { body = JSON.parse(raw); } catch (e) { return new Response('ok'); }

  const work = processUpdate(env, body).catch(async (e) => { console.error('webhook error', e && e.stack || e); await note(env, 'error: ' + String(e && e.message || e).slice(0, 200)); });
  if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
  return new Response('ok'); // answer Meta fast; the reply is sent in the background
}

// Small diagnostics log (no message text, no secrets) for /api/wa-health
export async function note(env, outcome) {
  try {
    if (!env.DB) return;
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS diag (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, outcome TEXT)').run();
    await env.DB.prepare('INSERT INTO diag (at, outcome) VALUES (?, ?)').bind(new Date().toISOString(), String(outcome).slice(0, 300)).run();
    if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM diag WHERE id < (SELECT MAX(id) - 200 FROM diag)').run();
  } catch (e) { /* never break the webhook */ }
}

// Contact sync must be started within 24 h of connecting. If it never arrived (e.g. the webhook field
// was off), ask WhatsApp to send it again once.
async function ensureContactSync(env, phoneId, client, token) {
  try {
    if (!env.CLIENTS || (await env.CLIENTS.get('contactsync:' + phoneId))) return;
    await env.CLIENTS.put('contactsync:' + phoneId, new Date().toISOString());
    if (await contactCount(env.DB, phoneId)) return;
    const age = Date.now() - Date.parse(client.onboarded_at || 0);
    if (!(age < 24 * 3600e3)) { await note(env, 'contact sync window (24h) passed for ' + phoneId); return; }
    const r = await fetch(`https://graph.facebook.com/v25.0/${phoneId}/smb_app_data`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' })
    });
    await note(env, 'contact sync requested for ' + phoneId + ': ' + (r.ok ? 'ok' : r.status + ' ' + (await r.text()).slice(0, 150)));
  } catch (e) { await note(env, 'contact sync error: ' + String(e).slice(0, 150)); }
}

export async function processUpdate(env, body) {
  if (!env.DB) { console.error('DB not bound'); return; }
  await ensureSchema(env.DB);
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const phoneId = v.metadata && v.metadata.phone_number_id;
      if (!phoneId) continue;

      // Owner replied from the WhatsApp Business app (Coexistence) → bot stays quiet with that customer for 12 hours
      if (change.field === 'smb_message_echoes') {
        for (const e of v.message_echoes || []) if (e.to) await pause(env.DB, phoneId, e.to, Date.now() + 12 * 3600e3);
        continue;
      }
      // Contacts saved in the WhatsApp Business app (initial sync + later adds/edits/removes)
      if (change.field === 'smb_app_state_sync') {
        let added = 0, removed = 0;
        for (const st of v.state_sync || []) {
          const c = st.contact || {};
          if (!c.phone_number) continue;
          if (st.action === 'remove') { await removeContact(env.DB, phoneId, c.phone_number); removed++; }
          else { await saveContact(env.DB, phoneId, c.phone_number, c.full_name || c.first_name); added++; }
        }
        await note(env, `contacts sync for ${phoneId}: +${added} -${removed}`);
        continue;
      }
      if (change.field !== 'messages' || !v.messages) continue;

      const { token, client } = await tokenFor(env, phoneId);
      if (!token) { console.error('no token for', phoneId); await note(env, 'no_token for ' + phoneId); continue; }
      const cfg = await getConfig(env, phoneId, client);
      const coexist = client && client.mode === 'existing_whatsapp_business_app';
      if (coexist) await ensureContactSync(env, phoneId, client, token);
      const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile && c.profile.name]));

      for (const m of v.messages) {
        if (!m.id || !(await firstTime(env.DB, m.id))) continue; // Meta sometimes sends the same message twice
        // Don't reply to people saved in the owner's phone contacts (family, friends, staff)
        if (coexist && cfg.skip_saved_contacts !== false && await isSavedContact(env.DB, phoneId, m.from)) {
          await note(env, 'skipped saved contact on ' + phoneId);
          continue;
        }
        const inter = m.interactive || {};
        const reply = inter.button_reply || inter.list_reply || null;
        const msg = {
          from: m.from,
          profileName: names[m.from] || '',
          text: m.type === 'text' ? (m.text && m.text.body) || '' : m.type === 'button' ? (m.button && m.button.text) || '' : reply ? reply.title || '' : '',
          replyId: reply ? reply.id : ''
        };
        const read = await markRead(token, phoneId, m.id);
        await note(env, 'message ' + m.type + ' to ' + phoneId + (read && read.ok === false ? ' | whatsapp_api_error ' + read.status + ': ' + read.error : ' | read_ok'));
        await handleMessage(env, { db: env.DB, token, phoneId, cfg, msg });
      }
    }
  }
}
