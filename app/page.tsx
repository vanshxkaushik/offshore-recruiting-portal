import { redirect } from "next/navigation";
import { verifiedEmailMessage } from "../lib/email-verification";
import { getSession } from "../lib/session";
import { Portal } from "./portal";
import { signOut } from "./sign-in/actions";

export default async function Home({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const emailVerified = (await searchParams).email === "verified";
  if (await session.isAdmin()) redirect(emailVerified ? "/manage?email=verified" : "/manage");
  const workspace = await session.read();
  if (!workspace) return <main className="unavailable-page"><div className="panel">
    <h1>No jobs yet</h1>
    <p>Jobs will appear here when your administrator gives you access to a workspace with jobs.</p>
    {emailVerified && <div className="form-success auth-status" role="status">{verifiedEmailMessage}</div>}
    <form action={signOut}><button className="button secondary" type="submit">Sign out</button></form>
  </div></main>;
  return <Portal key={workspace.job.id} workspace={workspace} initialNotice={emailVerified ? verifiedEmailMessage : undefined} />;
}
