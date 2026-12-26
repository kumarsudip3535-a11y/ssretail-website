// Sending WhatsApp messages through the Cloud API.
const GRAPH = 'https://graph.facebook.com/v25.0';
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

export async function tokenFor(env, phoneId) {
  if (env.CLIENTS) {
    const raw = await env.CLIENTS.get('client:' + phoneId);
    if (raw) { try { const c = JSON.parse(raw); if (c.token) return { token: c.token, client: c }; } catch (e) { /* ignore */ } }
  }
  // Unknown numbers (not connected through an invite) get no token, so the bot stays silent for them
  if (env.WA_PHONE_ID && phoneId !== env.WA_PHONE_ID) return { token: '', client: null };
  return { token: env.WA_TOKEN || '', client: null };
}

async function send(token, phoneId, payload) {
  const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload })
  });
  if (!res.ok) console.error('send failed', res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

export const sendText = (token, phoneId, to, text) =>
  send(token, phoneId, { to, type: 'text', text: { body: cut(text, 4000), preview_url: true } });

// Up to 3 options → reply buttons, more → a list (max 10).
export function sendChoices(token, phoneId, to, text, options, button) {
  if (options.length <= 3) {
    return send(token, phoneId, {
      to, type: 'interactive',
      interactive: { type: 'button', body: { text: cut(text, 1024) },
        action: { buttons: options.map((o, i) => ({ type: 'reply', reply: { id: 'opt_' + i, title: cut(o, 20) } })) } }
    });
  }
  return send(token, phoneId, {
    to, type: 'interactive',
    interactive: { type: 'list', body: { text: cut(text, 1024) },
      action: { button: cut(button || 'Choose', 20), sections: [{ title: 'Options', rows: options.slice(0, 10).map((o, i) => ({ id: 'opt_' + i, title: cut(o, 24), description: o.length > 24 ? cut(o, 72) : undefined })) }] } }
  });
}

export async function markRead(token, phoneId, messageId) {
  try {
    const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: messageId })
    });
    if (res.ok) return { ok: true };
    const t = await res.text();
    let msg = t; try { const j = JSON.parse(t); msg = (j.error && (j.error.message + (j.error.code ? ' (code ' + j.error.code + ')' : ''))) || t; } catch (e) { /* raw */ }
    console.error('markRead failed', res.status, msg);
    return { ok: false, status: res.status, error: String(msg).slice(0, 200) };
  } catch (e) { return { ok: false, status: 0, error: String(e).slice(0, 200) }; }
}

// Custom-id buttons (max 3) and lists (max 10 rows) for flows like restaurant ordering.
export const sendButtons = (token, phoneId, to, text, buttons, imageUrl) => send(token, phoneId, {
  to, type: 'interactive',
  interactive: { type: 'button', ...(imageUrl ? { header: { type: 'image', image: { link: imageUrl } } } : {}), body: { text: cut(text, 1024) },
    action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: cut(b.title, 20) } })) } }
});

export const sendList = (token, phoneId, to, text, button, rows) => send(token, phoneId, {
  to, type: 'interactive',
  interactive: { type: 'list', body: { text: cut(text, 1024) },
    action: { button: cut(button || 'Choose', 20), sections: [{ title: 'Options', rows: rows.slice(0, 10).map((r) => ({ id: r.id, title: cut(r.title, 24), ...(r.description ? { description: cut(r.description, 72) } : {}) })) }] } }
});
