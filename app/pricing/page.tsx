import { Suspense } from "react";
import { checkout } from "../actions";
import { Notice } from "../notice";
import { requireCustomer } from "@/lib/session";
import { PLANS, getCatalog } from "@/lib/stripe";

async function Plans() {
  await requireCustomer();
  const { prices } = await getCatalog();
  if (PLANS.some((p) => !prices[p.key])) {
    return (
      <div className="card">
        Run <code>npm run stripe:setup</code> first.
      </div>
    );
  }
  return (
    <div className="plans">
      {PLANS.map((p) => (
        <div className="card" key={p.key}>
          <h3>{p.name}</h3>
          <p>
            <b>{p.price}</b>
          </p>
          <p className="muted">{p.blurb}</p>
          <form action={checkout}>
            <input type="hidden" name="plan" value={p.key} />
            <button className="primary">Subscribe</button>
          </form>
        </div>
      ))}
    </div>
  );
}

export default function PricingPage(props: PageProps<"/pricing">) {
  return (
    <>
      <Suspense>
        <Notice searchParams={props.searchParams} />
      </Suspense>
      <h2>Choose a plan</h2>
      <Suspense fallback={<p className="muted">Loading plans…</p>}>
        <Plans />
      </Suspense>
      <p className="muted">
        Test card: <code>4242 4242 4242 4242</code>, any future date, any CVC. Fails on renewal:{" "}
        <code>4000 0000 0000 0341</code>.
      </p>
    </>
  );
}
