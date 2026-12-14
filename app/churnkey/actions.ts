"use server";

import { Churnkey } from "@churnkey/node";
import type { DirectCustomer, DirectSubscription } from "@churnkey/react";
import type Stripe from "stripe";
import { requireCustomer } from "@/lib/session";
import { stripe } from "@/lib/stripe";

// Server side of the Churnkey React SDK (@churnkey/react + @churnkey/node).
//
// Token mode (CHURNKEY_APP_ID and CHURNKEY_API_KEY set): we sign a session token and
// Churnkey serves the flow built in its dashboard and runs the Stripe action itself,
// through the Stripe account connected in Churnkey.
// Local mode (no keys): the steps live in the client component, and the handlers there
// call the actions below to change the subscription.

type ChurnkeyMode = "live" | "test" | "sandbox";

export type ChurnkeySession = {
  customer: DirectCustomer;
  subscriptions: DirectSubscription[];
} & ({ kind: "token"; appId: string; token: string } | { kind: "local" });

function churnkey(): { client: Churnkey; mode: ChurnkeyMode } | null {
  const appId = process.env.CHURNKEY_APP_ID;
  const apiKey = process.env.CHURNKEY_API_KEY;
  if (!appId || !apiKey) return null;
  // Our Stripe Sandbox (acct_1Ukhvl…) is connected in Churnkey through a test-mode key, so
  // Churnkey serves it as "test". "sandbox" answers "No Stripe account connected for sandbox
  // mode" and "live" refuses a test account.
  const mode = (process.env.CHURNKEY_MODE as ChurnkeyMode | undefined) ?? "test";
  return { client: new Churnkey({ appId, apiKey, mode }), mode };
}

/** Load a subscription only if it belongs to the signed-in customer. */
async function ownSubscription(subscriptionId: string) {
  const customer = await requireCustomer();
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (sub.customer !== customer.id) throw new Error("Not your subscription");
  return { customer, sub };
}

const iso = (unix: number) => new Date(unix * 1000).toISOString();

function toDirectSubscription(sub: Stripe.Subscription): DirectSubscription {
  const item = sub.items.data[0];
  const period = { start: iso(item.current_period_start), end: iso(item.current_period_end) };
  return {
    id: sub.id,
    customerId: String(sub.customer),
    start: iso(sub.start_date),
    status: sub.pause_collection
      ? { name: "paused", pause: { start: iso(sub.created), end: sub.pause_collection.resumes_at ? iso(sub.pause_collection.resumes_at) : undefined } }
      : { name: "active", currentPeriod: period },
    items: sub.items.data.map((i) => ({
      id: i.id,
      quantity: i.quantity,
      price: {
        id: i.price.id,
        productId: String(i.price.product),
        name: i.price.nickname ?? undefined,
        duration: i.price.recurring
          ? { interval: i.price.recurring.interval as "day" | "week" | "month" | "year", intervalCount: i.price.recurring.interval_count }
          : undefined,
        amount: { value: i.price.unit_amount ?? 0, currency: i.price.currency },
      },
    })),
  };
}

/** Called on each "Cancel" click: a fresh session, as Churnkey recommends (tokens carry a timestamp). */
export async function startChurnkeySession(subscriptionId: string): Promise<ChurnkeySession> {
  const { customer, sub } = await ownSubscription(subscriptionId);
  const base = {
    customer: { id: customer.id, email: customer.email ?? undefined, name: customer.name ?? undefined },
    subscriptions: [toDirectSubscription(sub)],
  };
  const ck = churnkey();
  if (!ck) return { ...base, kind: "local" };
  const token = ck.client.createToken({ customerId: customer.id, subscriptionId: sub.id, mode: ck.mode });
  return { ...base, kind: "token", appId: process.env.CHURNKEY_APP_ID!, token };
}

// ---------- Local-mode handlers: our server does the Stripe work ----------

export async function applyDiscount(subscriptionId: string, couponId: string) {
  const { sub } = await ownSubscription(subscriptionId);
  await stripe.subscriptions.update(sub.id, { discounts: [{ coupon: couponId }] });
}

export async function pauseSubscription(subscriptionId: string, months: number) {
  const { sub } = await ownSubscription(subscriptionId);
  const resumesAt = new Date();
  resumesAt.setMonth(resumesAt.getMonth() + Math.max(1, Math.min(12, Math.round(months))));
  await stripe.subscriptions.update(sub.id, {
    pause_collection: { behavior: "void", resumes_at: Math.floor(resumesAt.getTime() / 1000) },
  });
}

export async function cancelSubscription(subscriptionId: string) {
  const { sub } = await ownSubscription(subscriptionId);
  await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true });
}
