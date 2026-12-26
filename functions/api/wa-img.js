// Menu photos for the restaurant bot.
//   POST /api/wa-img   (X-Admin-Key, body = JPEG/PNG/WebP bytes, max 1 MB) → { url: "/img/<id>.jpg" }
//   GET  /img/<id>.jpg → the photo (public, so WhatsApp can fetch it)
// Photos are kept in the CLIENTS KV as "img:<id>". The admin page shrinks them to ~800px JPEG before upload.
import { json, safeEqual, randomHex } from '../_shared.js';

const TYPES = [
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/webp', [0x52, 0x49, 0x46, 0x46]]
];
const sniff = (b) => (TYPES.find(([, m]) => m.every((x, i) => b[i] === x)) || [])[0] || '';

export async function onRequestPost({ request, env }) {
  const k = request.headers.get('x-admin-key') || '';
  if (!(env.ADMIN_KEY && k.length >= 12 && safeEqual(k, env.ADMIN_KEY))) return json(401, { error: 'Wrong admin key' });
  if (!env.CLIENTS) return json(500, { error: 'Storage not set up' });
  const buf = new Uint8Array(await request.arrayBuffer());
  if (!buf.length) return json(400, { error: 'No photo received' });
  if (buf.length > 1024 * 1024) return json(413, { error: 'Photo too big (max 1 MB)' });
  const type = sniff(buf);
  if (!type) return json(400, { error: 'Only JPG, PNG or WebP photos' });
  const id = randomHex(12) + (type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg');
  await env.CLIENTS.put('img:' + id, buf, { metadata: { type } });
  return json(200, { ok: true, url: '/img/' + id });
}

export async function onRequest({ request, env }) {
  if (request.method === 'POST') return onRequestPost({ request, env });
  return json(405, { error: 'Use POST' });
}

export async function serveImage(id, env) {
  if (!/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(id) || !env.CLIENTS) return new Response('Not found', { status: 404 });
  const { value, metadata } = await env.CLIENTS.getWithMetadata('img:' + id, { type: 'arrayBuffer' });
  if (!value) return new Response('Not found', { status: 404 });
  return new Response(value, { headers: { 'Content-Type': (metadata && metadata.type) || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}
