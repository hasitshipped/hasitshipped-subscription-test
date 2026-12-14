# Subscription Test App

The smallest real subscription product, on a Stripe **sandbox**. It is for:

1. trying Churnkey's cancel flow against real Stripe subscriptions, and
2. later, testing our own churn win-back product against canceled, paused and failed-payment customers.

Stripe is the only store. A "user" is a Stripe customer found by email; there is no database and no password.

## Stack

- **Next.js 16** (App Router, TypeScript, Cache Components on), React 19.
- **Server Actions** (`app/actions.ts`) for sign-in, Checkout, the portal and every subscription change. Each one checks the signed-in customer owns the subscription.
- **Route Handler** `app/api/webhook/route.ts` for Stripe webhooks (signature verified when `STRIPE_WEBHOOK_SECRET` is set).
- **`stripe`** Node SDK; `lib/stripe.ts` refuses anything but an `sk_test_` key.
- Pages read cookies inside `<Suspense>`, as Cache Components requires. The Stripe SDK reads the clock, so `lib/session.ts` calls `await io()` before it.

## Run it

```bash
cp .env.example .env          # put your sk_test_ key in it
npm install
npm run stripe:setup          # creates Basic/Pro products, prices and a portal config (safe to rerun)
npm run dev                   # http://localhost:4242 (or: npm run build && npm start)
```

Webhooks (in a second terminal; needs the [Stripe CLI](https://docs.stripe.com/stripe-cli), no login: it uses the key in `.env`):

```bash
npm run webhooks              # forwards sandbox events to localhost:4242/api/webhook
```

The handler logs each event. The Account page shows the customer's recent events from the Stripe Events API, so the app stores nothing itself and runs unchanged on Vercel.

## What you can do

- Sign in with any email → subscribe through Stripe Checkout (card `4242 4242 4242 4242`).
- On **Account**: cancel at period end, keep (undo), cancel now, pause/resume payments, switch plan, open the Stripe Customer Portal.
- **Cancel subscription (Churnkey)** appears once `CHURNKEY_APP_ID` and `CHURNKEY_API_KEY` are set. The server signs the customer id with HMAC-SHA256 (`authHash`) as Churnkey requires, and opens the flow in `test` mode. Churnkey must also be connected to the same Stripe sandbox in its dashboard so it can cancel, pause or discount.

## Useful test cards

| Card | Behaviour |
| --- | --- |
| `4242 4242 4242 4242` | Succeeds |
| `4000 0000 0000 0341` | Attaches, then fails on renewal: makes `past_due` / failed-payment customers |
| `4000 0025 0000 3155` | Requires 3D Secure |

To reach a renewal without waiting, use Stripe **test clocks** (Dashboard → Billing → Test clocks).
