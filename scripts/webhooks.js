// Forwards Stripe sandbox events to the local app with the Stripe CLI, using the key in .env.
const { spawn } = require("node:child_process");
const port = process.env.PORT || 4242;
const child = spawn(
  "stripe",
  ["listen", "--all-snapshot", "--forward-to", `localhost:${port}/webhook`],
  // The key goes through the environment, not argv, so it stays out of the process list.
  { stdio: "inherit", env: { ...process.env, STRIPE_API_KEY: process.env.STRIPE_SECRET_KEY } }
);
child.on("error", () => console.error("Stripe CLI not found: install it from https://docs.stripe.com/stripe-cli"));
child.on("exit", (code) => process.exit(code ?? 0));
