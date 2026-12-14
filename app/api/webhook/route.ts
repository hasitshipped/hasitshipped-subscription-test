import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";

// Stripe sandbox events: from the Stripe CLI locally (`npm run webhooks`), or a Stripe
// webhook endpoint in production. They are logged (Vercel → Logs); the Account page reads
// events from the Stripe Events API instead, so nothing is stored here.
export async function POST(request: Request) {
  const body = await request.text();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  let event: Stripe.Event;
  try {
    event = secret
      ? stripe.webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", secret)
      : (JSON.parse(body) as Stripe.Event);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("webhook rejected:", message);
    return new Response(`Webhook error: ${message}`, { status: 400 });
  }

  const obj = event.data.object as { id?: string };
  console.log(`webhook ${event.type} ${obj.id ?? ""}`);
  return Response.json({ received: true });
}
