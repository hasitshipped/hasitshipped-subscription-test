// Subscription Test App: the smallest real Stripe subscription product.
// Stripe is the only store: a "user" is a Stripe customer, found by email.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const Stripe = require("stripe");

const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, CHURNKEY_APP_ID, CHURNKEY_API_KEY } = process.env;
const PORT = Number(process.env.PORT || 4242);
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;

if (!STRIPE_SECRET_KEY?.startsWith("sk_test_")) {
  console.error("STRIPE_SECRET_KEY must be a sandbox/test key (sk_test_...). Copy .env.example to .env.");
  process.exit(1);
}
const stripe = new Stripe(STRIPE_SECRET_KEY);

const DATA_DIR = path.join(__dirname, "data");
const SETUP_FILE = path.join(DATA_DIR, "stripe-setup.json");
const EVENTS_FILE = path.join(DATA_DIR, "events.jsonl");
fs.mkdirSync(DATA_DIR, { recursive: true });

function setup() {
  if (!fs.existsSync(SETUP_FILE)) return null;
  return JSON.parse(fs.readFileSync(SETUP_FILE, "utf8"));
}

const PLANS = [
  { key: "basic_monthly", name: "Basic", price: "$9 / month", blurb: "For trying things out." },
  { key: "pro_monthly", name: "Pro", price: "$29 / month", blurb: "Everything, billed monthly." },
  { key: "pro_yearly", name: "Pro (yearly)", price: "$290 / year", blurb: "Everything, two months free." },
];

const app = express();

// ---------- Webhooks (raw body, before any JSON parser) ----------
app.post("/webhook", express.raw({ type: "application/json" }), (req, res) => {
  let event;
  try {
    event = STRIPE_WEBHOOK_SECRET
      ? stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], STRIPE_WEBHOOK_SECRET)
      : JSON.parse(req.body.toString("utf8"));
  } catch (err) {
    console.error("webhook rejected:", err.message);
    return res.status(400).send(`Webhook error: ${err.message}`);
  }
  const obj = event.data.object;
  const line = {
    id: event.id,
    type: event.type,
    created: event.created,
    customer: obj.customer ?? (obj.object === "customer" ? obj.id : null),
    object: obj.id,
    status: obj.status ?? null,
    cancel_at_period_end: obj.cancel_at_period_end ?? null,
    cancellation_reason: obj.cancellation_details?.reason ?? null,
    cancellation_feedback: obj.cancellation_details?.feedback ?? null,
  };
  fs.appendFileSync(EVENTS_FILE, JSON.stringify(line) + "\n");
  console.log(`webhook ${event.type} ${line.object}`);
  res.json({ received: true });
});

app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

// ---------- Helpers ----------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const date = (unix) => (unix ? new Date(unix * 1000).toISOString().slice(0, 10) : "—");
const money = (cents, cur = "usd") => `${(cents / 100).toFixed(2)} ${cur.toUpperCase()}`;

