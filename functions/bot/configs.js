// Bot settings per business (one per WhatsApp number).
// SS Retail's own number uses DEFAULT_CONFIG. A client's settings can be saved in KV as
// "config:<phone_number_id>" through /api/wa-config, and fall back to a generic flow if missing.

export const DEFAULT_CONFIG = {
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
