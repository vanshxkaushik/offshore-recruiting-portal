"use server";

import { redirect } from "next/navigation";
import { passwordFrom } from "../../../lib/form-input";
import { PortalError } from "../../../lib/portal-errors";
import { authSiteSettings } from "../../../lib/supabase-config";
import { invalidInvitationMessage, invitationClient, invitationPath, isInvitationId } from "../../../lib/workspace-invitations";

export async function verifyInvitation(id: string, type: string, tokenHash: string, _state: { error: string }, _form: FormData) {
  const settings = authSiteSettings();
  if (!settings || !isInvitationId(id) || (type !== "invite" && type !== "magiclink") || !/^[a-zA-Z0-9_-]{16,200}$/.test(tokenHash)) {
    return { error: invalidInvitationMessage };
  }
  const invitation = await invitationClient(settings, id);
  const { data, error } = await invitation.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error?.status === 429 || (error?.status && error.status >= 500)) return { error: "The link could not be verified. Try again shortly." };
  if (error || !data.session || !data.user?.email_confirmed_at) return { error: invalidInvitationMessage };
  redirect(invitationPath(id));
}

export async function acceptInvitation(id: string, _state: { error: string }, form: FormData) {
  const settings = authSiteSettings();
  if (!settings || !isInvitationId(id)) return { error: invalidInvitationMessage };
  const invitation = await invitationClient(settings, id);
  try {
    const details = await invitation.details();
    if (!details) return { error: invalidInvitationMessage };
    if (details.needs_password) {
      const password = passwordFrom(form);
      if (password !== form.get("confirmPassword")) return { error: "The passwords do not match." };
      const { error } = await invitation.auth.updateUser({ password });
      if (error?.code === "weak_password") return { error: "Choose a stronger password and try again." };
      if (error) return { error: "Your password could not be saved. Try again shortly." };
    }

    const { error } = await invitation.accept();
    if (error?.code === "P0002") return { error: invalidInvitationMessage };
    if (error?.code === "23505") return { error: "Your account already has a membership in this workspace. Ask your administrator to manage your access." };
    if (error) return { error: "The invitation could not be accepted. Try again shortly." };
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    throw error;
  }

  try {
    await invitation.auth.signOut({ scope: "local" });
  } finally {
    invitation.clear();
  }
  redirect("/sign-in?invitation=accepted");
}
