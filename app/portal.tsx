"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Bell, BriefcaseBusiness, Building2, CalendarCheck2, Check, ChevronRight, ClipboardList,
  Clock3, FileText, LayoutGrid, ListChecks, LogOut, MapPin, MessageSquare,
  RefreshCw, Search, Send, UsersRound, X,
} from "lucide-react";
import {
  nextActions, statusLabels,
  type Action, type Candidate, type Command, type Job, type Role, type Status, type Submission, type Workspace,
} from "./workflow";
import { signOut } from "./sign-in/actions";

type View = "workspace" | "client" | "followups" | "notifications";
type Filter = "all" | "draft" | "published";
type Modal = { kind: "job" | "preview" } | { kind: "candidate"; id: string };
type Notice = { text: string; kind: "success" | "error" };

const screens = { workspace: "Recruiting workspace", client: "Client review", followups: "Follow-ups", notifications: "Notifications" };
const descriptions = {
  workspace: "Review candidates and build a shortlist for your client.",
  client: "Review shortlisted candidates and share your next steps.",
  followups: "Respond to client questions and coordinate interview requests.",
  notifications: "Track questions and interview requests across your jobs.",
};
const navigation = [
  { id: "workspace", icon: LayoutGrid, label: "Overview" },
  { id: "client", icon: ClipboardList, label: "Client review" },
  { id: "followups", icon: ListChecks, label: "Follow-ups" },
  { id: "notifications", icon: Bell, label: "Notifications" },
] as const;

const filterLabels = { all: "All candidates", draft: "Ready to submit", published: "Submitted" };
const dateTimeFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const dateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const utcDateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

function ApplicantAvatar({ candidate }: { candidate: Candidate }) {
  return <span className={`applicant-avatar ${candidate.color}`} aria-hidden="true">{candidate.initials}</span>;
}

function StatusBadge({ status, archived = false }: { status: Status; archived?: boolean }) {
  if (archived) return <span className="status-badge status-archived">Archived</span>;
  return <span className={`status-badge status-${status}`}><i aria-hidden="true" />{statusLabels[status]}</span>;
}

