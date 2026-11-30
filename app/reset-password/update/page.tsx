import Link from "next/link";
import { redirect } from "next/navigation";
import { recoveryClient, recoveryPath } from "../../../lib/password-recovery";
import { authSiteSettings } from "../../../lib/supabase-config";
import { AuthShell } from "../../auth-shell";
import { UpdatePasswordForm } from "../reset-forms";

export const metadata = { title: "Choose a new password | Shortlist" };
export const dynamic = "force-dynamic";

export default async function UpdatePasswordPage() {
  const settings = authSiteSettings();
  if (!settings) redirect("/sign-in");
  const { auth } = await recoveryClient(settings);
  const { data: { user } } = await auth.getUser();
  if (!user) redirect(`${recoveryPath}?link=invalid`);

  return (
    <AuthShell>
      <h1>Choose a new password</h1>
      <p>Use at least 12 characters.</p>
      <UpdatePasswordForm />
      <Link className="auth-link" href="/sign-in">Back to sign in</Link>
    </AuthShell>
  );
}
