import Link from "next/link";
import { redirect } from "next/navigation";
import { verifiedEmailMessage } from "../../lib/email-verification";
import { recoveryPath } from "../../lib/password-recovery";
import { getSession } from "../../lib/session";
import { authSiteSettings, localStoreEnabled } from "../../lib/supabase-config";
import { localSetupComplete } from "../../lib/local-store";
import { AuthShell } from "../auth-shell";
import { SignInForm } from "./sign-in-form";

export const metadata = { title: "Sign in | Shortlist" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ password?: string; email?: string; invitation?: string }> }) {
  if (localStoreEnabled() && !localSetupComplete()) redirect("/setup");
  const settings = authSiteSettings();
  const params = await searchParams;
  const emailVerified = settings && params.email === "verified";
  if (await getSession()) redirect(emailVerified ? "/?email=verified" : "/");
  const passwordReset = settings && params.password === "reset";

  return (
    <AuthShell>
      <h1>Sign in</h1>
      <p>Open your recruiting workspace.</p>
      {emailVerified && <div className="form-success auth-status" role="status">{verifiedEmailMessage} Sign in to open Shortlist.</div>}
      {passwordReset && <div className="form-success auth-status" role="status">Your password has been updated. Sign in with your new password.</div>}
      {settings && params.invitation === "accepted" && <div className="form-success auth-status" role="status">Invitation accepted. Sign in to open your workspace.</div>}
      <SignInForm />
      {settings && <nav className="auth-links" aria-label="Account options">
        <Link className="auth-link" href={recoveryPath}>Forgot password?</Link>
        <Link className="auth-link" href="/sign-up">Sign up</Link>
      </nav>}
    </AuthShell>
  );
}
