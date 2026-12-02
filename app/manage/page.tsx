import type { ReactNode } from "react";
import { BriefcaseBusiness, Building2, ClipboardList, LogOut, Mail, UserRoundPlus, UsersRound } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { verifiedEmailMessage } from "../../lib/email-verification";
import { pendingInvitations } from "../../lib/manage-invitations";
import { PortalError } from "../../lib/portal-errors";
import { getSession } from "../../lib/session";
import { authSiteSettings } from "../../lib/supabase-config";
import { signOut } from "../sign-in/actions";
import { ManageForm } from "./manage-form";
import { CandidateList, JobList, UserList } from "./record-lists";

export const metadata = { title: "Manage portal | Shortlist" };

function WorkspaceSelect({ id, workspaces }: { id: string; workspaces: { id: string; name: string }[] }) {
  return <div><label htmlFor={id}>Workspace</label><select id={id} name="workspaceId" required defaultValue=""><option value="" disabled>Select a workspace</option>{workspaces.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></div>;
}

function Panel({ id, title, icon, children }: { id: string; title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="panel manage-panel" aria-labelledby={id}>
    <div className="manage-panel-title"><span className="draft-icon">{icon}</span><h2 id={id}>{title}</h2></div>
    {children}
  </section>;
}

export default async function ManagePage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  if (!await session.isAdmin()) notFound();
  let data;
  try { data = await session.management(); }
  catch (error) {
    if (error instanceof PortalError) return <main className="unavailable-page"><div className="panel"><h1>Account management unavailable</h1><p>{error.message}</p><form action={signOut}><button className="button secondary" type="submit">Sign out</button></form></div></main>;
    throw error;
  }
  const { workspaces, users, jobs, candidates } = data;
  const invitations = authSiteSettings()
    ? await pendingInvitations().catch((error: unknown) => {
      if (error instanceof PortalError) return error.message;
      throw error;
    })
    : null;
  const activeJobs = jobs.filter(({ archivedAt }) => !archivedAt);
  const emailVerified = (await searchParams).email === "verified";

  return <div className="manage-shell">
    <header className="manage-header"><div className="setup-brand"><span className="brand-mark"><ClipboardList size={21} /></span>Shortlist</div><form action={signOut}><button className="button secondary" type="submit"><LogOut size={16} />Sign out</button></form></header>
    <main className="manage-main">
      {emailVerified && <div className="form-success auth-status" role="status">{verifiedEmailMessage}</div>}
      <div className="page-heading"><h1>Manage portal</h1><p>Create workspaces and give each person access to the right workspace.</p></div>
      <div className="manage-grid">
        <Panel id="manage-workspaces" title="Workspaces" icon={<Building2 size={20} />}>
          {workspaces.length > 0 ? <ul className="manage-list">{workspaces.map(({ id, name }) => <li key={id}>{name}</li>)}</ul> : <p className="manage-empty">No workspaces yet.</p>}
          <ManageForm kind="workspace" label="Create workspace">
            <div><label htmlFor="workspace-name">Workspace name</label><input id="workspace-name" name="name" required maxLength={120} /></div>
            <div><label htmlFor="workspace-timezone">Time zone (optional)</label><input id="workspace-timezone" name="timeZone" maxLength={100} /></div>
          </ManageForm>
        </Panel>

        <Panel id="manage-users" title="Users" icon={<UserRoundPlus size={20} />}>
          <UserList users={users} />
          {workspaces.length === 0 ? <p className="field-help">Create a workspace before adding a user.</p> : <ManageForm kind="user" label="Add user">
            <div><label htmlFor="user-name">Name</label><input id="user-name" name="name" required maxLength={100} /></div>
            <div><label htmlFor="user-email">Email address</label><input id="user-email" name="email" type="email" autoComplete="off" required maxLength={254} /></div>
            <div><label htmlFor="user-password">Password</label><input id="user-password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} aria-describedby="user-password-rule" /><span id="user-password-rule" className="field-help">Use at least 12 characters.</span></div>
            <div><label htmlFor="user-role">Role</label><select id="user-role" name="role" required defaultValue=""><option value="" disabled>Select a role</option><option value="recruiter">Recruiter</option><option value="client">Client</option></select></div>
            <WorkspaceSelect id="user-workspace" workspaces={workspaces} />
          </ManageForm>}
        </Panel>

        {invitations !== null && <Panel id="manage-invitations" title="Invitations" icon={<Mail size={20} />}>
          {typeof invitations === "string" ? <p className="form-alert" role="alert">{invitations}</p> : <>
            {invitations.length === 0 ? <p className="manage-empty">No pending invitations.</p> : <ul className="manage-list">
              {invitations.map(({ id, email, company, role, expired }) => <li key={id}>
                <strong>{email}</strong><span>{company} · {role === "recruiter" ? "Recruiter" : "Client"} · {expired ? "Expired" : "Pending"}</span>
                <ManageForm kind="resendInvitation" trigger="Resend invitation" label="Send again"><input type="hidden" name="recordId" value={id} /></ManageForm>
                <ManageForm kind="revokeInvitation" trigger="Revoke invitation" label="Revoke invitation"><input type="hidden" name="recordId" value={id} /></ManageForm>
              </li>)}
            </ul>}
            {workspaces.length === 0 ? <p className="field-help">Create a workspace before inviting a user.</p> : <ManageForm kind="invite" label="Send invitation" trigger="Invite user">
              <div><label htmlFor="invite-name">Name</label><input id="invite-name" name="name" required maxLength={100} /></div>
              <div><label htmlFor="invite-email">Email address</label><input id="invite-email" name="email" type="email" autoComplete="off" required maxLength={254} /></div>
              <div><label htmlFor="invite-role">Role</label><select id="invite-role" name="role" required defaultValue=""><option value="" disabled>Select a role</option><option value="recruiter">Recruiter</option><option value="client">Client</option></select></div>
              <WorkspaceSelect id="invite-workspace" workspaces={workspaces} />
            </ManageForm>}
          </>}
        </Panel>}

        <Panel id="manage-jobs" title="Jobs" icon={<BriefcaseBusiness size={20} />}>
          <JobList jobs={jobs} />
          {workspaces.length > 0 && <ManageForm kind="job" label="Add job">
            <WorkspaceSelect id="job-workspace" workspaces={workspaces} />
            <div><label htmlFor="job-title">Job title</label><input id="job-title" name="title" required maxLength={120} /></div>
            <div><label htmlFor="job-code">Job code (optional)</label><input id="job-code" name="code" maxLength={40} /></div>
            <div><label htmlFor="job-requirements">Requirements (optional)</label><textarea id="job-requirements" name="requirements" rows={3} maxLength={3000} aria-describedby="requirements-help" /><span id="requirements-help" className="field-help">Enter one requirement per line.</span></div>
          </ManageForm>}
        </Panel>

        <Panel id="manage-candidates" title="Candidates" icon={<UsersRound size={20} />}>
          <CandidateList candidates={candidates} />
          {activeJobs.length === 0 ? <p className="manage-empty">Add an active job before adding candidates.</p> : <ManageForm kind="candidate" label="Add candidate">
            <div><label htmlFor="candidate-job">Job</label><select id="candidate-job" name="jobId" defaultValue="" required><option value="" disabled>Select a job</option>{activeJobs.map(({ id, title, company }) => <option key={id} value={id}>{title} · {company}</option>)}</select></div>
            <div><label htmlFor="candidate-name">Name</label><input id="candidate-name" name="name" required maxLength={100} /></div>
            <div><label htmlFor="candidate-title">Professional title</label><input id="candidate-title" name="title" required maxLength={120} /></div>
            <div><label htmlFor="candidate-experience">Experience (optional)</label><input id="candidate-experience" name="experience" maxLength={40} /></div>
            <div><label htmlFor="candidate-location">Location (optional)</label><input id="candidate-location" name="location" maxLength={80} /></div>
            <div><label htmlFor="candidate-skills">Skills (optional, comma-separated)</label><input id="candidate-skills" name="skills" maxLength={500} /></div>
          </ManageForm>}
        </Panel>
      </div>
    </main>
  </div>;
}