function Skills({ skills }: { skills: string[] }) {
  return <ul className="skills" aria-label="Skills">{skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>;
}

function candidateDetails(candidate: Candidate) {
  return [candidate.experience, candidate.location].filter(Boolean).join(" · ");
}

function DueDate({ value }: { value: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const date = new Date(value);
  const overdue = mounted && date.getTime() < Date.now();
  return <time className={overdue ? "is-overdue" : undefined} dateTime={value} title={mounted ? dateTimeFormat.format(date) : undefined}>{overdue ? "Overdue · " : "Due "}{(mounted ? dateFormat : utcDateFormat).format(date)}</time>;
}

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="dialog-header">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}

function CandidateDialog({ candidate, submission, role, readOnly, pending, problem, onClose, onNote, onAction }: {
  candidate: Candidate;
  submission: Submission;
  role: Role;
  readOnly: boolean;
  pending: boolean;
  problem?: string;
  onClose: () => void;
  onNote: (note: string, internalNote: string) => void;
  onAction: (action: Action, message?: string) => void;
}) {
  const [note, setNote] = useState(submission.note);
  const [internalNote, setInternalNote] = useState(candidate.internalNote ?? "");
  const [message, setMessage] = useState("");
  const [composing, setComposing] = useState<Action | null>(null);
  const next = nextActions[submission.status];
  const actionLabels: Partial<Record<Action, { prompt: string; button: string }>> = {
    question: { prompt: "What would you like the recruiter to verify?", button: "Send question" },
    reply: { prompt: "Reply to the client", button: "Send reply" },
    arrange: { prompt: "Interview details (optional)", button: "Mark interview arranged" },
    pass: { prompt: "Feedback for the recruiter (optional)", button: "Pass on candidate" },
  };
  const composer = composing ? actionLabels[composing] : undefined;

  return (
    <Dialog title={candidate.name} onClose={onClose}>
      <div className="dialog-content">
        <div className="profile-heading">
          <ApplicantAvatar candidate={candidate} />
          <div><strong>{candidate.title}</strong>{candidateDetails(candidate) && <p>{candidateDetails(candidate)}</p>}</div>
          <StatusBadge status={submission.status} archived={readOnly} />
        </div>
        <Skills skills={candidate.skills} />
        {!readOnly && next && submission.dueAt && <div className="next-step"><Clock3 size={17} /><span><strong>{next.label}</strong><br />{next.owner === "client" ? "Client" : "Recruiter"} · <DueDate value={submission.dueAt} /></span></div>}
        {!readOnly && role === "recruiter" && submission.status === "draft" ? (
          <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); if (note.trim()) onNote(note.trim(), internalNote.trim()); }}>
            <label htmlFor="screening-note">Screening note to share with the client</label>
            <textarea id="screening-note" value={note} onChange={(event) => setNote(event.target.value)} required maxLength={1000} rows={4} />
            <label htmlFor="internal-note">Internal note · Recruiter only</label>
            <textarea id="internal-note" value={internalNote} onChange={(event) => setInternalNote(event.target.value)} maxLength={1000} rows={3} />
            <button className="button primary" type="submit" disabled={pending || !note.trim()}>Save screening notes</button>
          </form>
        ) : (
          <>
            <section><h3>Screening notes</h3><p className="note-text">{submission.note}</p></section>
            {role === "recruiter" && candidate.internalNote && <section><h3>Internal note · Recruiter only</h3><p className="note-text">{candidate.internalNote}</p></section>}
          </>
        )}
        {submission.events.length > 0 && (
          <section>
            <h3>Activity</h3>
            <ol className="timeline">
              {submission.events.map((activity, index) => (
                <li key={`${activity.at}-${index}`}>
                  <strong>{activity.title}</strong>
                  <time dateTime={activity.at}>{dateTimeFormat.format(new Date(activity.at))}</time>
                  {activity.message && <p>{activity.message}</p>}
                </li>
              ))}
            </ol>
          </section>
        )}
        {!readOnly && (composing && composer ? (
          <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); onAction(composing, message); }}>
            <label htmlFor="feedback-message">{composer.prompt}</label>
            <textarea id="feedback-message" value={message} onChange={(event) => setMessage(event.target.value)} required={composing === "question" || composing === "reply"} maxLength={1000} rows={4} autoFocus />
            <div className="button-row">
              <button type="button" className="button secondary" onClick={() => { setComposing(null); setMessage(""); }}>Cancel</button>
              <button type="submit" className="button primary" disabled={pending || ((composing === "question" || composing === "reply") && !message.trim())}>{composer.button}</button>
            </div>
          </form>
        ) : (
          <div className="button-row">
            {role === "client" && submission.status === "review" && <>
              <button className="button primary" type="button" disabled={pending} onClick={() => onAction("interview")}><CalendarCheck2 size={17} />Request interview</button>
              <button className="button secondary" type="button" onClick={() => setComposing("question")}>Ask a question</button>
              <button className="button secondary" type="button" onClick={() => setComposing("pass")}>Pass</button>
            </>}
            {role === "recruiter" && submission.status === "clarification" && <button className="button primary" type="button" onClick={() => setComposing("reply")}><MessageSquare size={17} />Reply to client</button>}
            {role === "recruiter" && submission.status === "interview" && <button className="button primary" type="button" onClick={() => setComposing("arrange")}><CalendarCheck2 size={17} />Record interview</button>}
          </div>
        ))}
        {problem && <p className="form-alert" role="alert">{problem}</p>}
      </div>
    </Dialog>
  );
}

function RoleCard({ job, onDetails }: { job: Job; onDetails: () => void }) {
  return (
    <section className="role-card" aria-labelledby="role-title">
      <div className="role-content">
        <div className="role-eyebrow"><span className="briefcase-icon"><BriefcaseBusiness size={17} /></span><span>{job.archivedAt ? "Archived role · Review only" : "Open role"}</span><span className="role-code">{job.code}</span></div>
        <h2 id="role-title">{job.title}</h2>
        <div className="role-meta"><span><Building2 size={16} />{job.company}</span></div>
      </div>
      <button className="button role-button" type="button" onClick={onDetails}><FileText size={17} />Job requirements</button>
    </section>
  );
}

