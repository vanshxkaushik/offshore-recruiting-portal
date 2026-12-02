"use client";

import { useActionState, useRef, useEffect, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import type { InvitationCommand, ManagementCommand } from "../../lib/management";
import { managePortal } from "./actions";

export function ManageForm({ kind, label, trigger, children }: { kind: ManagementCommand["kind"] | InvitationCommand["kind"]; label: string; trigger?: string; children: ReactNode }) {
  const [state, action, pending] = useActionState(managePortal, { message: "", error: false });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.message && !state.error) form.current?.reset(); }, [state]);

  return <details className="manage-details">
    <summary className="button secondary">{trigger ? <Pencil size={16} /> : <Plus size={17} />}{trigger ?? label}</summary>
    <form className="auth-form manage-form" action={action} ref={form}>
      <input type="hidden" name="kind" value={kind} />
      {children}
      {state.message && <p className={state.error ? "form-alert" : "form-success"} role={state.error ? "alert" : "status"}>{state.message}</p>}
      <button className="button primary" type="submit" disabled={pending}>{pending ? "Saving…" : label}</button>
    </form>
  </details>;
}