function page(title, body, { customer } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Subscription Test App</title>
<style>
  :root{--fg:#1a1a1a;--muted:#666;--line:#e3e3e3;--accent:#4f46e5;--bad:#b42318;--ok:#067647}
  *{box-sizing:border-box} body{font:15px/1.5 system-ui,sans-serif;color:var(--fg);margin:0;background:#fafafa}
  header{display:flex;gap:16px;align-items:center;padding:14px 24px;border-bottom:1px solid var(--line);background:#fff}
  header b{margin-right:auto} header a{color:var(--fg)} main{max-width:880px;margin:32px auto;padding:0 24px}
  .card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:20px;margin-bottom:16px}
  .plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
  button,.btn{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid var(--line);background:#fff;cursor:pointer;color:var(--fg);text-decoration:none;display:inline-block}
  .primary{background:var(--accent);border-color:var(--accent);color:#fff} .danger{color:var(--bad);border-color:#f3c3bd}
  .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px} form{display:inline} input{font:inherit;padding:8px;border:1px solid var(--line);border-radius:8px;min-width:260px}
  .muted{color:var(--muted)} .pill{font-size:12px;padding:2px 8px;border-radius:99px;background:#eef;border:1px solid #dde}
  .pill.canceled,.pill.past_due,.pill.unpaid{background:#fef3f2;border-color:#fecdca;color:var(--bad)} .pill.active,.pill.trialing{background:#ecfdf3;border-color:#abefc6;color:var(--ok)}
  .notice{padding:10px 14px;border-radius:8px;background:#eef4ff;border:1px solid #c7d7fe;margin-bottom:16px}
  table{width:100%;border-collapse:collapse;font-size:13px} td,th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
  code{font-size:12px;background:#f2f2f2;padding:1px 5px;border-radius:4px}
</style></head><body>
<header><b>Subscription Test App</b> <span class="pill">Stripe sandbox</span>
${customer ? `<a href="/pricing">Plans</a><a href="/account">Account</a><span class="muted">${esc(customer.email)}</span><form method="post" action="/logout"><button>Sign out</button></form>` : ""}
</header><main>${body}</main></body></html>`;
}

async function currentCustomer(req) {
  const id = req.cookies.customer_id;
  if (!id) return null;
  try {
    const c = await stripe.customers.retrieve(id);
    return c.deleted ? null : c;
  } catch {
    return null;
  }
}

function requireCustomer(handler) {
  return async (req, res, next) => {
    try {
      const customer = await currentCustomer(req);
      if (!customer) return res.redirect("/");
      await handler(req, res, customer);
    } catch (err) {
      next(err);
    }
  };
}

// Only act on subscriptions that belong to the signed-in customer.
async function ownSubscription(customer, id) {
  const sub = await stripe.subscriptions.retrieve(id);
  if (sub.customer !== customer.id) throw new Error("Not your subscription");
  return sub;
}

const notice = (req) => (req.query.msg ? `<div class="notice">${esc(req.query.msg)}</div>` : "");

// ---------- Sign in (email only: this is a test app) ----------
app.get("/", async (req, res) => {
  if (await currentCustomer(req)) return res.redirect("/account");
  res.send(
    page(
      "Sign in",
      `${notice(req)}<div class="card"><h2>Sign in</h2>
      <p class="muted">No password: any email signs in. The app finds the Stripe customer with this email in the sandbox, or creates one.</p>
      <form method="post" action="/login"><input type="email" name="email" required placeholder="you@example.com"> <button class="primary">Continue</button></form></div>`
    )
  );
});

app.post("/login", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email) return res.redirect("/");
    const found = await stripe.customers.list({ email, limit: 1 });
    const customer = found.data[0] ?? (await stripe.customers.create({ email, metadata: { source: "subscription-test-app" } }));
    res.cookie("customer_id", customer.id, { httpOnly: true, sameSite: "lax" });
    res.redirect("/account");
  } catch (err) {
    next(err);
  }
});

app.post("/logout", (req, res) => {
  res.clearCookie("customer_id");
  res.redirect("/");
});

// ---------- Plans and checkout ----------
app.get(
  "/pricing",
  requireCustomer(async (req, res, customer) => {
    const s = setup();
    if (!s) return res.send(page("Setup needed", `<div class="card">Run <code>npm run stripe:setup</code> first.</div>`, { customer }));
    const cards = PLANS.map(
      (p) => `<div class="card"><h3>${esc(p.name)}</h3><p><b>${esc(p.price)}</b></p><p class="muted">${esc(p.blurb)}</p>
      <form method="post" action="/checkout"><input type="hidden" name="plan" value="${p.key}"><button class="primary">Subscribe</button></form></div>`
    ).join("");
    res.send(
      page(
        "Plans",
        `${notice(req)}<h2>Choose a plan</h2><div class="plans">${cards}</div>
        <p class="muted">Test card: <code>4242 4242 4242 4242</code>, any future date, any CVC. Declines on renewal: <code>4000 0000 0000 0341</code>.</p>`,
        { customer }
      )
    );
  })
);

app.post(
  "/checkout",
  requireCustomer(async (req, res, customer) => {
    const price = setup()?.prices?.[req.body.plan];
    if (!price) return res.redirect("/pricing?msg=Unknown plan");
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customer.id,
      line_items: [{ price, quantity: 1 }],
      success_url: `${APP_URL}/account?msg=${encodeURIComponent("Checkout complete. Your subscription is active.")}`,
      cancel_url: `${APP_URL}/pricing?msg=${encodeURIComponent("Checkout canceled.")}`,
    });
    res.redirect(303, session.url);
  })
);

// ---------- Account ----------
function churnkeyScript(customer, sub) {
  if (!CHURNKEY_APP_ID || !CHURNKEY_API_KEY) return "";
  const authHash = crypto.createHmac("sha256", CHURNKEY_API_KEY).update(customer.id).digest("hex");
  const config = {
    customerId: customer.id,
    subscriptionId: sub?.id,
    authHash,
    appId: CHURNKEY_APP_ID,
    mode: "test",
    provider: "stripe",
    record: true,
  };
  return `<script>
!function(){if(!window.churnkey||!window.churnkey.created){window.churnkey={created:!0};var a=document.createElement("script");a.src="https://assets.churnkey.co/js/app.js?appId=${encodeURIComponent(CHURNKEY_APP_ID)}";a.async=!0;var b=document.getElementsByTagName("script")[0];b.parentNode.insertBefore(a,b)}}();
function openChurnkey(){
  window.churnkey.init("show", Object.assign(${JSON.stringify(config)}, {
    onCancel: function(){ console.log("churnkey: canceled"); },
    onPause: function(){ console.log("churnkey: paused"); },
    onDiscount: function(){ console.log("churnkey: discount accepted"); },
    onClose: function(){ location.reload(); }
  }));
}
</script>`;
}

app.get(
  "/account",
  requireCustomer(async (req, res, customer) => {
    const subs = await stripe.subscriptions.list({ customer: customer.id, status: "all", limit: 20 });
    const live = subs.data.find((s) => !["canceled", "incomplete_expired"].includes(s.status));
    const ck = Boolean(CHURNKEY_APP_ID && CHURNKEY_API_KEY);

    const subCards = subs.data.length
      ? subs.data
          .map((s) => {
            const item = s.items.data[0];
            const price = item.price;
            const periodEnd = item.current_period_end ?? s.current_period_end;
            const closed = ["canceled", "incomplete_expired"].includes(s.status);
            const otherPlans = PLANS.filter((p) => setup()?.prices?.[p.key] && setup().prices[p.key] !== price.id);
            const status = s.pause_collection ? "paused" : s.status;
            return `<div class="card">
            <div><b>${esc(price.nickname || price.id)}</b> · ${money(price.unit_amount, price.currency)} / ${esc(price.recurring?.interval)}
            <span class="pill ${esc(status)}">${esc(status)}</span>
            ${s.cancel_at_period_end || s.cancel_at ? `<span class="pill canceled">cancels ${date(s.cancel_at)}</span>` : ""}</div>
            <div class="muted">Subscription <code>${esc(s.id)}</code> · started ${date(s.start_date)} ·
            ${closed ? `ended ${date(s.ended_at)}` : `current period ends ${date(periodEnd)}`}
            ${s.discounts?.length ? " · discount applied" : ""}
            ${s.cancellation_details?.reason ? ` · reason: ${esc(s.cancellation_details.reason)}` : ""}
            ${s.cancellation_details?.feedback ? ` · feedback: ${esc(s.cancellation_details.feedback)}` : ""}</div>
            ${
              closed
                ? ""
                : `<div class="row">
              ${ck ? `<button class="primary" onclick="openChurnkey()">Cancel subscription (Churnkey)</button>` : ""}
              ${
                s.cancel_at_period_end || s.cancel_at
                  ? `<form method="post" action="/subscription/${s.id}/resume"><button>Keep subscription</button></form>`
                  : `<form method="post" action="/subscription/${s.id}/cancel"><button class="danger">Cancel at period end</button></form>`
              }
              <form method="post" action="/subscription/${s.id}/cancel-now" onsubmit="return confirm('Cancel immediately?')"><button class="danger">Cancel now</button></form>
              ${
                s.pause_collection
                  ? `<form method="post" action="/subscription/${s.id}/unpause"><button>Resume payments</button></form>`
                  : `<form method="post" action="/subscription/${s.id}/pause"><button>Pause payments</button></form>`
              }
              ${otherPlans
                .map(
                  (p) =>
                    `<form method="post" action="/subscription/${s.id}/switch"><input type="hidden" name="plan" value="${p.key}"><button>Switch to ${esc(p.name)}</button></form>`
                )
                .join("")}
            </div>`
            }</div>`;
          })
          .join("")
      : `<div class="card">No subscriptions yet. <a class="btn primary" href="/pricing">See plans</a></div>`;

    const events = fs.existsSync(EVENTS_FILE)
      ? fs
          .readFileSync(EVENTS_FILE, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
          .filter((e) => e.customer === customer.id)
          .slice(-25)
          .reverse()
      : [];
    const eventRows = events.length
      ? `<table><tr><th>When</th><th>Event</th><th>Object</th><th>Status</th></tr>${events
          .map(
            (e) =>
              `<tr><td>${new Date(e.created * 1000).toLocaleString()}</td><td>${esc(e.type)}</td><td><code>${esc(e.object)}</code></td><td>${esc(
                [e.status, e.cancel_at_period_end ? "cancel_at_period_end" : "", e.cancellation_reason, e.cancellation_feedback].filter(Boolean).join(" · ")
              )}</td></tr>`
          )
          .join("")}</table>`
      : `<p class="muted">No webhook events yet. Run <code>npm run webhooks</code> (Stripe CLI) to receive them.</p>`;

    res.send(
      page(
        "Account",
        `${notice(req)}<h2>Account</h2>
        <div class="card"><div>Customer <code>${esc(customer.id)}</code> · ${esc(customer.email)}</div>
        <div class="row"><a class="btn" href="/pricing">${live ? "Add another plan" : "Subscribe"}</a>
        <form method="post" action="/portal"><button>Manage billing (Stripe portal)</button></form>
        <a class="btn" target="_blank" href="https://dashboard.stripe.com/test/customers/${esc(customer.id)}">Open in Stripe dashboard</a></div>
        ${ck ? "" : `<p class="muted">Churnkey is not configured: set <code>CHURNKEY_APP_ID</code> and <code>CHURNKEY_API_KEY</code> in <code>.env</code> to show its cancel flow.</p>`}</div>
        <h3>Subscriptions</h3>${subCards}
        <h3>Webhook events</h3><div class="card">${eventRows}</div>
        ${ck ? churnkeyScript(customer, live) : ""}`,
        { customer }
      )
    );
  })
);

// ---------- Subscription actions (the app's own cancel flow, no Churnkey) ----------
const back = (res, msg) => res.redirect(`/account?msg=${encodeURIComponent(msg)}`);

app.post(
  "/subscription/:id/cancel",
  requireCustomer(async (req, res, customer) => {
    await ownSubscription(customer, req.params.id);
    await stripe.subscriptions.update(req.params.id, { cancel_at_period_end: true });
    back(res, "Your subscription will end at the end of the current period.");
  })
);

app.post(
  "/subscription/:id/resume",
  requireCustomer(async (req, res, customer) => {
    const sub = await ownSubscription(customer, req.params.id);
    // Stripe accepts only one of the two in a call; the portal may set either.
    await stripe.subscriptions.update(sub.id, sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: "" });
    back(res, "Your subscription will continue.");
  })
);

app.post(
  "/subscription/:id/cancel-now",
  requireCustomer(async (req, res, customer) => {
    await ownSubscription(customer, req.params.id);
    await stripe.subscriptions.cancel(req.params.id);
    back(res, "Subscription canceled immediately.");
  })
);

app.post(
  "/subscription/:id/pause",
  requireCustomer(async (req, res, customer) => {
    await ownSubscription(customer, req.params.id);
    await stripe.subscriptions.update(req.params.id, { pause_collection: { behavior: "void" } });
    back(res, "Payments paused.");
  })
);

app.post(
  "/subscription/:id/unpause",
  requireCustomer(async (req, res, customer) => {
    await ownSubscription(customer, req.params.id);
    await stripe.subscriptions.update(req.params.id, { pause_collection: "" });
    back(res, "Payments resumed.");
  })
);

app.post(
  "/subscription/:id/switch",
  requireCustomer(async (req, res, customer) => {
    const sub = await ownSubscription(customer, req.params.id);
    const price = setup()?.prices?.[req.body.plan];
    if (!price) return back(res, "Unknown plan.");
    await stripe.subscriptions.update(sub.id, {
      items: [{ id: sub.items.data[0].id, price }],
      proration_behavior: "create_prorations",
    });
    back(res, "Plan changed.");
  })
);

app.post(
  "/portal",
  requireCustomer(async (req, res, customer) => {
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.id,
      return_url: `${APP_URL}/account`,
      configuration: setup()?.portalConfigurationId,
    });
    res.redirect(303, session.url);
  })
);

app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).send(page("Error", `<div class="card"><h2>Something failed</h2><p>${esc(err.message)}</p><a href="/account">Back</a></div>`));
});

app.listen(PORT, () => {
  console.log(`Subscription Test App on ${APP_URL}`);
  if (!setup()) console.log("No Stripe catalogue yet: run `npm run stripe:setup`.");
  if (!STRIPE_WEBHOOK_SECRET) console.log("STRIPE_WEBHOOK_SECRET not set: webhook signatures are not verified.");
});
