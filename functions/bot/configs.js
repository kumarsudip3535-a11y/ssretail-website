// Bot settings per business (one per WhatsApp number).
// SS Retail's own number uses DEFAULT_CONFIG (the AI-services sales bot). A client's settings can be saved in KV as
// "config:<phone_number_id>" through /api/wa-config, and fall back to a generic flow if missing.

// Old contractor lead flow, kept in case it is needed again (not used now).
export const CONTRACTOR_CONFIG = {
  business_name: 'SS Retail Services',
  welcome: 'Namaste 🙏 Welcome to *SS Retail Services*, Bokaro.\nWe do civil, electrical and mechanical repair & maintenance for fuel stations, industries and buildings, with 24×7 emergency support.\n\nLet me take a few details so the right engineer calls you.',
  steps: [
    {
      key: 'service', ask: 'What do you need help with?', type: 'list', button: 'Choose service',
      options: ['Canopy light repair', 'Yard / hoarding lights', 'False ceiling repair', 'Electrical panel work', 'Civil / painting work', 'DG / pump / mechanical', 'Something else']
    },
    {
      key: 'site_type', ask: 'What type of site is it?', type: 'list', button: 'Choose site',
      options: ['Fuel Station', 'Industrial Plant', 'Commercial Building', 'Hotel / Hospital', 'Govt / PSU', 'Home / Other']
    },
    { key: 'urgency', ask: 'How soon do you need it?', type: 'buttons', options: ['Emergency (today)', 'This week', 'Just a quote'] },
    { key: 'location', ask: 'Where is the site? Please type the area / city (e.g. Sector 4, Bokaro).', type: 'text' },
    { key: 'name', ask: 'Your name, please?', type: 'text' }
  ],
  hot: ['Emergency (today)'],
  warm: ['This week'],
  done: 'Thank you {name} ✅\nYour request for *{service}* at {location} is noted. Priority: {urgency}.\nOur engineer will call you on this number shortly.\n\nYou can also book with a ₹500 advance here: https://ssretailservices.in/book',
  about: `SS Retail Services is a civil, electrical and mechanical repair and maintenance contractor based in Chas/Bokaro, Jharkhand, India.
Services: canopy and yard/hoarding light repair, canopy false ceiling repair, electrical panel work, civil and painting work, DG set, pump and mechanical maintenance.
Customers: fuel stations, industrial plants, commercial buildings, hotels, hospitals, government/PSU sites.
Area: Bokaro, Chas, Dhanbad and nearby Jharkhand; larger jobs elsewhere on request.
24x7 emergency support. Online booking with a ₹500 advance at https://ssretailservices.in/book.
Phone/WhatsApp: +91 99057 19715. Exact prices depend on site inspection; do not quote prices.`,
  sheet_url: '' // falls back to the SHEET_WEBHOOK_URL secret
};

// SS Retail's own number (+91 91893 56351): sells the AI services from ssretailservices.in/ai
export const DEFAULT_CONFIG = {
  business_name: 'SS Retail Services — AI for Local Business',
  welcome: 'Namaste 🙏 Welcome to *SS Retail Services — AI for Local Business*, Bokaro.\nWe set up WhatsApp AI bots, websites and online payments for shops, restaurants, clinics, coaching centres and more, so you get customers 24×7.\n\nAsk me anything (price, how it works, demo), or pick below 👇',
  steps: [
    {
      key: 'service', ask: 'What are you interested in?', type: 'list', button: 'Choose service',
      options: ['WhatsApp AI bot', 'Bot + Website combo', 'Business website', 'Online booking & payment', 'AI calling agent', 'Google profile & reviews', 'AI posts & videos', 'Staff attendance app', 'Just exploring']
    },
    {
      key: 'business', ask: 'What kind of business do you have?', type: 'list', button: 'Choose business',
      options: ['Restaurant / kitchen', 'Clinic / diagnostic lab', 'Coaching / school', 'Salon / gym', 'Hotel / banquet', 'Shop / retail', 'Other business']
    },
    { key: 'timing', ask: 'When would you like to start?', type: 'buttons', options: ['This week', 'This month', 'Just checking'] },
    { key: 'name', ask: 'Your name and business name, please? (e.g. Ravi, Ravi Sweets, Chas)', type: 'text' }
  ],
  hot: ['This week'],
  warm: ['This month'],
  done: `Thank you {name} ✅ Your interest in *{service}* is noted. Sudeep will call you on this number shortly.

📦 *Packages*
• WhatsApp AI bot — ₹4,999 setup + ₹999/month
• Bot + Website — ₹9,999 setup + ₹1,499/month ⭐
• Website only — ₹6,999 + ₹299/month
(+ GST; domain extra)

🛒 Buy online: https://ssretailservices.in/buy
🎥 See a demo for your business: https://ssretailservices.in/demo
ℹ️ All services: https://ssretailservices.in/ai

Ask me any question here anytime.`,
  about: `SS Retail Services (AI for Local Business), Chas/Bokaro, Jharkhand, India, run by Sudeep. Phone/WhatsApp +91 99057 19715. Website https://ssretailservices.in/ai
We set up AI tools for local businesses (restaurants, cloud kitchens, clinics, labs, coaching, schools, salons, gyms, hotels, banquets, cake shops, garages, retail shops, real estate) in Bokaro, Chas, Dhanbad and all of Jharkhand; we also work online anywhere in India.

SERVICES
1. WhatsApp AI bot: replies 24x7 in seconds on the business's EXISTING WhatsApp Business number (no new SIM; owner can still chat from the phone, bot goes quiet for that customer for some hours when the owner replies). Booking/order/enquiry flow with tap buttons, AI answers in Hindi/English/Hinglish, marks hot leads, saves leads to Google Sheet. Restaurants can take orders with menu photos and collect payment online by UPI/card.
2. Business website: fast mobile website with services, photos, location, WhatsApp button, own domain (like yourshop.in), shows on Google, hosting included, up to 5 pages.
3. Online booking & payments: Razorpay payment links and booking pages; money goes straight to the owner's bank; reduces fake orders and no-shows.
4. Leads in Google Sheet: every enquiry saved automatically.
On request (price quoted after a call): AI calling agent (voice calls for fee/appointment/renewal reminders), staff attendance app with location check, Google Business Profile setup and review requests, AI festival posts and short videos/reels. Coming soon: Instagram & Facebook DM bot.

PRICES (starting prices, plus GST; domain extra):
- WhatsApp Bot: Rs 4,999 one-time setup + Rs 999/month support & hosting
- Bot + Website (most popular): Rs 9,999 setup + Rs 1,499/month; includes bot, website with domain, online booking with advance payment, Google profile setup
- Website only: Rs 6,999 one-time + Rs 299/month hosting & small edits
No long contracts. WhatsApp/Meta's own message charges are separate and paid directly to Meta (replies to customers who message first are mostly free).
Buy online: https://ssretailservices.in/buy  ·  Demo for your business type: https://ssretailservices.in/demo

HOW IT WORKS: free demo → we add your services, prices, timings and questions → connect your number in 2 minutes by scanning a code in the WhatsApp Business app → live in 2–3 days, monthly support.
If someone uses normal WhatsApp, they first switch to the free WhatsApp Business app (chats move with them). Data is kept only for their business, never sold; privacy policy at https://ssretailservices.in/privacy.
You may share the prices above. For custom work or anything not listed, say Sudeep will call them.`,
  sheet_url: ''
};

