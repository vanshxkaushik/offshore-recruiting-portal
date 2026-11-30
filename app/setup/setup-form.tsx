"use client";

import { useActionState } from "react";
import { setUpAdministrator } from "./actions";

export function SetupForm() {
  const [state, action, pending] = useActionState(setUpAdministrator, { error: "" });
  return <form className="auth-form" action={action}>
    <div><label htmlFor="admin-name">Your name</label><input id="admin-name" name="name" autoComplete="name" required maxLength={100} /></div>
    <div><label htmlFor="admin-email">Email address</label><input id="admin-email" name="email" type="email" autoComplete="username" required maxLength={254} /></div>
    <div><label htmlFor="admin-password">Password</label><input id="admin-password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} aria-describedby="password-rule" /><span id="password-rule" className="field-help">Use at least 12 characters.</span></div>
    {state.error && <p className="form-alert" role="alert">{state.error}</p>}
    <button className="button primary" type="submit" disabled={pending}>{pending ? "Creating account…" : "Create administrator"}</button>
  </form>;
}
