import type { ManagementData } from "../../lib/management";
import { ManageForm } from "./manage-form";

function RecordStatus({ id, archived }: { id: string; archived: boolean }) {
  return <div>
    <label htmlFor={id}>Record status</label>
    <select id={id} name="recordStatus" defaultValue={archived ? "archived" : "active"}>
      <option value="active">Active</option>
      <option value="archived">Archived</option>
    </select>
  </div>;
}

export function UserList({ users }: { users: ManagementData["users"] }) {
  if (!users.length) return <p className="manage-empty">No recruiter or client users yet.</p>;
  return <ul className="manage-list">
    {users.map((user) => {
      const key = `${user.workspaceId}-${user.id}`;
      return <li key={key}>
        <strong>{user.name}</strong>
        <span>{user.email} · {user.role === "recruiter" ? "Recruiter" : "Client"} · {user.company} · {user.enabled ? "Active" : "Access revoked"}</span>
        <ManageForm kind="updateUser" trigger="Manage access" label="Save access">
          <input type="hidden" name="recordId" value={user.id} />
          <input type="hidden" name="workspaceId" value={user.workspaceId} />
          <div>
            <label htmlFor={`role-${key}`}>Role</label>
            <select id={`role-${key}`} name="role" defaultValue={user.role}>
              <option value="recruiter">Recruiter</option><option value="client">Client</option>
            </select>
          </div>
          <div>
            <label htmlFor={`access-${key}`}>Access</label>
            <select id={`access-${key}`} name="access" defaultValue={user.enabled ? "enabled" : "revoked"}>
              <option value="enabled">Enabled</option><option value="revoked">Revoked</option>
            </select>
          </div>
        </ManageForm>
      </li>;
    })}
  </ul>;
}

export function JobList({ jobs }: { jobs: ManagementData["jobs"] }) {
  if (!jobs.length) return <p className="manage-empty">No jobs yet.</p>;
  return <ul className="manage-list">
    {jobs.map((job) => <li key={job.id}>
      <strong>{job.title}</strong><span>{job.company} · {job.archivedAt ? "Archived" : "Active"}</span>
      <ManageForm kind="updateJob" trigger="Edit job" label="Save job">
        <input type="hidden" name="recordId" value={job.id} />
        <div><label htmlFor={`title-${job.id}`}>Job title</label><input id={`title-${job.id}`} name="title" defaultValue={job.title} maxLength={120} required /></div>
        <div><label htmlFor={`code-${job.id}`}>Job code</label><input id={`code-${job.id}`} name="code" defaultValue={job.code} maxLength={40} /></div>
        <div>
          <label htmlFor={`requirements-${job.id}`}>Requirements (optional)</label>
          <textarea id={`requirements-${job.id}`} name="requirements" defaultValue={job.requirements.map(([title]) => title).join("\n")} rows={3} maxLength={3000} />
        </div>
        <RecordStatus id={`state-${job.id}`} archived={Boolean(job.archivedAt)} />
      </ManageForm>
    </li>)}
  </ul>;
}

export function CandidateList({ candidates }: { candidates: ManagementData["candidates"] }) {
  if (!candidates.length) return <p className="manage-empty">No candidates yet.</p>;
  return <ul className="manage-list">
    {candidates.map(({ profile, jobId, jobTitle, archivedAt }) => {
      const key = `${jobId}-${profile.id}`;
      return <li key={key}>
        <strong>{profile.name}</strong><span>{profile.title} · {jobTitle} · {archivedAt ? "Archived" : "Active"}</span>
        <ManageForm kind="updateCandidate" trigger="Edit candidate" label="Save candidate">
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="recordId" value={profile.id} />
          <div><label htmlFor={`name-${key}`}>Name</label><input id={`name-${key}`} name="name" defaultValue={profile.name} maxLength={100} required /></div>
          <div><label htmlFor={`title-${key}`}>Professional title</label><input id={`title-${key}`} name="title" defaultValue={profile.title} maxLength={120} required /></div>
          <div><label htmlFor={`experience-${key}`}>Experience (optional)</label><input id={`experience-${key}`} name="experience" defaultValue={profile.experience} maxLength={40} /></div>
          <div><label htmlFor={`location-${key}`}>Location (optional)</label><input id={`location-${key}`} name="location" defaultValue={profile.location} maxLength={80} /></div>
          <div><label htmlFor={`skills-${key}`}>Skills (optional, comma-separated)</label><input id={`skills-${key}`} name="skills" defaultValue={profile.skills.join(", ")} maxLength={500} /></div>
          <RecordStatus id={`state-${key}`} archived={Boolean(archivedAt)} />
        </ManageForm>
      </li>;
    })}
  </ul>;
}
