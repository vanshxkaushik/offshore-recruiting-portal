import Link from "next/link";
import { PortalError } from "../../../lib/portal-errors";
import { authSiteSettings } from "../../../lib/supabase-config";
import { invalidInvitationMessage, invitationClient, isInvitationId } from "../../../lib/workspace-invitations";
import { AuthShell } from "../../auth-shell";
import { AcceptInvitationForm, VerifyInvitationForm } from "./invitation-form";

export const metadata = { title: "Workspace invitation | Shortlist", referrer: "no-referrer" } as const;
export const dynamic = "force-dynamic";

export default async function InvitationPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string; token_hash?: string }>;
}) {
  const { id } = await params;
  const { type, token_hash: tokenHash } = await searchParams;
  const settings = authSiteSettings();
  let content = <p>{invalidInvitationMessage}</p>;
  if (settings && isInvitationId(id)) {
    if ((type === "invite" || type === "magiclink") && typeof tokenHash === "string" && /^[a-zA-Z0-9_-]{16,200}$/.test(tokenHash)) {
      content = <><p>Continue to verify your email and see your workspace invitation.</p><VerifyInvitationForm id={id} type={type} tokenHash={tokenHash} /></>;
    } else {
      try {
        const details = await (await invitationClient(settings, id)).details();
        if (details) content = <>
          <p>You’ve been invited to <strong>{details.workspace}</strong> as a {details.role}.{details.needs_password && " Choose a password to finish setting up your account."}</p>
          <AcceptInvitationForm id={id} needsPassword={details.needs_password} />
        </>;
      } catch (error) {
        if (!(error instanceof PortalError)) throw error;
        content = <p role="alert">{error.message}</p>;
      }
    }
  }
  return <AuthShell>
    <h1>Workspace invitation</h1>
    {content}
    <Link className="auth-link" href="/sign-in">Back to sign in</Link>
  </AuthShell>;
}