// Used for client numbers that have no saved settings yet.
export function genericConfig(name) {
  const biz = name || 'our business';
  return {
    business_name: biz,
    welcome: `Namaste 🙏 Thanks for messaging *${biz}*.\nPlease share a few details and we will get back to you shortly.`,
    steps: [
      { key: 'need', ask: 'How can we help you today?', type: 'text' },
      { key: 'name', ask: 'Your name, please?', type: 'text' }
    ],
    hot: [], warm: [],
    done: 'Thank you {name} ✅ We have noted your request and will reply soon.',
    about: `${biz} is a local business in India. Answer politely and briefly; if you do not know something, say the team will reply soon.`,
    sheet_url: ''
  };
}

// Restaurant template: copy, fill in the real menu, and map it to the number's phone_number_id below.
export const BIRYANI_GHARANA = {
  type: 'restaurant',
  business_name: 'Biryani Gharana',
  order_prefix: 'BG',
  razorpay: '',            // '' = use RAZORPAY_KEY_ID/SECRET; 'BG' = use RZP_BG_KEY_ID/SECRET
  welcome: 'Namaste 🙏 Welcome to *Biryani Gharana*!\nOrder fresh biryani right here on WhatsApp and pay online.',
  delivery_fee: 30, free_delivery_above: 499, min_order: 199,
  delivery_area: 'Chas & Bokaro',
  hours: '11 AM – 11 PM',
  // SAMPLE MENU — replace with the real menu and prices before going live
  menu: [
    { category: 'Biryani', items: [
      { name: 'Chicken Dum Biryani', price: 220, desc: 'Half · serves 1' },
      { name: 'Mutton Dum Biryani', price: 320, desc: 'Half · serves 1' },
      { name: 'Egg Biryani', price: 160 },
      { name: 'Veg Biryani', price: 150 } ] },
    { category: 'Starters', items: [
      { name: 'Chicken 65', price: 180 },
      { name: 'Paneer Tikka', price: 190 } ] },
    { category: 'Extras', items: [
      { name: 'Raita', price: 30 },
      { name: 'Salan', price: 30 },
      { name: 'Cold drink', price: 40 } ] }
  ],
  about: 'Biryani Gharana is a cloud kitchen in Chas/Bokaro, Jharkhand serving dum biryani and starters for delivery and pickup. Open 11 AM – 11 PM. Orders are taken on WhatsApp and paid online by UPI/card.',
  sheet_url: ''
};

// phone_number_id → settings (add a line when a business's number is connected)
export const PHONE_CONFIGS = {
  // '1234567890123456': BIRYANI_GHARANA,
};

// WhatsApp number (last 10 digits) → settings, used when the phone_number_id isn't known yet
export const NUMBER_CONFIGS = {
  '7050556791': BIRYANI_GHARANA
};

// Settings saved from /admin win; otherwise the defaults written in this file.
export function defaultConfig(env, phoneId, client) {
  if (PHONE_CONFIGS[phoneId]) return PHONE_CONFIGS[phoneId];
  const digits = String((client && client.display_phone_number) || '').replace(/\D/g, '').slice(-10);
  if (digits && NUMBER_CONFIGS[digits]) return NUMBER_CONFIGS[digits];
  if (!client || (env.WA_PHONE_ID && phoneId === env.WA_PHONE_ID)) return DEFAULT_CONFIG;
  return genericConfig(client.verified_name || client.business_name);
}

export async function getConfig(env, phoneId, client) {
  const base = defaultConfig(env, phoneId, client);
  if (env.CLIENTS) {
    const saved = await env.CLIENTS.get('config:' + phoneId);
    if (saved) { try { return { ...base, ...JSON.parse(saved) }; } catch (e) { /* bad JSON: ignore */ } }
  }
  return base;
}
