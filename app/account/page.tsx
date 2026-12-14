import crypto from "node:crypto";
import { Suspense } from "react";
import Link from "next/link";
import type Stripe from "stripe";
import {
  cancelAtPeriodEnd,
  cancelNow,
  keepSubscription,
  openPortal,
  pausePayments,
  resumePayments,
  switchPlan,
} from "../actions";
import { Notice } from "../notice";
import { ChurnkeyCancelButton, ConfirmButton, type ChurnkeyConfig } from "./client-buttons";
import { requireCustomer } from "@/lib/session";
import { PLANS, readEvents, readSetup, stripe } from "@/lib/stripe";

const date = (unix?: number | null) => (unix ? new Date(unix * 1000).toISOString().slice(0, 10) : "—");
const money = (cents: number | null, currency: string) => `${((cents ?? 0) / 100).toFixed(2)} ${currency.toUpperCase()}`;
const isClosed = (s: Stripe.Subscription) => s.status === "canceled" || s.status === "incomplete_expired";

function churnkeyConfig(customerId: string, subscriptionId?: string): ChurnkeyConfig | null {
  const appId = process.env.CHURNKEY_APP_ID;
  const apiKey = process.env.CHURNKEY_API_KEY;
  if (!appId || !apiKey) return null;
  // Churnkey verifies the customer with an HMAC-SHA256 of the customer id, keyed by the API key.
  const authHash = crypto.createHmac("sha256", apiKey).update(customerId).digest("hex");
  return { appId, customerId, subscriptionId, authHash };
}

function SubscriptionCard({ sub, churnkey }: { sub: Stripe.Subscription; churnkey: ChurnkeyConfig | null }) {
  const item = sub.items.data[0];
  const price = item.price;
  const closed = isClosed(sub);
  const ending = sub.cancel_at_period_end || Boolean(sub.cancel_at);
  const prices = readSetup()?.prices;
  const otherPlans = PLANS.filter((p) => prices?.[p.key] && prices[p.key] !== price.id);
  const status = sub.pause_collection ? "paused" : sub.status;
  const hidden = <input type="hidden" name="subscription" value={sub.id} />;

  return (
    <div className="card">
      <div>
        <b>{price.nickname || price.id}</b> · {money(price.unit_amount, price.currency)} / {price.recurring?.interval}
        <span className={`pill ${status}`}>{status}</span>
        {ending && <span className="pill ending">cancels {date(sub.cancel_at)}</span>}
      </div>
      <div className="muted">
        Subscription <code>{sub.id}</code> · started {date(sub.start_date)} ·{" "}
        {closed ? `ended ${date(sub.ended_at)}` : `current period ends ${date(item.current_period_end)}`}
        {sub.discounts?.length ? " · discount applied" : ""}
        {sub.cancellation_details?.reason ? ` · reason: ${sub.cancellation_details.reason}` : ""}
        {sub.cancellation_details?.feedback ? ` · feedback: ${sub.cancellation_details.feedback}` : ""}
      </div>
      {!closed && (
        <div className="row">
          {churnkey && <ChurnkeyCancelButton config={{ ...churnkey, subscriptionId: sub.id }} />}
          {ending ? (
            <form action={keepSubscription}>
              {hidden}
              <button>Keep subscription</button>
            </form>
          ) : (
            <form action={cancelAtPeriodEnd}>
              {hidden}
              <button className="danger">Cancel at period end</button>
            </form>
          )}
          <form action={cancelNow}>
            {hidden}
            <ConfirmButton className="danger" message="Cancel immediately?">
              Cancel now
            </ConfirmButton>
          </form>
          {sub.pause_collection ? (
            <form action={resumePayments}>
              {hidden}
              <button>Resume payments</button>
            </form>
          ) : (
            <form action={pausePayments}>
              {hidden}
              <button>Pause payments</button>
            </form>
          )}
          {otherPlans.map((p) => (
            <form action={switchPlan} key={p.key}>
              {hidden}
              <input type="hidden" name="plan" value={p.key} />
              <button>Switch to {p.name}</button>
            </form>
          ))}
        </div>
      )}
    </div>
  );
}

async function Account() {
  const customer = await requireCustomer();
  const subs = await stripe.subscriptions.list({ customer: customer.id, status: "all", limit: 20 });
  const live = subs.data.find((s) => !isClosed(s));
  const churnkey = churnkeyConfig(customer.id, live?.id);
  const events = readEvents(customer.id);

  return (
    <>
      <div className="card">
        <div>
          Customer <code>{customer.id}</code> · {customer.email}
        </div>
        <div className="row">
          <Link className="btn" href="/pricing">
            {live ? "Add another plan" : "Subscribe"}
          </Link>
          <form action={openPortal}>
            <button>Manage billing (Stripe portal)</button>
          </form>
          <a className="btn" target="_blank" href={`https://dashboard.stripe.com/test/customers/${customer.id}`}>
            Open in Stripe dashboard
          </a>
        </div>
        {!churnkey && (
          <p className="muted">
            Churnkey is not configured: set <code>CHURNKEY_APP_ID</code> and <code>CHURNKEY_API_KEY</code> in{" "}
            <code>.env</code> to show its cancel flow.
          </p>
        )}
      </div>

      <h3>Subscriptions</h3>
      {subs.data.length ? (
        subs.data.map((s) => <SubscriptionCard key={s.id} sub={s} churnkey={churnkey} />)
      ) : (
        <div className="card">
          No subscriptions yet.{" "}
          <Link className="btn primary" href="/pricing">
            See plans
          </Link>
        </div>
      )}

      <h3>Webhook events</h3>
      <div className="card">
        {events.length ? (
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Event</th>
                <th>Object</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td>{new Date(e.created * 1000).toLocaleString()}</td>
                  <td>{e.type}</td>
                  <td>
                    <code>{e.object}</code>
                  </td>
                  <td>
                    {[e.status, e.cancel_at_period_end && "cancel_at_period_end", e.cancellation_reason, e.cancellation_feedback]
                      .filter(Boolean)
                      .join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">
            No webhook events yet. Run <code>npm run webhooks</code> (Stripe CLI) to receive them.
          </p>
        )}
      </div>
    </>
  );
}

export default function AccountPage(props: PageProps<"/account">) {
  return (
    <>
      <Suspense>
        <Notice searchParams={props.searchParams} />
      </Suspense>
      <h2>Account</h2>
      <Suspense fallback={<p className="muted">Loading your account…</p>}>
        <Account />
      </Suspense>
    </>
  );
}
