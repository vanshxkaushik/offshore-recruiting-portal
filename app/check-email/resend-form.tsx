"use client";

import { useActionState } from "react";
import { resendVerification } from "./actions";

export function ResendForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(resendVerification, { error: "" }, "/check-email");

  return (
    <form className="auth-form" action={action}>
      <div>
        <label htmlFor="email">Email address</label>
        <input id="email" name="email" type="email" autoComplete="username" defaultValue={email} required maxLength={254} />
      </div>
      {state.error && <p className="form-alert" role="alert">{state.error}</p>}
      <button className="button primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Resend verification email"}</button>
    </form>
  );
}
