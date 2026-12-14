import { Suspense } from "react";
import { redirect } from "next/navigation";
import { login } from "./actions";
import { Notice } from "./notice";
import { currentCustomer } from "@/lib/session";

async function RedirectIfSignedIn() {
  if (await currentCustomer()) redirect("/account");
  return null;
}

export default function SignInPage(props: PageProps<"/">) {
  return (
    <>
      <Suspense>
        <RedirectIfSignedIn />
        <Notice searchParams={props.searchParams} />
      </Suspense>
      <div className="card">
        <h2>Sign in</h2>
        <p className="muted">
          No password: any email signs in. The app finds the Stripe customer with this email in the sandbox, or
          creates one.
        </p>
        <form action={login}>
          <input type="email" name="email" required placeholder="you@example.com" />{" "}
          <button className="primary">Continue</button>
        </form>
      </div>
    </>
  );
}
