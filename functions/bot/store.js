// Conversation state, leads and de-duplication in Cloudflare D1 (binding DB).
let ready = null;
export function ensureSchema(db) {
  if (!ready) {
    ready = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS sessions (phone_id TEXT, wa_id TEXT, step INTEGER DEFAULT 0, answers TEXT DEFAULT '{}', done INTEGER DEFAULT 0, paused_until INTEGER DEFAULT 0, updated_at INTEGER, PRIMARY KEY (phone_id, wa_id))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY AUTOINCREMENT, phone_id TEXT, business TEXT, wa_id TEXT, name TEXT, score TEXT, answers TEXT, created_at TEXT)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS seen (msg_id TEXT PRIMARY KEY, at INTEGER)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS contacts (phone_id TEXT, num10 TEXT, name TEXT, updated_at INTEGER, PRIMARY KEY (phone_id, num10))`)
    ]).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

export async function firstTime(db, msgId) {
  const r = await db.prepare('INSERT OR IGNORE INTO seen (msg_id, at) VALUES (?, ?)').bind(msgId, Date.now()).run();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM seen WHERE at < ?').bind(Date.now() - 3 * 864e5).run();
  return (r.meta && r.meta.changes) > 0;
}

export async function getSession(db, phoneId, waId) {
  const row = await db.prepare('SELECT * FROM sessions WHERE phone_id = ? AND wa_id = ?').bind(phoneId, waId).first();
  if (!row) return null;
  let answers = {}; try { answers = JSON.parse(row.answers || '{}'); } catch (e) { /* keep empty */ }
  return { step: row.step || 0, answers, done: !!row.done, paused_until: row.paused_until || 0, updated_at: row.updated_at || 0 };
}

export function saveSession(db, phoneId, waId, s) {
  return db.prepare(`INSERT INTO sessions (phone_id, wa_id, step, answers, done, paused_until, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(phone_id, wa_id) DO UPDATE SET step = excluded.step, answers = excluded.answers, done = excluded.done, paused_until = excluded.paused_until, updated_at = excluded.updated_at`)
    .bind(phoneId, waId, s.step, JSON.stringify(s.answers || {}), s.done ? 1 : 0, s.paused_until || 0, Date.now()).run();
}

export function pause(db, phoneId, waId, until) {
  return db.prepare(`INSERT INTO sessions (phone_id, wa_id, paused_until, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(phone_id, wa_id) DO UPDATE SET paused_until = excluded.paused_until, updated_at = excluded.updated_at`)
    .bind(phoneId, waId, until, Date.now()).run();
}

export function addLead(db, lead) {
  return db.prepare('INSERT INTO leads (phone_id, business, wa_id, name, score, answers, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(lead.phone_id, lead.business, lead.wa_id, lead.name, lead.score, JSON.stringify(lead.answers), lead.created_at).run();
}

// Contacts saved in the business's WhatsApp Business app (Coexistence contact sync).
const last10 = (n) => String(n || '').replace(/\D/g, '').slice(-10);
export function saveContact(db, phoneId, number, name) {
  const n = last10(number); if (n.length < 10) return null;
  return db.prepare(`INSERT INTO contacts (phone_id, num10, name, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(phone_id, num10) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`).bind(phoneId, n, String(name || '').slice(0, 80), Date.now()).run();
}
export function removeContact(db, phoneId, number) {
  return db.prepare('DELETE FROM contacts WHERE phone_id = ? AND num10 = ?').bind(phoneId, last10(number)).run();
}
export async function isSavedContact(db, phoneId, waId) {
  const r = await db.prepare('SELECT 1 FROM contacts WHERE phone_id = ? AND num10 = ?').bind(phoneId, last10(waId)).first();
  return !!r;
}
export async function contactCount(db, phoneId) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE phone_id = ?').bind(phoneId).first();
  return (r && r.n) || 0;
}
