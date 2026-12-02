"use client";

import { useActionState } from "react";
import { acceptInvitation, verifyInvitation } from "./actions";

export function VerifyInvitationForm({ id, type, tokenHash }: { id: string; type: string; tokenHash: string }) {
  const [state, action, pending] = useActionState(verifyInvitation.bind(null, id, type, tokenHash), { error: "" });
  return <form className="auth-form" action={action}>
    {state.error && <p className="form-alert" role="alert">{state.error}</p>}
    <button className="button primary" type="submit" disabled={pending}>{pending ? "Checking link…" : "Continue"}</button>
  </form>;
}

export function AcceptInvitationForm({ id, needsPassword }: { id: string; needsPassword: boolean }) {
  const [state, action, pending] = useActionState(acceptInvitation.bind(null, id), { error: "" });
  return <form className="auth-form" action={action}>
    {needsPassword && <>
      <div><label htmlFor="invite-password">Password</label><input id="invite-password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} aria-describedby="invite-password-rule" /><span id="invite-password-rule" className="field-help">Use at least 12 characters.</span></div>
      <div><label htmlFor="invite-confirm-password">Confirm password</label><input id="invite-confirm-password" name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></div>
    </>}
    {state.error && <p className="form-alert" role="alert">{state.error}</p>}
    <button className="button primary" type="submit" disabled={pending}>{pending ? "Accepting…" : "Accept invitation"}</button>
  </form>;
}
