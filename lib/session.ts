import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type Stripe from "stripe";
import { stripe } from "./stripe";

// A test app: the "session" is just the Stripe customer id in a cookie.
export const COOKIE = "customer_id";

export async function currentCustomer(): Promise<Stripe.Customer | null> {
  const id = (await cookies()).get(COOKIE)?.value;
  if (!id) return null;
  // The Stripe SDK reads the clock (Date.now) per request: tell Next this is request-time IO.
  await io();
  try {
    const customer = await stripe.customers.retrieve(id);
    return customer.deleted ? null : customer;
  } catch {
    return null;
  }
}

export async function requireCustomer(): Promise<Stripe.Customer> {
  const customer = await currentCustomer();
  if (!customer) redirect("/");
  return customer;
}
