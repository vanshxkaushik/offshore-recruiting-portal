import Link from "next/link";
import { redirect } from "next/navigation";
import { pendingEmail } from "../../lib/email-verification";
import { authSiteSettings } from "../../lib/supabase-config";
import { AuthShell } from "../auth-shell";
import { ResendForm } from "./resend-form";

export const metadata = { title: "Check your email | Shortlist" };
export const dynamic = "force-dynamic";

export default async function CheckEmailPage({ searchParams }: { searchParams: Promise<{ reason?: string; link?: string; resent?: string }> }) {
  if (!authSiteSettings()) redirect("/sign-in");
  const { reason, link, resent } = await searchParams;
  const email = await pendingEmail();

  return (
    <AuthShell>
      <h1>Check your email</h1>
      <p>{reason === "unverified" ? "Verify your email address before signing in." : "Open the verification link in your inbox to finish setting up your account."}</p>
      {link === "invalid" && <div className="form-alert auth-status" role="alert">This verification link is invalid, expired, or already used. Request a new link below.</div>}
      {resent === "1" && <div className="form-success auth-status" role="status">If verification is pending for that address, a new link will arrive by email.</div>}
      <ResendForm email={email} />
      <Link className="auth-link" href="/sign-in">Back to sign in</Link>
    </AuthShell>
  );
}
