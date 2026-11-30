export type Role = "recruiter" | "client";
export type Status = "draft" | "review" | "clarification" | "interview" | "arranged" | "passed";
export type Action = "interview" | "question" | "pass" | "reply" | "arrange";

export type Job = {
  id: string;
  title: string;
  company: string;
  code: string;
  requirements: [string, string][];
  archivedAt?: string | null;
};

export type CandidateProfile = Omit<Candidate, "internalNote" | "archivedAt">;
export type Candidate = {
  id: string;
  name: string;
  initials: string;
  color: string;
  title: string;
  experience: string;
  location: string;
  skills: string[];
  internalNote?: string;
  archivedAt?: string | null;
};

export type Activity = { title: string; actor: Role; at: string; message?: string };

export type Submission = {
  status: Status;
  note: string;
  dueAt: string | null;
  events: Activity[];
};

export type Shortlist = { selected: string[]; submissions: Record<string, Submission> };

export type Notification = {
  jobId: string;
  jobTitle: string;
  candidateId: string;
  candidateName: string;
  version: number;
  title: string;
  at: string;
  message: string | null;
  read: boolean;
};

export const notificationTitles = ["Client asked a question", "Client requested an interview"] as const;

export type Workspace = {
  job: Job;
  jobs: Pick<Job, "id" | "title" | "company" | "archivedAt">[];
  userName: string;
  role: Role;
  candidates: Candidate[];
  submissions: Record<string, Submission>;
  notifications: Notification[];
};

export type Command =
  | { kind: "submit"; ids: string[] }
  | { kind: "note"; id: string; note: string; internalNote: string }
  | { kind: "decision"; id: string; action: Action; message: string; version: number }
  | { kind: "readNotification"; jobId: string; candidateId: string; version: number };

export const statusLabels: Record<Status, string> = {
  draft: "Ready to submit",
  review: "Awaiting review",
  clarification: "Question received",
  interview: "Interview requested",
  arranged: "Interview arranged",
  passed: "Passed",
};

export const nextActions: Partial<Record<Status, { owner: Role; label: string }>> = {
  review: { owner: "client", label: "Review submission" },
  clarification: { owner: "recruiter", label: "Answer client question" },
  interview: { owner: "recruiter", label: "Arrange interview" },
};

const DAY = 24 * 60 * 60 * 1000;

function dateFrom(now: Date, days: number) {
  return new Date(now.getTime() + days * DAY).toISOString();
}

export function submitShortlist(shortlist: Shortlist, now = new Date()): Shortlist {
  const submissions = { ...shortlist.submissions };
  for (const id of shortlist.selected) {
    const submission = submissions[id];
    if (submission?.status !== "draft" || !submission.note.trim()) continue;
    submissions[id] = {
      ...submission,
      status: "review",
      dueAt: dateFrom(now, 2),
      events: [{ title: "Candidate submitted", actor: "recruiter", at: now.toISOString() }],
    };
  }
  return { selected: shortlist.selected.filter((id) => submissions[id]?.status === "draft"), submissions };
}

const decisions: Record<Action, { role: Role; from: Status; to: Status; title: string; needsMessage?: boolean }> = {
  interview: { role: "client", from: "review", to: "interview", title: "Client requested an interview" },
  question: { role: "client", from: "review", to: "clarification", title: "Client asked a question", needsMessage: true },
  pass: { role: "client", from: "review", to: "passed", title: "Client passed on the candidate" },
  reply: { role: "recruiter", from: "clarification", to: "review", title: "Recruiter replied", needsMessage: true },
  arrange: { role: "recruiter", from: "interview", to: "arranged", title: "Recruiter arranged the interview" },
};

export const validActions = Object.keys(decisions) as Action[];

export function applyDecision(shortlist: Shortlist, id: string, role: Role, action: Action, message = "", now = new Date()): Shortlist {
  const decision = decisions[action];
  const submission = shortlist.submissions[id];
  const text = message.trim();
  if (role !== decision.role || submission?.status !== decision.from || (decision.needsMessage && !text)) return shortlist;

  const activity: Activity = { title: decision.title, actor: role, at: now.toISOString() };
  if (text) activity.message = text;

  return {
    ...shortlist,
    submissions: {
      ...shortlist.submissions,
      [id]: {
        ...submission,
        status: decision.to,
        dueAt: nextActions[decision.to] ? dateFrom(now, 2) : null,
        events: [...submission.events, activity],
      },
    },
  };
}
