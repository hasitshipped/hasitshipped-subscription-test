// Creates the test catalogue in the Stripe sandbox (idempotent: safe to run again).
// Products and prices are found by lookup_key, so nothing is duplicated.
import Stripe from "stripe";

if (!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")) {
  console.error("STRIPE_SECRET_KEY must be a sandbox/test key (sk_test_...). Set it in .env.");
  process.exit(1);
}
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const PLANS = [
  { lookup_key: "basic_monthly", product: "Basic", amount: 900, interval: "month" },
  { lookup_key: "pro_monthly", product: "Pro", amount: 2900, interval: "month" },
  { lookup_key: "pro_yearly", product: "Pro", amount: 29000, interval: "year" },
];

async function findOrCreateProduct(name) {
  const found = await stripe.products.search({ query: `metadata['test_app_product']:'${name}'` });
  if (found.data[0]) return found.data[0];
  return stripe.products.create({ name, metadata: { test_app_product: name } });
}

async function main() {
  const existing = await stripe.prices.list({ lookup_keys: PLANS.map((p) => p.lookup_key), limit: 10 });
  const prices = {};
  const productIds = {};
  for (const plan of PLANS) {
    let price = existing.data.find((p) => p.lookup_key === plan.lookup_key);
    if (!price) {
      const product = await findOrCreateProduct(plan.product);
      price = await stripe.prices.create({
        product: product.id,
        currency: "usd",
        unit_amount: plan.amount,
        recurring: { interval: plan.interval },
        lookup_key: plan.lookup_key,
        nickname: `${plan.product} ${plan.interval}ly`,
      });
      console.log(`created price ${plan.lookup_key} → ${price.id}`);
    } else {
      console.log(`found price   ${plan.lookup_key} → ${price.id}`);
    }
    prices[plan.lookup_key] = price.id;
    const productId = typeof price.product === "string" ? price.product : price.product.id;
    (productIds[productId] ??= []).push(price.id);
  }

  // The discount the Churnkey SDK's local-mode flow offers (app/churnkey/cancel-flow.tsx).
  // Coupons used by a Churnkey dashboard flow must exist in this Stripe account too.
  try {
    await stripe.coupons.retrieve("save20_3m");
    console.log("found coupon  save20_3m");
  } catch {
    await stripe.coupons.create({ id: "save20_3m", name: "20% off for 3 months", percent_off: 20, duration: "repeating", duration_in_months: 3 });
    console.log("created coupon save20_3m");
  }

  // A Customer Portal configuration, so "Manage billing" works without dashboard setup.
  // The app finds it by this metadata key, so nothing is written to disk.
  const portals = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const existingPortal = portals.data.find((c) => c.metadata?.subscription_test_app);
  if (existingPortal) {
    console.log(`found portal configuration → ${existingPortal.id}`);
  } else {
    const config = await stripe.billingPortal.configurations.create({
      business_profile: { headline: "Subscription Test App" },
      metadata: { subscription_test_app: "true" },
      features: {
        customer_update: { enabled: true, allowed_updates: ["email", "address"] },
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: {
          enabled: true,
          mode: "at_period_end",
          cancellation_reason: {
            enabled: true,
            options: ["too_expensive", "missing_features", "switched_service", "unused", "other"],
          },
        },
        subscription_update: {
          enabled: true,
          default_allowed_updates: ["price"],
          proration_behavior: "create_prorations",
          products: Object.entries(productIds).map(([product, prices]) => ({ product, prices })),
        },
      },
    });
    console.log(`created portal configuration → ${config.id}`);
  }

  console.log("\nThe sandbox is ready. Start the app with: npm run dev");
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
