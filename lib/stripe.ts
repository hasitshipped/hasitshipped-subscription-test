import "server-only";
import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key?.startsWith("sk_test_")) {
  throw new Error("STRIPE_SECRET_KEY must be a sandbox/test key (sk_test_...). Copy .env.example to .env.");
}

export const stripe = new Stripe(key);

export const APP_URL = process.env.APP_URL || "http://localhost:4242";

export const PLANS = [
  { key: "basic_monthly", name: "Basic", price: "$9 / month", blurb: "For trying things out." },
  { key: "pro_monthly", name: "Pro", price: "$29 / month", blurb: "Everything, billed monthly." },
  { key: "pro_yearly", name: "Pro (yearly)", price: "$290 / year", blurb: "Everything, two months free." },
] as const;

export type PlanKey = (typeof PLANS)[number]["key"];

const DATA_DIR = path.join(process.cwd(), "data");
const SETUP_FILE = path.join(DATA_DIR, "stripe-setup.json");
export const EVENTS_FILE = path.join(DATA_DIR, "events.jsonl");

type Setup = { prices: Record<PlanKey, string>; portalConfigurationId?: string };

/** The ids `npm run stripe:setup` saved, or null before it has run. */
export function readSetup(): Setup | null {
  if (!fs.existsSync(SETUP_FILE)) return null;
  return JSON.parse(fs.readFileSync(SETUP_FILE, "utf8"));
}

export type LoggedEvent = {
  id: string;
  type: string;
  created: number;
  customer: string | null;
  object: string;
  status: string | null;
  cancel_at_period_end: boolean | null;
  cancellation_reason: string | null;
  cancellation_feedback: string | null;
};

export function appendEvent(event: LoggedEvent) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(EVENTS_FILE, JSON.stringify(event) + "\n");
}

export function readEvents(customerId: string, limit = 25): LoggedEvent[] {
  if (!fs.existsSync(EVENTS_FILE)) return [];
  return fs
    .readFileSync(EVENTS_FILE, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LoggedEvent)
    .filter((e) => e.customer === customerId)
    .slice(-limit)
    .reverse();
}
