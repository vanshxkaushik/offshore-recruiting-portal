"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { credentialsFrom, emailFrom, field } from "../../lib/form-input";
import { changeInvitation } from "../../lib/manage-invitations";
import type { JobDetails, ManagementCommand } from "../../lib/management";
import { PortalError } from "../../lib/portal-errors";
import { requireSession } from "../../lib/session";
import { isInvitationId } from "../../lib/workspace-invitations";

const invitationMessages = {
  invite: "Invitation sent.", resendInvitation: "Invitation resent.", revokeInvitation: "Invitation revoked.",
};

const messages = {
  workspace: "Workspace created.", user: "User added.", job: "Job added.", candidate: "Candidate added.",
  updateUser: "User access updated.", updateJob: "Job updated.", updateCandidate: "Candidate updated.",
};

function jobDetails(form: FormData, id: string): JobDetails {
  const title = field(form, "title", 120, "job title");
  const code = field(form, "code", 40, "job code", false) || id.slice(0, 8).toUpperCase();
  const rows = field(form, "requirements", 3000, "job requirements", false)
    .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return { id, title, code, requirements: rows.map((line) => [line, ""]) };
}

function candidateProfile(form: FormData, id: string) {
  const name = field(form, "name", 100, "candidate name");
  const initials = name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  const skills = [...new Set(field(form, "skills", 500, "skill list", false)
    .split(",").map((skill) => skill.trim()).filter(Boolean))];
  return {
    id, name, initials, skills, color: "lavender", title: field(form, "title", 120, "candidate title"),
    experience: field(form, "experience", 40, "experience", false), location: field(form, "location", 80, "location", false),
  };
}

function isArchived(form: FormData) {
  const status = form.get("recordStatus");
  if (status !== "active" && status !== "archived") throw new PortalError(400, "Choose a record status.");
  return status === "archived";
}

function managementCommand(form: FormData): ManagementCommand {
  const id = randomUUID();
  switch (form.get("kind")) {
    case "workspace": {
      const timeZone = field(form, "timeZone", 100, "time zone", false) || "UTC";
      try { new Intl.DateTimeFormat("en", { timeZone }); } catch { throw new PortalError(400, "Enter a valid IANA time zone or leave it blank for UTC."); }
      return { kind: "workspace", id, name: field(form, "name", 120, "workspace name"), timeZone };
    }
    case "user": {
      const role = form.get("role");
      if (role !== "recruiter" && role !== "client") throw new PortalError(400, "Choose a recruiter or client role.");
      return { kind: "user", id, role, workspaceId: field(form, "workspaceId", 64, "workspace"), credentials: credentialsFrom(form) };
    }
    case "job":
      return { kind: "job", workspaceId: field(form, "workspaceId", 64, "workspace"), job: jobDetails(form, id) };
    case "candidate":
      return { kind: "candidate", jobId: field(form, "jobId", 64, "job"), profile: candidateProfile(form, id) };
    case "updateUser": {
      const role = form.get("role");
      const access = form.get("access");
      if (role !== "recruiter" && role !== "client") throw new PortalError(400, "Choose a recruiter or client role.");
      if (access !== "enabled" && access !== "revoked") throw new PortalError(400, "Choose an access setting.");
      return { kind: "updateUser", id: field(form, "recordId", 64, "user"), workspaceId: field(form, "workspaceId", 64, "workspace"), role, enabled: access === "enabled" };
    }
    case "updateJob":
      return { kind: "updateJob", job: jobDetails(form, field(form, "recordId", 64, "job")), archived: isArchived(form) };
    case "updateCandidate":
      return { kind: "updateCandidate", jobId: field(form, "jobId", 64, "job"), profile: candidateProfile(form, field(form, "recordId", 64, "candidate")), archived: isArchived(form) };
    default: throw new PortalError(400, "Choose a valid action.");
  }
}

export async function managePortal(_previous: { message: string; error: boolean }, form: FormData) {
  const kind = form.get("kind");
  try {
    if (kind === "invite") {
      const role = form.get("role");
      if (role !== "recruiter" && role !== "client") throw new PortalError(400, "Choose a recruiter or client role.");
      await changeInvitation({ kind, id: randomUUID(), role, email: emailFrom(form),
        name: field(form, "name", 100, "name"), workspaceId: field(form, "workspaceId", 64, "workspace") });
      revalidatePath("/manage");
      return { message: invitationMessages[kind], error: false };
    }
    if (kind === "resendInvitation" || kind === "revokeInvitation") {
      const id = field(form, "recordId", 36, "invitation");
      if (!isInvitationId(id)) throw new PortalError(400, "Choose a valid invitation.");
      await changeInvitation({ kind, id });
      revalidatePath("/manage");
      return { message: invitationMessages[kind], error: false };
    }
    const session = await requireSession();
    if (!await session.isAdmin()) throw new PortalError(403, "Administrator access is required.");
    const command = managementCommand(form);
    await session.manage(command);
    revalidatePath("/manage");
    return { message: messages[command.kind], error: false };
  } catch (error) {
    if (kind === "invite" || kind === "resendInvitation") revalidatePath("/manage");
    if (error instanceof PortalError) return { message: error.message, error: true };
    console.error("Shortlist management failed", error);
    return { message: "The change could not be saved. Try again shortly.", error: true };
  }
}
