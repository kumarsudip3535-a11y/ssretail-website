// Lists onboarded WhatsApp clients (no tokens or PINs). Open:
//   https://ssretailservices.in/api/wa-clients?key=YOUR_ADMIN_KEY
// Secret: ADMIN_KEY (Cloudflare → Settings → Variables and Secrets, type Secret)
import { json, safeEqual } from '../_shared.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return json(405, { error: 'Method not allowed' });
  const key = new URL(request.url).searchParams.get('key') || '';
  if (!env.ADMIN_KEY || key.length < 12 || !safeEqual(key, env.ADMIN_KEY)) return json(401, { error: 'Not allowed' });
  if (!env.CLIENTS) return json(500, { error: 'CLIENTS store not connected' });
  const out = [];
  let cursor;
  do {
    const page = await env.CLIENTS.list({ prefix: 'client:', cursor });
    for (const k of page.keys) {
      const r = JSON.parse((await env.CLIENTS.get(k.name)) || '{}');
      delete r.token; delete r.pin;
      out.push(r);
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  out.sort((a, b) => String(b.onboarded_at).localeCompare(String(a.onboarded_at)));
  return json(200, { count: out.length, clients: out });
}
