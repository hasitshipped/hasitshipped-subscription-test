import "server-only";
import { headers } from "next/headers";
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key?.startsWith("sk_test_")) {
  throw new Error("STRIPE_SECRET_KEY must be a sandbox/test key (sk_test_...). Copy .env.example to .env.");
}

export const stripe = new Stripe(key);

// Stripe is the only store: the app keeps no files, so it runs the same locally and on Vercel.
// `npm run stripe:setup` creates what these lookups find.
export const PORTAL_METADATA_KEY = "subscription_test_app";

export const PLANS = [
  { key: "basic_monthly", name: "Basic", price: "$9 / month", blurb: "For trying things out." },
  { key: "pro_monthly", name: "Pro", price: "$29 / month", blurb: "Everything, billed monthly." },
  { key: "pro_yearly", name: "Pro (yearly)", price: "$290 / year", blurb: "Everything, two months free." },
] as const;

export type PlanKey = (typeof PLANS)[number]["key"];

export type Catalog = { prices: Partial<Record<PlanKey, string>>; portalConfigurationId?: string };

/** Plan prices by lookup_key, and the portal configuration tagged by the setup script. */
export async function getCatalog(): Promise<Catalog> {
  const [prices, portals] = await Promise.all([
    stripe.prices.list({ lookup_keys: PLANS.map((p) => p.key), active: true, limit: 10 }),
    stripe.billingPortal.configurations.list({ active: true, limit: 100 }),
  ]);
  return {
    prices: Object.fromEntries(prices.data.map((p) => [p.lookup_key, p.id])),
    portalConfigurationId: portals.data.find((c) => c.metadata?.[PORTAL_METADATA_KEY])?.id,
  };
}

/** This deployment's origin (localhost or the Vercel domain), for Stripe's return URLs. */
export async function appUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:4242";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export type CustomerEvent = {
  id: string;
  type: string;
  created: number;
  object: string;
  detail: string;
};

/** The customer's recent Stripe events (from the Events API, last 30 days). */
export async function recentEvents(customerId: string, limit = 25): Promise<CustomerEvent[]> {
  const events = await stripe.events.list({ limit: 100 });
  return events.data
    .map((event): CustomerEvent | null => {
      // Loosely typed on purpose: every event type has a different object.
      const obj = event.data.object as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      const owner = typeof obj.customer === "string" ? obj.customer : obj.object === "customer" ? obj.id : null;
      if (owner !== customerId) return null;
      const detail = [
        obj.status,
        obj.cancel_at_period_end && "cancel_at_period_end",
        obj.cancellation_details?.reason,
        obj.cancellation_details?.feedback,
      ]
        .filter(Boolean)
        .join(" · ");
      return { id: event.id, type: event.type, created: event.created, object: String(obj.id), detail };
    })
    .filter((e): e is CustomerEvent => e !== null)
    .slice(0, limit);
}
