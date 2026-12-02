import { createServerClient } from "@supabase/ssr";
import { createClient, type PostgrestError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Activity, Candidate, Command, Job, Notification, Role, Status, Submission, Workspace } from "../app/workflow";
import { preserveRequirementNotes, type ManagementCommand, type ManagementData } from "./management";
import { PortalError } from "./portal-errors";
import { supabaseSettings } from "./supabase-config";

export async function hostedClient() {
  const settings = supabaseSettings();
  if (!settings) throw new PortalError(503, "The workspace sign-in service needs to be configured.");
  const jar = await cookies();
  return createServerClient(settings.url, settings.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (changes) => {
        try {
          for (const { name, value, options } of changes) jar.set(name, value, options);
        } catch { /* The proxy refreshes cookies for read-only server components. */ }
      },
    },
  });
}

function ensureQuery(error: PostgrestError | null) {
  if (error) throw new PortalError(503, "The portal could not load the workspace. Try again shortly.");
}

export async function hostedIsAdmin(db: SupabaseClient, user: User) {
  const result = await db.from("portal_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  ensureQuery(result.error);
  return Boolean(result.data);
}

export async function authorizedAdminClient(db: SupabaseClient, user: User) {
  if (!await hostedIsAdmin(db, user)) throw new PortalError(403, "Administrator access is required.");
  const settings = supabaseSettings();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!settings || !key) throw new PortalError(503, "Set the server-side Supabase secret key to use account management.");
  return createClient(settings.url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export async function hostedManagementData(db: SupabaseClient, user: User): Promise<ManagementData> {
  const service = await authorizedAdminClient(db, user);
  const [workspaces, jobs, users, candidates] = await Promise.all([
    service.from("clients").select("id,name").order("name"),
    service.from("jobs").select("id,title,code,requirements,archived_at,clients(name)").order("archived_at", { nullsFirst: true }).order("title"),
    service.from("memberships").select("user_id,client_id,display_name,email,role,enabled,clients(name)").order("display_name"),
    service.from("candidates").select("profile,job_id,archived_at,jobs(title)").order("position"),
  ]);
  for (const result of [workspaces, jobs, users, candidates]) ensureQuery(result.error);
  return {
    workspaces: workspaces.data ?? [],
    jobs: (jobs.data ?? []).map((job) => ({
      id: job.id, title: job.title, code: job.code, requirements: job.requirements, archivedAt: job.archived_at,
      company: (job.clients as unknown as { name: string }).name,
    })),
    users: (users.data ?? []).map((entry) => ({
      id: entry.user_id, name: entry.display_name, email: entry.email ?? "", role: entry.role as Role,
      company: (entry.clients as unknown as { name: string }).name, workspaceId: entry.client_id, enabled: entry.enabled,
    })),
    candidates: (candidates.data ?? []).map((entry) => ({
      profile: entry.profile, jobId: entry.job_id, archivedAt: entry.archived_at, jobTitle: (entry.jobs as unknown as { title: string }).title,
    })),
  };
}

export async function changeHostedManagement(db: SupabaseClient, user: User, command: ManagementCommand) {
  const service = await authorizedAdminClient(db, user);
  if (command.kind === "updateUser") {
    const result = await service.from("memberships").update({ role: command.role, enabled: command.enabled })
      .eq("user_id", command.id).eq("client_id", command.workspaceId).select("user_id").maybeSingle();
    ensureQuery(result.error);
    if (!result.data) throw new PortalError(404, "This user could not be found.");
    return;
  }
  if (command.kind === "updateJob") {
    const { id, title, code, requirements } = command.job;
    const current = await service.from("jobs").select("requirements,archived_at").eq("id", id).maybeSingle();
    ensureQuery(current.error);
    if (!current.data) throw new PortalError(404, "This job could not be found.");
    const result = await service.from("jobs").update({
      title, code, requirements: preserveRequirementNotes(current.data.requirements, requirements),
      archived_at: command.archived ? current.data.archived_at ?? new Date().toISOString() : null,
    }).eq("id", id);
    ensureQuery(result.error);
    return;
  }
  if (command.kind === "updateCandidate") {
    const result = await service.rpc("update_shortlist_candidate", { p_job_id: command.jobId, p_profile: command.profile, p_archived: command.archived });
    if (result.error?.code === "P0002") throw new PortalError(404, "This candidate could not be found.");
    ensureQuery(result.error);
    return;
  }
  if (command.kind === "user") {
    const { name, email, password } = command.credentials;
    const result = await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name },
      app_metadata: { shortlist_membership: { workspace_id: command.workspaceId, role: command.role, display_name: name } },
    });
    if (result.error) {
      if (result.error.code === "email_exists" || result.error.code === "user_already_exists") throw new PortalError(409, "An account already exists for that email address.");
      throw new PortalError(400, "Supabase could not create the account. Check the workspace and password requirements.");
    }
    return;
  }
  if (command.kind === "workspace") {
    const result = await service.from("clients").insert({ id: command.id, name: command.name, time_zone: command.timeZone });
    ensureQuery(result.error);
  } else if (command.kind === "job") {
    const result = await service.from("jobs").insert({ ...command.job, client_id: command.workspaceId });
    ensureQuery(result.error);
  } else {
    const result = await service.rpc("add_shortlist_candidate", { p_job_id: command.jobId, p_profile: command.profile });
    if (result.error?.code === "55000") throw new PortalError(409, "Select an active job.");
    ensureQuery(result.error);
  }
}

