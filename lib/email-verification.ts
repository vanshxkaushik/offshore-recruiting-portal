import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { AuthSiteSettings } from "./supabase-config";

export const checkEmailPath = "/check-email";
export const verifyEmailPath = "/verify-email";
export const verifiedEmailMessage = "Your email address is verified.";
const pendingEmailCookie = "shortlist-pending-email";

export function verificationAuth(settings: AuthSiteSettings) {
  // Keep the session issued by the email token separate from the portal sign-in.
  return createClient(settings.url, settings.key, {
    auth: { flowType: "pkce", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).auth;
}

export async function confirmedSignupEnabled(settings: AuthSiteSettings) {
  const url = `${settings.url.replace(/\/+$/, "")}/auth/v1/settings`;
  const response = await fetch(url, { cache: "no-store", headers: { apikey: settings.key } });
  if (!response.ok) return false;
  const config = await response.json();
  return config?.external?.email === true && config.disable_signup === false && config.mailer_autoconfirm === false;
}

export async function rememberPendingEmail(email: string, secure: boolean) {
  const jar = await cookies();
  jar.set(pendingEmailCookie, email, { path: checkEmailPath, httpOnly: true, sameSite: "lax", secure, maxAge: 15 * 60 });
}

export async function pendingEmail() {
  return (await cookies()).get(pendingEmailCookie)?.value ?? "";
}
