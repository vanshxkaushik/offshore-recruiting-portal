import { ClipboardList } from "lucide-react";
import { redirect } from "next/navigation";
import { localSetupComplete } from "../../lib/local-store";
import { localStoreEnabled } from "../../lib/supabase-config";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Set up Shortlist" };
export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (!localStoreEnabled() || localSetupComplete()) redirect("/sign-in");
  return <main className="setup-shell">
    <div className="panel setup-panel">
      <div className="setup-brand"><span className="brand-mark"><ClipboardList size={21} /></span>Shortlist</div>
      <h1>Create your administrator account</h1>
      <p>Use this account to create workspaces and add recruiter and client users.</p>
      <SetupForm />
    </div>
  </main>;
}
