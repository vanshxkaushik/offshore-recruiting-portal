"use server";

import { redirect } from "next/navigation";
import { emailFrom, passwordFrom } from "../../lib/form-input";
import { recoveryClient, recoveryPath } from "../../lib/password-recovery";
import { PortalError } from "../../lib/portal-errors";
import { authSiteSettings } from "../../lib/supabase-config";

export async function requestPasswordReset(_previous: { error: string }, form: FormData) {
  const settings = authSiteSettings();
  if (!settings) return { error: "Password reset is unavailable. Contact your portal administrator." };

  let email: string;
  try {
    email = emailFrom(form);
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    throw error;
  }

  const { auth } = await recoveryClient(settings, true);
  const { error } = await auth.resetPasswordForEmail(email, { redirectTo: `${settings.origin}${recoveryPath}/confirm` });
  if (error && (!error.status || error.status >= 500)) console.error("Shortlist password reset email failed", error.code ?? error.name);
  redirect(`${recoveryPath}?sent=1`);
}

export async function updatePassword(_previous: { error: string }, form: FormData) {
  const settings = authSiteSettings();
  if (!settings) redirect("/sign-in");

  let password: string;
  try {
    password = passwordFrom(form);
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    throw error;
  }
  if (password !== form.get("confirmPassword")) return { error: "The passwords do not match." };

  const { auth, clearSession } = await recoveryClient(settings);
  const { error } = await auth.updateUser({ password });
  if (error?.status === 401 || error?.code === "session_not_found" || error?.name === "AuthSessionMissingError") {
    clearSession();
    redirect(`${recoveryPath}?link=invalid`);
  }
  if (error?.code === "same_password") return { error: "Choose a password different from your old password." };
  if (error?.code === "weak_password") return { error: "Choose a stronger password and try again." };
  if (error) return { error: "Your password could not be updated. Try again shortly." };

  try {
    await auth.signOut({ scope: "local" });
  } finally {
    clearSession();
  }
  redirect("/sign-in?password=reset");
}
