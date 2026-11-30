# Deploy on Railway (one service + Postgres)

The whole system (public site, admin, partner portal, API, scheduler) is **one Node service**. It only needs a PostgreSQL database.

## 1. Create the project
1. Railway → **New Project → Deploy from GitHub repo** → pick this repo and the branch you want to deploy.
2. In the project: **+ New → Database → Add PostgreSQL**.
3. Open the web service → **Variables** → add `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (Reference).
4. Service → **Settings → Networking → Generate Domain**. (Later you can add your own domain.)

## 2. Variables (service → Variables)
| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `NODE_ENV` | `production` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | your first owner login (used once; delete the password afterwards) |
| `APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET` | from [APPS_SCRIPT.md](APPS_SCRIPT.md) |
| `GOOGLE_MAPS_KEY` | optional: Google map and place search on the pickup step (Maps JavaScript API + Places API (New), key restricted to your domain). Without it the free OpenStreetMap map is used |
| `PAYMENT_PROVIDERS` | `mock` to try it first, then `onepay,stripe` (OnePay first for local cards, Stripe for foreign cards) |
| `ONEPAY_APP_ID`, `ONEPAY_APP_TOKEN`, `ONEPAY_HASH_SALT` | see OnePay below |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | see Stripe below |
| `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET`, `PAYHERE_SANDBOX` | see PayHere below |

Tables are created automatically on start. Nothing else to run. Health check: `/healthz`.

## 3. First login
Open `https://YOUR-DOMAIN/admin`, sign in with `ADMIN_EMAIL`/`ADMIN_PASSWORD`, then **Settings** to set prices, times, your email addresses and pickup base. Remove `ADMIN_PASSWORD` from Railway variables.

## 4. Stripe
1. Dashboard → Developers → API keys → copy the **secret key** → `STRIPE_SECRET_KEY`.
2. Developers → Webhooks → **Add endpoint**: `https://YOUR-DOMAIN/api/payments/webhook/stripe`, event `checkout.session.completed` (and `checkout.session.expired`). Copy the signing secret → `STRIPE_WEBHOOK_SECRET`.
3. Guests pay on Stripe's hosted page; card details never touch your server. Amounts always come from the server.
4. **Check that your Stripe account can be paid out in Sri Lanka and can charge in LKR.** If not, set `STRIPE_CURRENCY=usd` (prices stay in LKR on your site; you would need a conversion rule) or use PayHere.

## 4a. OnePay (Sri Lanka, local cards)
1. OnePay merchant dashboard → **Apps** → create (or open) your app. Copy the **App ID**, **App Token** and **Hash Salt** into `ONEPAY_APP_ID`, `ONEPAY_APP_TOKEN`, `ONEPAY_HASH_SALT`.
2. In the same app set the **Callback URL** to `https://YOUR-DOMAIN/api/payments/webhook/onepay`.
3. Set `PAYMENT_PROVIDERS=onepay,stripe`. Guests then see two buttons: Sri Lankan cards (OnePay) and Credit / debit card (Stripe).
4. The app never trusts the callback alone: it asks OnePay's status API whether the transaction is paid before confirming a booking. Prices always come from the server.
5. OnePay refunds are done in the OnePay dashboard; the app lists them under *Payments → Customer payments* for you to mark done.

## 4b. PayHere (Sri Lanka, optional)
Merchant ID and merchant secret come from the PayHere dashboard (Domains & Credentials). Add your site domain there. The notify URL is set for you: `/api/payments/webhook/payhere`. Keep `PAYHERE_SANDBOX=true` until you have tested, then set it to `false`. PayHere refunds are done in their dashboard; the app lists them under *Payments → Customer payments* for you to mark done.
With both enabled, guests are offered the choice at checkout. More local gateways can be added in `server/payments/`.

