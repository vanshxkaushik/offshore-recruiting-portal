import { createClient } from "@supabase/supabase-js";
import { authorizedAdminClient, hostedClient } from "./hosted-store";
import type { InvitationCommand, PendingInvitation } from "./management";
import { PortalError } from "./portal-errors";
import { authSiteSettings, type AuthSiteSettings } from "./supabase-config";
import { invitationPath } from "./workspace-invitations";

async function invitationAdmin() {
  const settings = authSiteSettings();
  if (!settings) throw new PortalError(503, "Email invitations require hosted Supabase and a configured portal URL.");
  const db = await hostedClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user?.email_confirmed_at) throw new PortalError(401, "Sign in to continue.");
  return { settings, service: await authorizedAdminClient(db, user) };
}

export async function pendingInvitations(): Promise<PendingInvitation[]> {
  const { service } = await invitationAdmin();
  const { data, error } = await service.from("workspace_invitations").select("id,email,role,expires_at,clients(name)")
    .is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false });
  if (error) throw new PortalError(503, "Invitations could not be loaded. Try again shortly.");
  return (data ?? []).map((row) => ({
    id: row.id, email: row.email, role: row.role, expired: Date.parse(row.expires_at) <= Date.now(),
    company: (row.clients as unknown as { name: string }).name,
  }));
}

type AdminClient = Awaited<ReturnType<typeof authorizedAdminClient>>;

async function deliverInvitation(settings: AuthSiteSettings, service: AdminClient, id: string, email: string) {
  const redirectTo = `${settings.origin}${invitationPath(id)}`;
  const invite = await service.auth.admin.inviteUserByEmail(email, { redirectTo });
  let error = invite.error;
  if (error?.code === "email_exists" || error?.code === "user_already_exists") {
    const client = createClient(settings.url, settings.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    ({ error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } }));
  }
  if (error?.status === 429) throw new PortalError(429, "The email provider limited delivery. Wait and use Resend invitation.");
  if (error) {
    console.error("Shortlist invitation delivery failed", error.code ?? error.name);
    throw new PortalError(503, "The invitation is pending, but email delivery could not be confirmed. Use Resend invitation to try again.");
  }
}

export async function changeInvitation(command: InvitationCommand) {
  const { settings, service } = await invitationAdmin();
  if (command.kind === "invite") {
    const { error } = await service.from("workspace_invitations").insert({
      id: command.id, client_id: command.workspaceId, email: command.email, display_name: command.name, role: command.role,
    });
    if (error?.code === "23505") throw new PortalError(409, "This email already has a pending invitation. Resend or revoke it below.");
    if (error?.code === "23503") throw new PortalError(404, "Choose an existing workspace.");
    if (error) throw new PortalError(503, "The invitation could not be saved. Try again shortly.");
    await deliverInvitation(settings, service, command.id, command.email);
    return;
  }

  const now = new Date();
  const changes = command.kind === "revokeInvitation"
    ? { revoked_at: now.toISOString() }
    : { expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString() };
  const { data, error } = await service.from("workspace_invitations").update(changes).eq("id", command.id)
    .is("accepted_at", null).is("revoked_at", null).select("email").maybeSingle();
  if (error) throw new PortalError(503, "The invitation could not be updated. Try again shortly.");
  if (!data) throw new PortalError(404, "This invitation is no longer pending.");
  if (command.kind === "resendInvitation") await deliverInvitation(settings, service, command.id, data.email);
}
