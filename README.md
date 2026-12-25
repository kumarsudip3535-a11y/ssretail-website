# SS Retail Services website (ssretailservices.in)

- `index.html` – homepage (3D site tour, Book a Service section, PNG tab)
- `book.html` – 3D booking page with Razorpay advance payment (minimum ₹500)
- `functions/api/create-order.js` – Cloudflare Pages Function: creates the Razorpay order and enforces the ₹500 minimum on the server (`/api/create-order`)
- `functions/api/verify-payment.js` – Cloudflare Pages Function: verifies the payment signature with Razorpay before confirming a booking (`/api/verify-payment`)
- `netlify/`, `netlify.toml` – old Netlify versions, kept only as a backup
- `_redirects` – `/png` → PNG Connect app
- `png/` – PNG Connect files

Hosting: Cloudflare Worker `ssretail-website` with Static Assets (`wrangler.jsonc`, entry `worker.js`; `.assetsignore` keeps code files private). Push to `main` and Cloudflare deploys automatically.

Worker secrets required for payments (Settings → Variables and Secrets, type **Secret** — never commit them, this repo is public):
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`

Paid bookings appear in Razorpay Dashboard → Transactions → Orders, with customer and site details in the order notes.

## WhatsApp client onboarding (Meta Tech Provider, app "Chat Assistant")
- `connect.html` – ssretailservices.in/connect: clients connect their WhatsApp number via Embedded Signup (config `1744083160667059`). Option 1 = existing WhatsApp Business app number (Coexistence), option 2 = new number.
- `functions/api/wa-onboard.js` – swaps the signup code for the client's business token, subscribes the app to their WhatsApp account, registers new numbers / starts Coexistence sync, saves the client in KV `CLIENTS`.
- `functions/api/wa-clients.js` – `/api/wa-clients?key=ADMIN_KEY` lists connected clients (no tokens).
- Worker secrets needed: `META_APP_SECRET` (Meta app → App settings → Basic → App secret), `ADMIN_KEY` (any long password you choose).

## WhatsApp bot (runs on this Worker, free)
- Meta callback URL: `https://ssretailservices.in/webhook` (verify token = secret `WA_VERIFY_TOKEN`).
- `functions/api/webhook.js` → `functions/bot/flow.js`: welcome → questions (lists/buttons/text) → lead saved (D1 `DB`) + Google Sheet → Gemini answers free questions. Owner replies from the WhatsApp Business app pause the bot for that customer for 12 h.
- Bot settings: `functions/bot/configs.js` (SS Retail default). Client numbers use their own settings from KV `config:<phone_number_id>` (`/api/wa-config`), else a generic flow.
- Health check: `/api/wa-health?key=ADMIN_KEY`.
- Leads: `/api/wa-leads?key=ADMIN_KEY`. Google Sheet: `google-sheet-apps-script.gs`.
- Secrets: `WA_VERIFY_TOKEN`, `WA_TOKEN` (permanent token for SS Retail's own number), `WA_PHONE_ID`, `GEMINI_API_KEY`, `META_APP_SECRET`, `ADMIN_KEY`, optional `SHEET_WEBHOOK_URL`.
