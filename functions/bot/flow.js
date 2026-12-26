// The conversation: welcome → questions (buttons / list / text) → lead saved → AI answers to free questions.
import { getSession, saveSession, addLead } from './store.js';
import { sendText, sendChoices } from './whatsapp.js';
import { askGemini } from './gemini.js';
import { handleRestaurant } from './restaurant.js';
import { sheetSafe } from '../_shared.js';

const RESTART = /^(hi+|hello+|hey+|hlo|helo|namaste|namaskar|menu|start|restart|new|reset)\b[\s!.]*$/i;
const QUESTION = /\?|^(what|how|when|where|why|which|who|kya|kaise|kab|kahan|kitna|kitne|price|rate|cost|charges?)\b/i;
const fill = (tpl, a) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => a[k] || '');

function ask(token, phoneId, to, step, prefix) {
  const text = (prefix ? prefix + '\n\n' : '') + step.ask;
  if (step.type === 'list' || step.type === 'buttons') return sendChoices(token, phoneId, to, text, step.options, step.button);
  return sendText(token, phoneId, to, text);
}

function matchOption(step, msg) {
  if (msg.replyId && /^opt_\d+$/.test(msg.replyId)) return step.options[Number(msg.replyId.slice(4))];
  const t = msg.text.trim().toLowerCase().replace(/[.!]+$/, '');
  if (/^\d{1,2}$/.test(t)) return step.options[Number(t) - 1];
  const exact = step.options.find((o) => o.toLowerCase() === t);
  if (exact || QUESTION.test(t) || t.split(/\s+/).length > 4) return exact; // questions/long text are not answers
  // short typed answers like "canopy", "fuel", "emergency"
  return step.options.find((o) => t.length >= 4 && o.toLowerCase().includes(t)) ||
    step.options.find((o) => o.toLowerCase().split(/[^a-z]+/).some((w) => w.length >= 5 && t.includes(w)));
}

export function scoreLead(cfg, answers) {
  const vals = Object.values(answers);
  if (vals.some((v) => (cfg.hot || []).includes(v))) return 'hot';
  if (vals.some((v) => (cfg.warm || []).includes(v))) return 'warm';
  return (cfg.hot || []).length || (cfg.warm || []).length ? 'cold' : 'new';
}

async function logToSheet(env, cfg, lead) {
  const url = cfg.sheet_url || env.SHEET_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sheetSafe({ ...lead.answers, business: lead.business, whatsapp: '+' + lead.wa_id, score: lead.score, time: lead.created_at })), redirect: 'follow' });
  } catch (e) { console.error('sheet failed', e); }
}

export async function handleMessage(env, { db, token, phoneId, cfg, msg }) {
  const now = Date.now();
  let s = await getSession(db, phoneId, msg.from);
  if (s && s.paused_until > now) return; // the owner is chatting from the WhatsApp Business app

  const fresh = !s || (now - s.updated_at > 7 * 864e5 && s.done); // returning after a week starts over

  if (cfg.type === 'restaurant') {
    const restart = fresh || (msg.text && RESTART.test(msg.text.trim()) && !/^(menu|order)$/i.test(msg.text.trim()));
    if (restart) s = { step: 0, answers: { cart: (s && s.answers && s.answers.cart) || [] }, done: false, paused_until: 0 };
    return handleRestaurant(env, { db, token, phoneId, cfg, msg, s, fresh: restart });
  }

  if (fresh || (msg.text && RESTART.test(msg.text.trim()))) {
    s = { step: 0, answers: {}, done: false, paused_until: 0 };
    await saveSession(db, phoneId, msg.from, s);
    const t = (msg.text || '').trim();
    if (t && !RESTART.test(t) && (QUESTION.test(t) || t.split(/\s+/).length > 3)) { // e.g. "bot ka price kya hai?"
      const ans = await askGemini(env, cfg.about, t);
      if (ans) { await sendText(token, phoneId, msg.from, ans); return ask(token, phoneId, msg.from, cfg.steps[0]); }
    }
    await ask(token, phoneId, msg.from, cfg.steps[0], cfg.welcome);
    return;
  }

  if (!msg.text && !msg.replyId) {
    await sendText(token, phoneId, msg.from, 'Thanks! Please type your message in text so I can help. Type *menu* to start again.');
    return;
  }

  if (!s.done && s.step < cfg.steps.length) {
    const step = cfg.steps[s.step];
    let value;
    if (step.type === 'list' || step.type === 'buttons') {
      value = matchOption(step, msg);
      if (!value) {
        if (msg.text && (QUESTION.test(msg.text) || msg.text.length > 30)) {
          const ans = await askGemini(env, cfg.about, msg.text);
          return ask(token, phoneId, msg.from, step, ans || 'Our team will answer that when they call you.');
        }
        return ask(token, phoneId, msg.from, step, 'Please choose one of the options below 👇');
      }
    } else {
      const t = (msg.text || '').trim();
      if (t.length < 2) return ask(token, phoneId, msg.from, step, 'Sorry, I didn’t get that.');
      if (step.key === 'name' && t.length > 60) return ask(token, phoneId, msg.from, step, 'Just your name is enough 🙂');
      value = t.slice(0, 300);
    }
    s.answers[step.key] = value;
    s.step += 1;

    if (s.step < cfg.steps.length) {
      await saveSession(db, phoneId, msg.from, s);
      return ask(token, phoneId, msg.from, cfg.steps[s.step]);
    }

    s.done = true;
    await saveSession(db, phoneId, msg.from, s);
    const lead = {
      phone_id: phoneId, business: cfg.business_name, wa_id: msg.from, name: s.answers.name || msg.profileName || '',
      score: scoreLead(cfg, s.answers), answers: s.answers, created_at: new Date().toISOString()
    };
    await addLead(db, lead);
    await logToSheet(env, cfg, lead);
    return sendText(token, phoneId, msg.from, fill(cfg.done, s.answers));
  }

  // Lead already taken: answer questions with AI
  const ans = msg.text ? await askGemini(env, cfg.about, msg.text) : '';
  return sendText(token, phoneId, msg.from, (ans || 'Thanks for your message! Our team will get back to you shortly.') + '\n\n_Type *menu* for a new request._');
}
