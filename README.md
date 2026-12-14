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
- **Cancel subscription (Churnkey SDK)** opens Churnkey's cancel flow. See below.

## Churnkey cancel flow (React SDK)

Churnkey offers three installs: a **Hosted** page you redirect to, an **Embedded** script tag (`window.churnkey.init`), and the **React SDK** (`@churnkey/react` with `@churnkey/node` on the server). This app uses the SDK. The code is in `app/churnkey/`.

It runs in one of two modes:

- **Token mode**, when `CHURNKEY_APP_ID` and `CHURNKEY_API_KEY` are set. Each click calls a server action that checks the subscription belongs to the signed-in customer and signs a fresh session token (`createToken`, a local HMAC). The flow shown is the one built in the Churnkey dashboard, and Churnkey makes the Stripe change itself, so Churnkey must be connected to this Stripe Sandbox (Churnkey → Settings → Billing Provider). Ours is connected with a test-mode key, which Churnkey serves as `test`, so `CHURNKEY_MODE` defaults to `test`. In `sandbox` mode Churnkey answers "No Stripe account connected for sandbox mode", and `live` refuses a test account. The flow is edited in Churnkey (or through the Churnkey MCP server); test mode serves it before it is published. The component defines no `handle*` callbacks on purpose: defining one takes that action back from Churnkey.
- **Local mode**, without keys. The steps are defined in `app/churnkey/cancel-flow.tsx` (survey; "Too expensive" offers 20% off for 3 months, "Not using it enough" offers a pause), and `handleDiscount`, `handlePause` and `handleCancel` call this app's server actions. Nothing is sent to Churnkey. The coupon `save20_3m` is created by `npm run stripe:setup`.

Coupons that a Churnkey dashboard flow offers must also exist in this Stripe Sandbox.

## Useful test cards

| Card | Behaviour |
| --- | --- |
| `4242 4242 4242 4242` | Succeeds |
| `4000 0000 0000 0341` | Attaches, then fails on renewal: makes `past_due` / failed-payment customers |
| `4000 0025 0000 3155` | Requires 3D Secure |

To reach a renewal without waiting, use Stripe **test clocks** (Dashboard → Billing → Test clocks).
