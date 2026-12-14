"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CancelFlow, type CancelFlowProps } from "@churnkey/react";
import "@churnkey/react/styles.css";
import {
  applyDiscount,
  cancelSubscription,
  pauseSubscription,
  startChurnkeySession,
  type ChurnkeySession,
} from "./actions";

// Coupon created by `npm run stripe:setup`, offered in local mode.
const LOCAL_COUPON_ID = "save20_3m";

// Local mode only: the flow Churnkey would otherwise serve from its dashboard.
const LOCAL_STEPS: CancelFlowProps["steps"] = [
  {
    type: "survey",
    title: "Why are you leaving?",
    reasons: [
      {
        id: "too_expensive",
        label: "Too expensive",
        offer: { type: "discount", couponId: LOCAL_COUPON_ID, percentOff: 20, duration: "repeating", durationInMonths: 3 },
      },
      { id: "not_using", label: "Not using it enough", offer: { type: "pause", months: 2 } },
      { id: "missing_features", label: "Missing features" },
      { id: "switching", label: "Switching to another product" },
    ],
  },
  { type: "feedback", title: "Anything else we should know?" },
  { type: "confirm" },
];

/** "Cancel subscription" with the Churnkey React SDK. */
export function ChurnkeyCancel({ subscriptionId, tokenMode }: { subscriptionId: string; tokenMode: boolean }) {
  const router = useRouter();
  const [session, setSession] = useState<ChurnkeySession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    setError(null);
    startTransition(async () => {
      try {
        setSession(await startChurnkeySession(subscriptionId));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    });
  }

  function close() {
    setSession(null);
    router.refresh(); // show what the flow changed
  }

  const log = (what: string) => (offer?: unknown) => console.log(`churnkey: ${what}`, offer ?? "");

  return (
    <>
      <button type="button" className="primary" onClick={open} disabled={pending}>
        {pending ? "Opening…" : `Cancel subscription (Churnkey SDK${tokenMode ? "" : ", local"})`}
      </button>
      {error && <span className="muted">Churnkey: {error}</span>}

      {session?.kind === "token" && (
        // Token mode: Churnkey serves the dashboard flow and runs the Stripe actions itself.
        // No handle* callbacks on purpose: defining one would take the action back from Churnkey.
        <CancelFlow
          appId={session.appId}
          session={session.token}
          customer={session.customer}
          subscriptions={session.subscriptions}
          onAccept={log("offer accepted")}
          onCancel={log("canceled")}
          onClose={close}
        />
      )}

      {session?.kind === "local" && (
        // Local mode: steps above, and our server actions change the subscription.
        <CancelFlow
          customer={session.customer}
          subscriptions={session.subscriptions}
          mode="test"
          steps={LOCAL_STEPS}
          cancelAtPeriodEnd
          handleDiscount={async (offer) => {
            if ("couponId" in offer && offer.couponId) await applyDiscount(subscriptionId, offer.couponId);
          }}
          handlePause={async (offer) => {
            // The customer's pick is on result; months is what was on offer.
            const months = Number(offer.result?.months ?? ("months" in offer ? offer.months : 1));
            await pauseSubscription(subscriptionId, months);
          }}
          handleCancel={async () => {
            await cancelSubscription(subscriptionId);
          }}
          onAccept={log("offer accepted")}
          onCancel={log("canceled")}
          onClose={close}
        />
      )}
    </>
  );
}
