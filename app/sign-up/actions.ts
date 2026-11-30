"use server";

import { redirect } from "next/navigation";
import { checkEmailPath, confirmedSignupEnabled, rememberPendingEmail, verificationAuth, verifyEmailPath } from "../../lib/email-verification";
import { credentialsFrom } from "../../lib/form-input";
import { PortalError } from "../../lib/portal-errors";
import { authSiteSettings } from "../../lib/supabase-config";

export async function signUp(_previous: { error: string }, form: FormData) {
  const unavailable = { error: "Sign-up is unavailable. Try again shortly or contact your portal administrator." };
  const settings = authSiteSettings();
  if (!settings) return unavailable;

  let email: string;
  try {
    const credentials = credentialsFrom(form);
    email = credentials.email;
    if (!await confirmedSignupEnabled(settings)) return unavailable;

    const auth = verificationAuth(settings);
    const { data, error } = await auth.signUp({
      email,
      password: credentials.password,
      options: { data: { full_name: credentials.name }, emailRedirectTo: `${settings.origin}${verifyEmailPath}` },
    });
    if (data.session) {
      await auth.signOut({ scope: "local" });
      return unavailable;
    }
    if (error?.code === "weak_password") return { error: "Choose a stronger password and try again." };
    if (error?.status === 429) return { error: "Too many requests. Wait a moment and try signing up again." };
    if (error && error.code !== "user_already_exists" && error.code !== "email_exists") return unavailable;
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    console.error("Shortlist sign-up failed");
    return unavailable;
  }
  await rememberPendingEmail(email, settings.secure);
  redirect(checkEmailPath);
}
