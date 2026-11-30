import Link from "next/link";
import { redirect } from "next/navigation";
import { authSiteSettings } from "../../lib/supabase-config";
import { AuthShell } from "../auth-shell";
import { RequestResetForm } from "./reset-forms";

export const metadata = { title: "Reset your password | Shortlist" };
export const dynamic = "force-dynamic";

export default async function RequestResetPage({ searchParams }: { searchParams: Promise<{ link?: string; sent?: string }> }) {
  if (!authSiteSettings()) redirect("/sign-in");
  const { link, sent } = await searchParams;

  return (
    <AuthShell>
      <h1>Reset your password</h1>
      {sent === "1" ? (
        <div className="form-success" role="status">
          If an account exists for that address, a reset link will arrive by email. Open it in the same browser you used to request it.
        </div>
      ) : (
        <>
          <p>Enter the email address you use to sign in.</p>
          {link === "invalid" && <div className="form-alert auth-status" role="alert">This link is invalid or has expired. Request a new link and open it in this browser.</div>}
          <RequestResetForm />
        </>
      )}
      <Link className="auth-link" href="/sign-in">Back to sign in</Link>
    </AuthShell>
  );
}
