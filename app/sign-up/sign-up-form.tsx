"use client";

import { useActionState } from "react";
import { signUp } from "./actions";

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUp, { error: "" }, "/sign-up");

  return (
    <form className="auth-form" action={action}>
      <div>
        <label htmlFor="name">Your name</label>
        <input id="name" name="name" autoComplete="name" required maxLength={100} />
      </div>
      <div>
        <label htmlFor="email">Email address</label>
        <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} />
      </div>
      <div>
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} aria-describedby="signup-password-rule" />
        <span id="signup-password-rule" className="field-help">Use at least 12 characters.</span>
      </div>
      {state.error && <p className="form-alert" role="alert">{state.error}</p>}
      <button className="button primary" type="submit" disabled={pending}>{pending ? "Creating account…" : "Create account"}</button>
    </form>
  );
}
