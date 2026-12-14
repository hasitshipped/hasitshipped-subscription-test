"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PLANS, appUrl, getCatalog, stripe, type PlanKey } from "@/lib/stripe";
import { COOKIE, requireCustomer } from "@/lib/session";

// Every action is reachable by a direct POST, so each one checks who is signed in
// and that the subscription it touches belongs to them.

const back = (msg: string): never => redirect(`/account?msg=${encodeURIComponent(msg)}`);

async function ownSubscription(formData: FormData) {
  const customer = await requireCustomer();
  const sub = await stripe.subscriptions.retrieve(String(formData.get("subscription")));
  if (sub.customer !== customer.id) throw new Error("Not your subscription");
  return sub;
}

async function priceFor(plan: FormDataEntryValue | null): Promise<string | undefined> {
  const key = PLANS.find((p) => p.key === plan)?.key as PlanKey | undefined;
  return key && (await getCatalog()).prices[key];
}

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) redirect("/");
  const found = await stripe.customers.list({ email, limit: 1 });
  const customer =
    found.data[0] ?? (await stripe.customers.create({ email, metadata: { source: "subscription-test-app" } }));
  (await cookies()).set(COOKIE, customer.id, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/account");
}

export async function logout() {
  (await cookies()).delete(COOKIE);
  redirect("/");
}

export async function checkout(formData: FormData) {
  const customer = await requireCustomer();
  const price = await priceFor(formData.get("plan"));
  if (!price) redirect("/pricing?msg=Unknown%20plan");
  const origin = await appUrl();
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customer.id,
    line_items: [{ price, quantity: 1 }],
    success_url: `${origin}/account?msg=${encodeURIComponent("Checkout complete. Your subscription is active.")}`,
    cancel_url: `${origin}/pricing?msg=${encodeURIComponent("Checkout canceled.")}`,
  });
  redirect(session.url!);
}

export async function openPortal() {
  const customer = await requireCustomer();
  const session = await stripe.billingPortal.sessions.create({
    customer: customer.id,
    return_url: `${await appUrl()}/account`,
    configuration: (await getCatalog()).portalConfigurationId,
  });
  redirect(session.url);
}

export async function cancelAtPeriodEnd(formData: FormData) {
  const sub = await ownSubscription(formData);
  await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true });
  back("Your subscription will end at the end of the current period.");
}

export async function keepSubscription(formData: FormData) {
  const sub = await ownSubscription(formData);
  // Stripe accepts only one of the two in a call; the portal may set either.
  await stripe.subscriptions.update(sub.id, sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: "" });
  back("Your subscription will continue.");
}

export async function cancelNow(formData: FormData) {
  const sub = await ownSubscription(formData);
  await stripe.subscriptions.cancel(sub.id);
  back("Subscription canceled immediately.");
}

export async function pausePayments(formData: FormData) {
  const sub = await ownSubscription(formData);
  await stripe.subscriptions.update(sub.id, { pause_collection: { behavior: "void" } });
  back("Payments paused.");
}

export async function resumePayments(formData: FormData) {
  const sub = await ownSubscription(formData);
  await stripe.subscriptions.update(sub.id, { pause_collection: "" });
  back("Payments resumed.");
}

export async function switchPlan(formData: FormData) {
  const sub = await ownSubscription(formData);
  const price = await priceFor(formData.get("plan"));
  if (!price) back("Unknown plan.");
  await stripe.subscriptions.update(sub.id, {
    items: [{ id: sub.items.data[0].id, price }],
    proration_behavior: "create_prorations",
  });
  back("Plan changed.");
}
