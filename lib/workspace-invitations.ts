import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { PortalError } from "./portal-errors";
import type { AuthSiteSettings } from "./supabase-config";

const invitationSession = "shortlist-invitation";
export const invalidInvitationMessage = "This invitation has expired or is no longer available. Ask your administrator for a new link.";

export function invitationPath(id: string) {
  return `/accept-invitation/${id}`;
}

export function isInvitationId(id: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
}

export async function invitationClient(settings: AuthSiteSettings, id: string) {
  const jar = await cookies();
  const options = { path: invitationPath(id), httpOnly: true, sameSite: "lax" as const, secure: settings.secure };
  const isSessionCookie = (name: string) => name === invitationSession || name.startsWith(`${invitationSession}.`);
  const client = createServerClient(settings.url, settings.key, {
    cookieOptions: { name: invitationSession, ...options },
    cookies: {
      getAll: () => jar.getAll().filter(({ name }) => isSessionCookie(name)),
      setAll: (changes) => {
        try {
          for (const { name, value, options: change } of changes) {
            jar.set(name, value, { ...change, maxAge: change.maxAge === 0 ? 0 : 15 * 60 });
          }
        } catch { /* Server components can read cookies. Only actions write them. */ }
      },
    },
  });
  return {
    auth: client.auth,
    async details() {
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (!user?.email_confirmed_at) {
        if (authError?.status && authError.status >= 500) throw new PortalError(503, "The invitation could not be checked. Try again shortly.");
        return null;
      }
      const { data, error } = await client.rpc("shortlist_invitation_details", { p_id: id })
        .maybeSingle<{ workspace: string; role: string; needs_password: boolean }>();
      if (error) throw new PortalError(503, "The invitation could not be checked. Try again shortly.");
      return data;
    },
    accept: () => client.rpc("accept_shortlist_invitation", { p_id: id }),
    clear() {
      for (const { name } of jar.getAll()) {
        if (isSessionCookie(name)) jar.set(name, "", { ...options, maxAge: 0 });
      }
    },
  };
}