export function Portal({ workspace, initialNotice }: { workspace: Workspace; initialNotice?: string }) {
  const router = useRouter();
  const [data, setData] = useState(workspace);
  const [selection, setSelection] = useState<string[]>([]);
  const [requestedView, setView] = useState<View>("workspace");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<Modal | null>(null);
  const [notice, setNotice] = useState<Notice | null>(initialNotice ? { kind: "success", text: initialNotice } : null);
  const [pending, setPending] = useState(false);
  const writeActive = useRef(false);
  const generation = useRef(0);
  const { job, role, candidates, submissions } = data;
  const view = role === "client" ? "client" : requestedView;
  const unreadCount = data.notifications.filter(({ read }) => !read).length;
  const endpoint = `/api/portal?jobId=${encodeURIComponent(job.id)}`;

  const refresh = useCallback(async (showNotice = false) => {
    if (writeActive.current) return;
    const current = ++generation.current;
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (current !== generation.current) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) { window.location.assign("/"); return; }
      if (!response.ok) throw new Error();
      const updated = await response.json() as Workspace;
      if (current !== generation.current) return;
      setData(updated);
      if (showNotice) setNotice({ kind: "success", text: "Workspace refreshed." });
    } catch {
      if (showNotice) setNotice({ kind: "error", text: "The workspace could not refresh. Try again shortly." });
    }
  }, [endpoint]);

  useEffect(() => {
    const update = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(update, 12000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, [refresh]);

  useEffect(() => {
    if (!notice || notice.kind === "error") return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const published = candidates.filter(({ id }) => submissions[id].status !== "draft");
  const selected = candidates.filter(({ id, archivedAt }) => !job.archivedAt && !archivedAt && selection.includes(id) && submissions[id].status === "draft");
  const missingNotes = selected.some(({ id }) => !submissions[id].note.trim());
  const activeSubmissions = published.filter(({ archivedAt }) => !job.archivedAt && !archivedAt);
  const followups = activeSubmissions.filter(({ id }) => nextActions[submissions[id].status]?.owner === "recruiter");
  const awaiting = activeSubmissions.filter(({ id }) => submissions[id].status === "review");
  const visibleCandidates = candidates.filter((candidate) => {
    const searchText = [candidate.name, candidate.title, candidate.location, ...candidate.skills].join(" ").toLowerCase();
    const draft = submissions[candidate.id].status === "draft";
    return searchText.includes(search.trim().toLowerCase()) && (filter === "all" || (filter === "draft" ? draft : !draft));
  });
  const activeCandidate = modal?.kind === "candidate" ? candidates.find(({ id }) => modal.id === id) : undefined;

  function switchView(nextView: View) {
    setModal(null);
    setView(nextView);
    void refresh();
  }

  function toggleCandidate(id: string) {
    if (job.archivedAt || candidates.find((candidate) => candidate.id === id)?.archivedAt || submissions[id].status !== "draft") return;
    setSelection((current) => current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]);
  }

  async function change(command: Command, success: string) {
    if (writeActive.current) return;
    writeActive.current = true;
    ++generation.current;
    setPending(true);
    setNotice(null);
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      if (response.status === 401) { window.location.assign("/sign-in"); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Your changes could not be saved.");
      const updated = result as Workspace;
      setData(updated);
      setModal(null);
      if (command.kind === "submit") setSelection((current) => current.filter((id) => updated.submissions[id]?.status === "draft"));
      setNotice({ kind: "success", text: success });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Your changes could not be saved." });
    } finally {
      writeActive.current = false;
      setPending(false);
    }
  }

  function decide(candidate: Candidate, action: Action, message?: string) {
    const labels: Record<Action, string> = {
      interview: "Interview requested. The recruiter can now arrange it.",
      question: "Question sent to the recruiter.",
      pass: "Decision saved.",
      reply: "Reply sent. The candidate is back with the client for review.",
      arrange: "Interview marked as arranged.",
    };
    void change({ kind: "decision", id: candidate.id, action, message: message ?? "", version: submissions[candidate.id].events.length }, labels[action]);
  }

  return (
    <div className="portal-shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="sidebar" aria-label="Workspace sidebar">
        <div className="brand"><span className="brand-mark"><ClipboardList size={22} strokeWidth={2.2} /></span><span>Shortlist</span></div>
        <div className="workspace-label"><span className="workspace-icon"><Building2 size={16} /></span><div><strong>{job.company}</strong><span>Hiring workspace</span></div></div>
        <nav aria-label="Workspace navigation">
          {navigation.filter(({ id }) => role === "client" ? id === "client" : id !== "client").map(({ id, icon: Icon, label }) => (
            <button type="button" key={id} onClick={() => switchView(id)} aria-current={view === id ? "page" : undefined}>
              <Icon size={19} /><span>{label}</span>
              {id === "followups" && followups.length > 0 && <small>{followups.length}</small>}
              {id === "notifications" && unreadCount > 0 && <small>{unreadCount}</small>}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-actions">
            <form action={signOut}><button type="submit" className="reset-button"><LogOut size={16} />Sign out</button></form>
          </div>
          <div className="persona"><span className="persona-avatar" aria-hidden="true">{data.userName.split(/\s+/).slice(0, 2).map((word) => word[0]).join("")}</span><div><strong>{data.userName}</strong><span>{role === "recruiter" ? "Recruiter" : "Hiring manager"}</span></div></div>
        </div>
      </aside>

      <div className="workspace-shell">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={15} aria-hidden="true" /><strong>{screens[view]}</strong></div>
          <div className="view-controls"><span className="account-label"><i aria-hidden="true" />{role === "client" ? "Client account" : "Recruiter account"}</span><button type="button" className="button secondary refresh-button" disabled={pending} onClick={() => void refresh(true)}><RefreshCw size={15} />Refresh</button></div>
        </header>

        <main id="main" className="main-content">
          <div className="page-heading">
            <h1>{screens[view]}</h1>
            <p>{descriptions[view]}</p>
          </div>
          {data.jobs.length > 1 && <div className="job-picker"><label htmlFor="active-job">Job</label><select id="active-job" value={job.id} onChange={(event) => router.push(`/jobs/${encodeURIComponent(event.target.value)}`)}>{data.jobs.map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {entry.company}{entry.archivedAt ? " · Archived" : ""}</option>)}</select></div>}

          {(view === "workspace" || view === "client") && <RoleCard job={job} onDetails={() => setModal({ kind: "job" })} />}

          {view === "workspace" ? (
            <>
              <div className="stat-grid" aria-label="Recruiting overview">
                <div className="stat"><span className="stat-icon lavender"><UsersRound size={20} /></span><div><span>Candidates</span><strong>{candidates.length}</strong></div></div>
                <div className="stat"><span className="stat-icon blue"><Clock3 size={20} /></span><div><span>Awaiting client review</span><strong>{awaiting.length}</strong></div></div>
                <button type="button" className="stat" onClick={() => switchView("followups")}><span className="stat-icon peach"><MessageSquare size={20} /></span><span><span>Recruiter follow-ups</span><strong>{followups.length}</strong></span></button>
              </div>

              <div className="work-grid">
                <section className="panel candidate-panel" aria-labelledby="candidates-heading">
                  <div className="panel-heading"><div><h2 id="candidates-heading">Candidates</h2><p>Select candidates to include in the shortlist.</p></div><label className="search"><Search size={17} aria-hidden="true" /><input type="search" placeholder="Search candidates" aria-label="Search candidates" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
                  <div className="filters" role="group" aria-label="Filter candidates">{(Object.entries(filterLabels) as [Filter, string][]).map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
                  <div className="candidate-list">
                    <div className="candidate-grid candidate-labels" aria-hidden="true"><span /><span>Candidate</span><span>Skills</span><span>Status</span></div>
                    {visibleCandidates.length === 0 && <p className="empty-state">{candidates.length ? "No candidates match your search." : "No candidates yet. Your administrator can add them to this job."}</p>}
                    {visibleCandidates.map((candidate) => {
                      const status = submissions[candidate.id].status;
                      const archived = Boolean(job.archivedAt || candidate.archivedAt);
                      const checked = !archived && status === "draft" && selection.includes(candidate.id);
                      return (
                        <div className="candidate-grid candidate-row" key={candidate.id}>
                          <input className="select-candidate" type="checkbox" aria-label={`Select ${candidate.name}`} checked={checked} onChange={() => toggleCandidate(candidate.id)} disabled={archived || status !== "draft"} />
                          <button className="candidate-person" type="button" onClick={() => setModal({ kind: "candidate", id: candidate.id })}><ApplicantAvatar candidate={candidate} /><span><strong>{candidate.name}</strong>{candidateDetails(candidate) && <small>{candidateDetails(candidate)}</small>}</span></button>
                          <Skills skills={candidate.skills.slice(0, 2)} />
                          <StatusBadge status={status} archived={archived} />
                        </div>
                      );
                    })}
                  </div>
                </section>

                <aside className="panel shortlist-panel" aria-labelledby="shortlist-heading">
                  <div className="shortlist-heading"><span className="draft-icon"><ClipboardList size={20} /></span><div><h2 id="shortlist-heading">Shortlist</h2><p>{selected.length} selected</p></div></div>
                  {selected.length ? <ul className="shortlist-items">{selected.map((candidate) => <li key={candidate.id}><ApplicantAvatar candidate={candidate} /><button type="button" className="name-button" onClick={() => setModal({ kind: "candidate", id: candidate.id })}>{candidate.name}</button><button type="button" className="icon-button" aria-label={`Remove ${candidate.name} from shortlist`} onClick={() => toggleCandidate(candidate.id)}><X size={16} /></button></li>)}</ul> : <p className="shortlist-empty">Select candidates to include in your next submission.</p>}
                  {missingNotes && <p className="field-help">Add a screening note for each selected candidate before submitting.</p>}
                  <div className="shortlist-footer"><button type="button" className="button primary" disabled={pending || !selected.length || missingNotes} onClick={() => void change({ kind: "submit", ids: selected.map(({ id }) => id) }, `${selected.length} ${selected.length === 1 ? "candidate sent" : "candidates sent"} for client review.`)}><Send size={17} />Submit shortlist</button><button type="button" className="button secondary" disabled={!selected.length && !published.length} onClick={() => setModal({ kind: "preview" })}>Preview client shortlist</button></div>
                </aside>
              </div>
            </>
          ) : view === "client" ? (
            <section className="client-section" aria-labelledby="client-shortlist-heading">
              <div className="section-heading"><div><h2 id="client-shortlist-heading">Submitted candidates</h2><p>{published.length} submitted · {awaiting.length} awaiting your review</p></div></div>
              {!published.length && <p className="panel empty-state">Submitted candidates will appear here.</p>}
              <div className="client-grid">
                {[...published].sort((first, second) => (submissions[second.id].events[0]?.at ?? "").localeCompare(submissions[first.id].events[0]?.at ?? "")).map((candidate) => {
                  const submission = submissions[candidate.id];
                  const archived = Boolean(job.archivedAt || candidate.archivedAt);
                  const reviewable = !archived && submission.status === "review";
                  return (
                    <article className="panel client-card" key={candidate.id}>
                      <div className="profile-heading"><ApplicantAvatar candidate={candidate} /><div><h3>{candidate.name}</h3><p>{candidate.title}</p></div></div>
                      <StatusBadge status={submission.status} archived={archived} />
                      {candidateDetails(candidate) && <div className="card-location"><MapPin size={16} />{candidateDetails(candidate)}</div>}
                      <Skills skills={candidate.skills} />
                      <div className="card-note"><h4>Screening notes</h4><p>{submission.note}</p></div>
                      <div className="client-card-footer"><span>{!archived && submission.dueAt && nextActions[submission.status]?.owner === "client" && <DueDate value={submission.dueAt} />}</span><button type="button" className={reviewable ? "button primary" : "button secondary"} aria-label={`${reviewable ? "Review" : "View activity for"} ${candidate.name}`} onClick={() => setModal({ kind: "candidate", id: candidate.id })}>{reviewable ? "Review candidate" : "View activity"}</button></div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : view === "notifications" ? (
            <section className="panel followup-panel" aria-labelledby="notifications-heading">
              <div className="panel-heading"><div><h2 id="notifications-heading">Client updates</h2><p>{unreadCount} unread</p></div><span className="draft-icon"><Bell size={20} /></span></div>
              {data.notifications.length === 0 ? <p className="empty-state">Interview requests and client questions will appear here.</p> : (
                <ul className="notification-list">
                  {data.notifications.map((notification) => (
                    <li key={[notification.jobId, notification.candidateId, notification.version].join("-")}>
                      <span className={notification.read ? "stat-icon blue" : "stat-icon peach"}><Bell size={17} /></span>
                      <div>
                        <strong>{notification.title}</strong>
                        <p>{notification.candidateName} · {notification.jobTitle} · <time dateTime={notification.at}>{utcDateFormat.format(new Date(notification.at))}</time>{!notification.read && " · Unread"}</p>
                        {notification.message && <p className="notification-message">{notification.message}</p>}
                      </div>
                      <div className="button-row">
                        <button className="button secondary" type="button" onClick={() => {
                          if (notification.jobId === job.id) setModal({ kind: "candidate", id: notification.candidateId });
                          else router.push("/jobs/" + encodeURIComponent(notification.jobId));
                        }}>{notification.jobId === job.id ? "View candidate" : "Open job"}</button>
                        {!notification.read && <button className="button secondary" type="button" disabled={pending} onClick={() => {
                          const { jobId, candidateId, version } = notification;
                          void change({ kind: "readNotification", jobId, candidateId, version }, "Notification marked as read.");
                        }}>Mark as read</button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            <section className="panel followup-panel" aria-labelledby="followups-heading">
              <div className="panel-heading"><div><h2 id="followups-heading">Your next actions</h2><p>{followups.length} {followups.length === 1 ? "item needs" : "items need"} your attention</p></div><span className="draft-icon"><ListChecks size={20} /></span></div>
              {followups.length === 0 ? <div className="empty-state queue-empty"><span className="stat-icon mint"><Check size={22} /></span><strong>You’re all caught up</strong><p>Client questions and interview requests appear here.</p></div> : (
                <ul className="followup-list">
                  {[...followups].sort((first, second) => (submissions[first.id].dueAt ?? "").localeCompare(submissions[second.id].dueAt ?? "")).map((candidate) => {
                    const submission = submissions[candidate.id];
                    const latest = submission.events.at(-1);
                    return (
                      <li key={candidate.id}>
                        <ApplicantAvatar candidate={candidate} />
                        <div>
                          <strong>{candidate.name}</strong>
                          <p>{nextActions[submission.status]?.label}</p>
                          {latest?.message && <p className="followup-message">{latest.message}</p>}
                          <p className="followup-context">
                            {job.title}
                            {latest && <> · Updated <time dateTime={latest.at}>{utcDateFormat.format(new Date(latest.at))}</time></>}
                          </p>
                        </div>
                        {submission.dueAt && <DueDate value={submission.dueAt} />}
                        <button
                          className="button secondary"
                          type="button"
                          aria-label={`Open follow-up for ${candidate.name}`}
                          onClick={() => setModal({ kind: "candidate", id: candidate.id })}
                        >
                          Open follow-up
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </main>
      </div>

      {modal?.kind === "job" && <Dialog title="Job requirements" onClose={() => setModal(null)}><div className="dialog-content"><p className="job-dialog-meta">{job.title} · {job.company}</p>{job.requirements.length ? <ul className="requirements">{job.requirements.map(([name, detail], index) => <li key={index}><span className="requirement-icon"><Check size={17} /></span><div><strong>{name}</strong>{detail && <p>{detail}</p>}</div></li>)}</ul> : <p className="note-text">No requirements have been added for this job.</p>}</div></Dialog>}
      {modal?.kind === "preview" && <Dialog title="Client shortlist preview" onClose={() => setModal(null)}><div className="dialog-content"><p className="job-dialog-meta">{job.title} · {job.company}</p>{(selected.length ? selected : published).map((candidate) => <section className="preview-candidate" key={candidate.id}><div className="profile-heading"><ApplicantAvatar candidate={candidate} /><div><h3>{candidate.name}</h3><p>{[candidate.title, candidate.location].filter(Boolean).join(" · ")}</p></div></div><Skills skills={candidate.skills} /><p className="note-text">{submissions[candidate.id].note || "Screening note is pending."}</p></section>)}</div></Dialog>}
      {activeCandidate && <CandidateDialog key={activeCandidate.id} candidate={activeCandidate} submission={submissions[activeCandidate.id]} role={role} readOnly={Boolean(job.archivedAt || activeCandidate.archivedAt)} pending={pending} problem={notice?.kind === "error" ? notice.text : undefined} onClose={() => { setModal(null); setNotice(null); }} onNote={(note, internalNote) => void change({ kind: "note", id: activeCandidate.id, note, internalNote }, "Screening notes saved.")} onAction={(action, message) => decide(activeCandidate, action, message)} />}
      {notice && !modal && <div className="toast" role={notice.kind === "error" ? "alert" : "status"}><span>{notice.kind === "success" ? <Check size={17} /> : <X size={17} />}</span><p>{notice.text}</p><button className="icon-button" type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={17} /></button></div>}
    </div>
  );
}
