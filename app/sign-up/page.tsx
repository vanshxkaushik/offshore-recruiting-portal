import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "../../lib/session";
import { authSiteSettings } from "../../lib/supabase-config";
import { AuthShell } from "../auth-shell";
import { SignUpForm } from "./sign-up-form";

export const metadata = { title: "Sign up | Shortlist" };
export const dynamic = "force-dynamic";

export default async function SignUpPage() {
  if (!authSiteSettings()) redirect("/sign-in");
  if (await getSession()) redirect("/");

  return (
    <AuthShell>
      <h1>Sign up</h1>
      <p>Create a Shortlist account with your work email.</p>
      <SignUpForm />
      <Link className="auth-link" href="/sign-in">Already have an account? Sign in</Link>
    </AuthShell>
  );
}