## 4c. Parks, private safaris and guides (in the admin panel)
- **Settings → Parks & pickup**: add each park (Yala, Udawalawe, ...). Each has its own base pin on the Sri Lanka map, free pickup range, number of jeeps, and (optional) its own session times and seat price.
- **Settings → Website**: private safaris are **off** by default, so the website shows shared safaris only. Switch them on again any time; nothing is deleted.
- **Settings → Sessions & prices → Extras**: the *Naturalist guide* price (charged once per group). Guests tick it next to meals and binoculars; the trip then shows "Guide requested" in the admin panel so you can assign a guide.

## 4c-2. Currency (LKR or USD)
Settings → Payments → *Currency guests see and pay in*. With **USD**, type guest prices (seats, meals, extras) in USD and set the **USD rate** (LKR for 1 USD). Guests see and receive emails in USD; Stripe charges USD; OnePay charges the LKR amount. The dashboard, Payments & profit and partner payments are always in LKR, using the rate saved with each booking (changing the rate later does not change past bookings). Partner fees are always typed in LKR.

## 4d. Phone notifications for partners (optional variables)
Partners tap **Turn on notifications** in the partner portal (on iPhone, add the portal to the home screen first). Keys are created automatically. To set your own, add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_EMAIL` (generate with `npx web-push generate-vapid-keys`).

## 5. Phone app (home screen)
Nothing to build. Open the site on a phone:
- **Android/Chrome**: an "Add to your home screen" banner appears (or menu → Install app).
- **iPhone/Safari**: Share → **Add to Home Screen**.
Three separate apps install from three addresses: guests (`/`), staff (`/admin`), drivers and partners (`/partner`). Drivers can scan tickets with the phone camera. E-tickets and the driver's job list stay available offline.
Camera scanning and install need **HTTPS**, which Railway provides.

## 6. Scheduler
Reminders, seat releases, auto-cancel and email retries run inside the web service every few minutes. If you ever run more than one instance it is still safe. To trigger a job from outside instead, set `DISABLE_INTERNAL_SCHEDULER=1` and call `POST /api/cron/<job>` with header `x-cron-secret`. Jobs: `release-seats`, `shared-autocancel`, `reminders`, `complete-trips`, `daily-summary`, `outbox`.

## 7. Backups
Use Railway's Postgres backups (or `pg_dump`). Partner documents are stored in the database, so one backup covers everything.

## Local development
```
cp .env.example .env     # then export the variables, or use your shell
npm install
PAYMENT_PROVIDERS=mock SEED_DEMO=1 ADMIN_EMAIL=a@b.lk ADMIN_PASSWORD=password123 npm run dev
npm test                  # set TEST_DATABASE_URL to an empty throwaway database for the end-to-end tests
```

## Security & go-live checklist

Built in (nothing to set up):
- Passwords are hashed (bcrypt); session cookies are HttpOnly, SameSite and Secure; staff sessions end after 12 hours.
- Login protection: 15 tries per 15 minutes per connection, and any one account locks for 15 minutes after 8 wrong passwords.
- Rate limits on every public action (booking, seat holds, ticket look-ups, applications, magic links), on staff/partner/check-in actions, on payment callbacks and on page views.
- Payments: a gateway callback is never trusted alone (the app asks the gateway itself), the amount paid must match the booking, and the test gateway is refused on the live site.
- Security headers (CSP, HSTS, no-sniff, referrer policy), cross-site form posts blocked, private staff data never cached.
- Uploaded files are type-checked, size-limited and served sandboxed; vendor documents are only visible to staff.

Before going live:
1. `NODE_ENV=production` and `APP_URL=https://your-domain` are set.
2. `ONEPAY_APP_ID`, `ONEPAY_APP_TOKEN`, `ONEPAY_HASH_SALT` and `PAYMENT_PROVIDERS=onepay` are set, and the OnePay Callback URL points to `https://your-domain/api/payments/webhook/onepay`.
3. Remove `ADMIN_PASSWORD` after the first deploy; give every staff member their own account (Settings → Team) and use owner access only for owners.
4. Make one small real payment and refund it in the OnePay dashboard.
