"use client";

import { useActionState } from "react";
import { requestPasswordReset, updatePassword } from "./actions";

export function RequestResetForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, { error: "" }, "/reset-password");

  return (
    <form className="auth-form" action={action}>
      <div>
        <label htmlFor="email">Email address</label>
        <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} />
      </div>
      {state.error && <p className="form-alert" role="alert">{state.error}</p>}
      <button className="button primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
    </form>
  );
}

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, { error: "" }, "/reset-password/update");

  return (
    <form className="auth-form" action={action}>
      <div>
        <label htmlFor="password">New password</label>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} />
      </div>
      <div>
        <label htmlFor="confirm-password">Confirm new password</label>
        <input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={200} />
      </div>
      {state.error && <p className="form-alert" role="alert">{state.error}</p>}
      <button className="button primary" type="submit" disabled={pending}>{pending ? "Updating…" : "Update password"}</button>
    </form>
  );
}
