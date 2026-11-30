import { cookies } from "next/headers";
import type { Command } from "../app/workflow";
import { changeHostedManagement, changeHostedWorkspace, hostedClient, hostedIsAdmin, hostedManagementData, hostedWorkspace } from "./hosted-store";
import { changeLocalManagement, changeLocalWorkspace, endLocalSession, localCookie, localIsAdmin, localManagementData, localUser, localWorkspace, sessionSeconds, startLocalSession } from "./local-store";
import type { ManagementCommand } from "./management";
import { PortalError } from "./portal-errors";
import { localStoreEnabled, supabaseSettings } from "./supabase-config";

export async function authenticate(email: string, password: string) {
  if (!localStoreEnabled()) {
    const db = await hostedClient();
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error?.code === "email_not_confirmed") return "unverified";
    if (error) return "invalid";
    if (!data.user?.email_confirmed_at) {
      await db.auth.signOut({ scope: "local" });
      return "unverified";
    }
    return "signed-in";
  }

  const token = startLocalSession(email, password);
  if (!token) return "invalid";
  const jar = await cookies();
  endLocalSession(jar.get(localCookie)?.value);
  jar.set(localCookie, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: sessionSeconds });
  return "signed-in";
}

export async function signOutSession() {
  if (!localStoreEnabled()) {
    const db = await hostedClient();
    await db.auth.signOut({ scope: "local" });
    return;
  }
  const jar = await cookies();
  endLocalSession(jar.get(localCookie)?.value);
  jar.delete(localCookie);
}

export async function getSession() {
  if (!localStoreEnabled()) {
    if (!supabaseSettings()) return null;
    const db = await hostedClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user?.email_confirmed_at) return null;
    return {
      isAdmin: () => hostedIsAdmin(db, user),
      management: () => hostedManagementData(db, user),
      manage: (command: ManagementCommand) => changeHostedManagement(db, user, command),
      read: (jobId?: string) => hostedWorkspace(db, user, jobId),
      change: (jobId: string, command: Command) => changeHostedWorkspace(db, user, jobId, command),
    };
  }
  const user = localUser((await cookies()).get(localCookie)?.value);
  if (!user) return null;
  return {
    isAdmin: async () => localIsAdmin(user),
    management: async () => localManagementData(user),
    manage: async (command: ManagementCommand) => changeLocalManagement(user, command),
    read: async (jobId?: string) => localWorkspace(user, jobId),
    change: async (jobId: string, command: Command) => changeLocalWorkspace(user, jobId, command),
  };
}

export async function requireSession() {
  const session = await getSession();
  if (!session) throw new PortalError(401, "Sign in to continue.");
  return session;
}
