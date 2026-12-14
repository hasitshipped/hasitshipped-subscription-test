import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { logout } from "./actions";
import { currentCustomer } from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "Subscription Test App",
  description: "A Stripe sandbox subscription app for testing cancel flows and win-back.",
};

async function SignedIn() {
  const customer = await currentCustomer();
  if (!customer) return null;
  return (
    <>
      <Link href="/pricing">Plans</Link>
      <Link href="/account">Account</Link>
      <span className="muted">{customer.email}</span>
      <form action={logout}>
        <button>Sign out</button>
      </form>
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header>
          <Link className="brand" href="/">
            Subscription Test App <span className="pill">Stripe sandbox</span>
          </Link>
          <Suspense>
            <SignedIn />
          </Suspense>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
