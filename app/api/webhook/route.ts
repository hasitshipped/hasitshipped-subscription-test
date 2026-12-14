import type Stripe from "stripe";
import { appendEvent, stripe } from "@/lib/stripe";

// Stripe sandbox events, forwarded by `npm run webhooks` (Stripe CLI).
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

  // Loosely typed on purpose: every event type has a different object.
  const obj = event.data.object as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  appendEvent({
    id: event.id,
    type: event.type,
    created: event.created,
    customer: typeof obj.customer === "string" ? obj.customer : obj.object === "customer" ? obj.id : null,
    object: obj.id,
    status: obj.status ?? null,
    cancel_at_period_end: obj.cancel_at_period_end ?? null,
    cancellation_reason: obj.cancellation_details?.reason ?? null,
    cancellation_feedback: obj.cancellation_details?.feedback ?? null,
  });
  console.log(`webhook ${event.type} ${obj.id}`);
  return Response.json({ received: true });
}
