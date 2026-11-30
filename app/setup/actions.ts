"use server";

import { redirect } from "next/navigation";
import { credentialsFrom } from "../../lib/form-input";
import { createLocalAdministrator } from "../../lib/local-store";
import { PortalError } from "../../lib/portal-errors";
import { authenticate } from "../../lib/session";
import { localStoreEnabled } from "../../lib/supabase-config";

export async function setUpAdministrator(_previous: { error: string }, form: FormData) {
  if (!localStoreEnabled()) return { error: "Create and assign the first administrator in Supabase." };
  try {
    const credentials = credentialsFrom(form);
    createLocalAdministrator(credentials);
    await authenticate(credentials.email, credentials.password);
  } catch (error) {
    if (error instanceof PortalError) return { error: error.message };
    console.error("Shortlist setup failed", error);
    return { error: "Setup could not finish. Try signing in if your account was created." };
  }
  redirect("/manage");
}
