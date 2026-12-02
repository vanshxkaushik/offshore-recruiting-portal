import type { CandidateProfile, Job, Role } from "../app/workflow";

export type JobDetails = Pick<Job, "id" | "title" | "code" | "requirements">;

export function preserveRequirementNotes(current: JobDetails["requirements"], updated: JobDetails["requirements"]): JobDetails["requirements"] {
  const notes = new Map(current);
  return updated.map(([title, detail]) => [title, detail || notes.get(title) || ""]);
}

export type Credentials = { name: string; email: string; password: string };

export type ManagementCommand =
  | { kind: "workspace"; id: string; name: string; timeZone: string }
  | { kind: "user"; id: string; workspaceId: string; role: Role; credentials: Credentials }
  | { kind: "job"; workspaceId: string; job: JobDetails }
  | { kind: "candidate"; jobId: string; profile: CandidateProfile }
  | { kind: "updateUser"; id: string; workspaceId: string; role: Role; enabled: boolean }
  | { kind: "updateJob"; job: JobDetails; archived: boolean }
  | { kind: "updateCandidate"; jobId: string; profile: CandidateProfile; archived: boolean };

export type ManagementData = {
  workspaces: { id: string; name: string }[];
  jobs: (JobDetails & { company: string; archivedAt: string | null })[];
  users: { id: string; name: string; email: string; role: Role; company: string; workspaceId: string; enabled: boolean }[];
  candidates: { profile: CandidateProfile; jobId: string; jobTitle: string; archivedAt: string | null }[];
};

export type InvitationCommand =
  | { kind: "invite"; id: string; email: string; name: string; workspaceId: string; role: Role }
  | { kind: "resendInvitation" | "revokeInvitation"; id: string };

export type PendingInvitation = { id: string; email: string; company: string; role: Role; expired: boolean };
