"use server";

import { redirect } from "next/navigation";
import { checkEmailPath, rememberPendingEmail } from "../../lib/email-verification";
import { authenticate, signOutSession } from "../../lib/session";
import { PortalError } from "../../lib/portal-errors";
import { authSiteSettings } from "../../lib/supabase-config";

export async function signIn(_previous: { error: string }, form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email.includes("@") || email.length > 254 || !password || password.length > 200) return { error: "Enter your work email and password." };
  let result;
  try {
    result = await authenticate(email, password);
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    console.error("Shortlist sign-in failed", error);
    return { error: "The sign-in service is unavailable. Try again shortly." };
  }
  if (result === "invalid") return { error: "The email or password is incorrect." };
  if (result === "unverified") {
    const settings = authSiteSettings();
    if (!settings) return { error: "Verify your email address before signing in." };
    await rememberPendingEmail(email.toLowerCase(), settings.secure);
    redirect(`${checkEmailPath}?reason=unverified`);
  }
  redirect("/");
}

export async function signOut() {
  await signOutSession();
  redirect("/sign-in");
}