export async function hostedWorkspace(db: SupabaseClient, user: User, jobId?: string): Promise<Workspace | null> {
  let jobs = db.from("jobs").select("id,client_id,title,code,requirements,archived_at,clients(name)");
  if (jobId) jobs = jobs.eq("id", jobId);
  const jobResult = await jobs.order("archived_at", { nullsFirst: true }).order("id").limit(1).maybeSingle();
  ensureQuery(jobResult.error);
  const row = jobResult.data;
  if (!row) return null;

  const membership = await db.from("memberships").select("role,display_name").eq("client_id", row.client_id).eq("user_id", user.id).maybeSingle();
  ensureQuery(membership.error);
  if (!membership.data) return null;
  const role = membership.data.role as Role;
  const company = row.clients as unknown as { name: string };
  const job: Job = { id: row.id, title: row.title, company: company.name, code: row.code, requirements: row.requirements, archivedAt: row.archived_at };

  const [submissionResult, candidatesResult, jobsResult, notificationsResult] = await Promise.all([
    db.from("submissions").select("candidate_id,note,status,due_at,public_profile,archived_at,submission_events(actor,title,happened_at,message)").eq("job_id", job.id).order("id", { referencedTable: "submission_events" }),
    role === "recruiter" ? db.from("candidates").select("id,profile,internal_note,archived_at").eq("job_id", job.id).order("position") : null,
    db.from("jobs").select("id,title,archived_at,clients(name)").order("archived_at", { nullsFirst: true }).order("title"),
    role === "recruiter" ? db.rpc("shortlist_notifications") : null,
  ]);
  ensureQuery(submissionResult.error);
  ensureQuery(candidatesResult?.error ?? null);
  ensureQuery(jobsResult.error);
  ensureQuery(notificationsResult?.error ?? null);

  const submissions: Record<string, Submission> = {};
  const published: Candidate[] = [];
  for (const row of submissionResult.data ?? []) {
    const events = row.submission_events.map((event) => {
      const activity: Activity = { title: event.title, actor: event.actor, at: event.happened_at };
      if (event.message) activity.message = event.message;
      return activity;
    });
    submissions[row.candidate_id] = { note: row.note, status: row.status as Status, dueAt: row.due_at, events };
    if (row.public_profile) published.push({ ...(row.public_profile as Candidate), archivedAt: row.archived_at });
  }
  const candidates = role === "recruiter"
    ? (candidatesResult?.data ?? []).filter(({ id }) => submissions[id]).map((row) => ({ ...(row.profile as Candidate), internalNote: row.internal_note, archivedAt: row.archived_at }))
    : published;
  const availableJobs = (jobsResult.data ?? []).map((entry) => ({ id: entry.id, title: entry.title, company: (entry.clients as unknown as { name: string }).name, archivedAt: entry.archived_at }));
  const notifications = (notificationsResult?.data ?? []) as Notification[];
  return { job, jobs: availableJobs, role, userName: membership.data.display_name, candidates, submissions, notifications };
}

export async function changeHostedWorkspace(db: SupabaseClient, user: User, jobId: string, command: Command) {
  const result = await db.rpc("change_shortlist", { p_job_id: jobId, p_command: command });
  if (result.error) {
    const messages: Record<string, [number, string]> = {
      "42501": [403, "This action is unavailable for your account."],
      P0002: [404, "This workspace or submission could not be found."],
      "40001": [409, "The submission changed. Refresh and try again."],
      "22023": [400, "Check the details and try again."],
      "23514": [400, "Add a screening note for every selected candidate."],
      "55000": [409, "Archived jobs and candidates are available for review only."],
    };
    const [status, message] = messages[result.error.code] ?? [503, "The workspace could not be updated. Try again shortly."];
    throw new PortalError(status, message);
  }
  const workspace = await hostedWorkspace(db, user, jobId);
  if (!workspace) throw new PortalError(404, "This workspace could not be found.");
  return workspace;
}
