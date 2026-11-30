"use server";

import { redirect } from "next/navigation";
import { checkEmailPath, rememberPendingEmail, verificationAuth, verifyEmailPath } from "../../lib/email-verification";
import { emailFrom } from "../../lib/form-input";
import { PortalError } from "../../lib/portal-errors";
import { authSiteSettings } from "../../lib/supabase-config";

export async function resendVerification(_previous: { error: string }, form: FormData) {
  const settings = authSiteSettings();
  if (!settings) redirect("/sign-in");

  let email: string;
  try {
    email = emailFrom(form);
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    throw error;
  }

  const auth = verificationAuth(settings);
  const { error } = await auth.resend({ type: "signup", email, options: { emailRedirectTo: `${settings.origin}${verifyEmailPath}` } });
  if (error && (!error.status || error.status >= 500)) console.error("Shortlist verification resend failed", error.code ?? error.name);
  await rememberPendingEmail(email, settings.secure);
  redirect(`${checkEmailPath}?resent=1`);
}
