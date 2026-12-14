"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export type ChurnkeyConfig = {
  appId: string;
  customerId: string;
  subscriptionId?: string;
  authHash: string;
};

type ChurnkeyGlobal = { created?: boolean; init?: (action: "show", options: Record<string, unknown>) => void };
declare global {
  interface Window {
    churnkey?: ChurnkeyGlobal;
  }
}

/** Opens Churnkey's cancel flow (test mode). The server signed `authHash`. */
export function ChurnkeyCancelButton({ config }: { config: ChurnkeyConfig }) {
  const router = useRouter();

  useEffect(() => {
    // Churnkey's loader snippet: add their script once.
    if (window.churnkey?.created) return;
    window.churnkey = { created: true };
    const script = document.createElement("script");
    script.src = `https://assets.churnkey.co/js/app.js?appId=${encodeURIComponent(config.appId)}`;
    script.async = true;
    document.head.appendChild(script);
  }, [config.appId]);

  function open() {
    if (!window.churnkey?.init) {
      alert("Churnkey has not loaded yet. Try again in a moment.");
      return;
    }
    window.churnkey.init("show", {
      ...config,
      mode: "test",
      provider: "stripe",
      record: true,
      onCancel: () => console.log("churnkey: canceled"),
      onPause: () => console.log("churnkey: paused"),
      onDiscount: () => console.log("churnkey: discount accepted"),
      onClose: () => router.refresh(),
    });
  }

  return (
    <button type="button" className="primary" onClick={open}>
      Cancel subscription (Churnkey)
    </button>
  );
}

/** A submit button that asks first. */
export function ConfirmButton({ message, children, className }: { message: string; children: React.ReactNode; className?: string }) {
  return (
    <button className={className} onClick={(e) => !confirm(message) && e.preventDefault()}>
      {children}
    </button>
  );
}
