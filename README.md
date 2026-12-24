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
