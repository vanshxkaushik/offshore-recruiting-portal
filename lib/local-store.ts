import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { applyDecision, notificationTitles, submitShortlist, type Activity, type Candidate, type Command, type Job, type Notification, type Role, type Status, type Submission, type Workspace } from "../app/workflow";
import { preserveRequirementNotes, type Credentials, type ManagementCommand, type ManagementData } from "./management";
import { PortalError } from "./portal-errors";

export const localCookie = "shortlist_session";
export const sessionSeconds = 8 * 60 * 60;

type Row = Record<string, string | number | null>;
type User = { id: string; name: string };
type Access = { job: Job; role: Role };

const schemaVersion = 1;
const cache = globalThis as typeof globalThis & { shortlistDatabase?: { path: string; db: DatabaseSync; version: number } };

function database() {
  const path = resolve(/* turbopackIgnore: true */ process.env.SHORTLIST_LOCAL_DB || ".shortlist/workspace.sqlite");
  const existing = cache.shortlistDatabase?.path === path ? cache.shortlistDatabase : undefined;
  if (existing?.version === schemaVersion) return existing.db;
  mkdirSync(dirname(path), { recursive: true });
  const db = existing?.db ?? new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS administrators (user_id TEXT PRIMARY KEY REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, time_zone TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memberships (user_id TEXT REFERENCES users(id), client_id TEXT REFERENCES clients(id), role TEXT NOT NULL CHECK (role IN ('recruiter','client')), PRIMARY KEY (user_id, client_id));
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS candidates (job_id TEXT REFERENCES jobs(id), id TEXT, profile TEXT NOT NULL, internal_note TEXT NOT NULL, PRIMARY KEY (job_id, id));
    CREATE TABLE IF NOT EXISTS submissions (
      job_id TEXT, candidate_id TEXT, note TEXT NOT NULL, status TEXT NOT NULL, due_at TEXT, public_profile TEXT,
      PRIMARY KEY (job_id, candidate_id), FOREIGN KEY (job_id, candidate_id) REFERENCES candidates(job_id, id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS submission_events (
      sequence INTEGER PRIMARY KEY, job_id TEXT NOT NULL, candidate_id TEXT NOT NULL, actor TEXT NOT NULL, title TEXT NOT NULL, happened_at TEXT NOT NULL, message TEXT,
      FOREIGN KEY (job_id, candidate_id) REFERENCES submissions(job_id, candidate_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS events_submission ON submission_events(job_id, candidate_id, sequence);
  `);

  transaction(db, () => {
    if (Number(one(db, "PRAGMA user_version")?.user_version) >= schemaVersion) return;
    db.exec(`
      ALTER TABLE memberships ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1));
      ALTER TABLE jobs ADD COLUMN archived_at TEXT;
      ALTER TABLE candidates ADD COLUMN archived_at TEXT;
      CREATE TABLE notification_reads (
        user_id TEXT NOT NULL REFERENCES users(id), event_id INTEGER NOT NULL REFERENCES submission_events(sequence),
        PRIMARY KEY (user_id, event_id)
      );
      PRAGMA user_version = 1;
    `);
  });
  cache.shortlistDatabase = { path, db, version: schemaVersion };
  return db;
}

function one(db: DatabaseSync, query: string, ...bindings: SQLInputValue[]) {
  return db.prepare(query).get(...bindings) as Row | undefined;
}

function all(db: DatabaseSync, query: string, ...bindings: SQLInputValue[]) {
  return db.prepare(query).all(...bindings) as Row[];
}

function run(db: DatabaseSync, query: string, ...bindings: SQLInputValue[]) {
  return db.prepare(query).run(...bindings);
}

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function addEvent(db: DatabaseSync, jobId: string, candidateId: string, event: Activity) {
  run(db, `INSERT INTO submission_events (job_id, candidate_id, actor, title, happened_at, message) VALUES (?, ?, ?, ?, ?, ?)`,
    jobId, candidateId, event.actor, event.title, event.at, event.message ?? null);
}

function insertUser(db: DatabaseSync, id: string, { email, name, password }: Credentials) {
  if (one(db, "SELECT id FROM users WHERE email = ?", email)) throw new PortalError(409, "An account already exists for that email address.");
  const salt = randomBytes(16).toString("hex");
  run(db, "INSERT INTO users VALUES (?, ?, ?, ?, ?)", id, email, name, salt, scryptSync(password, salt, 32).toString("hex"));
}

export function localSetupComplete() {
  return Boolean(one(database(), "SELECT user_id FROM administrators LIMIT 1"));
}

export function createLocalAdministrator(credentials: Credentials) {
  const db = database();
  transaction(db, () => {
    if (one(db, "SELECT user_id FROM administrators LIMIT 1")) throw new PortalError(409, "The administrator account has already been created. Sign in to continue.");
    const id = randomUUID();
    insertUser(db, id, credentials);
    run(db, "INSERT INTO administrators VALUES (?)", id);
  });
}

export function localIsAdmin(user: User) {
  return Boolean(one(database(), "SELECT user_id FROM administrators WHERE user_id = ?", user.id));
}

export function localManagementData(user: User): ManagementData {
  if (!localIsAdmin(user)) throw new PortalError(403, "Administrator access is required.");
  const db = database();
  return {
    workspaces: all(db, "SELECT id, name FROM clients ORDER BY name").map((row) => ({ id: String(row.id), name: String(row.name) })),
    jobs: all(db, "SELECT data, archived_at FROM jobs ORDER BY archived_at IS NOT NULL, rowid").map(jobFromRow),
    users: all(db, `SELECT users.id, users.email, users.name, memberships.role, memberships.enabled,
      memberships.client_id AS workspace_id, clients.name AS company
      FROM memberships JOIN users ON memberships.user_id = users.id JOIN clients ON clients.id = memberships.client_id
      ORDER BY users.name`).map((row) => ({
        id: String(row.id), email: String(row.email), name: String(row.name), role: row.role as Role,
        company: String(row.company), workspaceId: String(row.workspace_id), enabled: Boolean(row.enabled),
      })),
    candidates: all(db, `SELECT c.profile, c.job_id, j.data, c.archived_at FROM candidates c JOIN jobs j ON j.id = c.job_id
      ORDER BY c.archived_at IS NOT NULL, j.rowid, c.rowid`).map((row) => ({
        profile: JSON.parse(String(row.profile)), jobId: String(row.job_id), jobTitle: (JSON.parse(String(row.data)) as Job).title,
        archivedAt: row.archived_at as string | null,
      })),
  };
}

export function changeLocalManagement(user: User, command: ManagementCommand) {
  if (!localIsAdmin(user)) throw new PortalError(403, "Administrator access is required.");
  const db = database();
  transaction(db, () => {
    if (command.kind === "updateUser") {
      const result = run(db, "UPDATE memberships SET role = ?, enabled = ? WHERE user_id = ? AND client_id = ?",
        command.role, Number(command.enabled), command.id, command.workspaceId);
      if (!result.changes) throw new PortalError(404, "This user could not be found.");
      if (!command.enabled) run(db, `DELETE FROM sessions WHERE user_id = ?
        AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = ? AND enabled = 1)
        AND NOT EXISTS (SELECT 1 FROM administrators WHERE user_id = ?)`, command.id, command.id, command.id);
      return;
    }
    if (command.kind === "updateJob") {
      const current = one(db, "SELECT data, archived_at FROM jobs WHERE id = ?", command.job.id);
      if (!current) throw new PortalError(404, "This job could not be found.");
      const { company, requirements } = jobFromRow(current);
      const data = { ...command.job, company, requirements: preserveRequirementNotes(requirements, command.job.requirements) };
      run(db, `UPDATE jobs SET data = ?, archived_at = CASE WHEN ? THEN coalesce(archived_at, ?) ELSE NULL END WHERE id = ?`,
        JSON.stringify(data), Number(command.archived), new Date().toISOString(), data.id);
      return;
    }
    if (command.kind === "updateCandidate") {
      const { profile, jobId } = command;
      const result = run(db, `UPDATE candidates SET profile = ?, archived_at = CASE WHEN ? THEN coalesce(archived_at, ?) ELSE NULL END
        WHERE job_id = ? AND id = ?`, JSON.stringify(profile), Number(command.archived), new Date().toISOString(), jobId, profile.id);
      if (!result.changes) throw new PortalError(404, "This candidate could not be found.");
      run(db, "UPDATE submissions SET public_profile = ? WHERE job_id = ? AND candidate_id = ? AND status <> 'draft'",
        JSON.stringify(profile), jobId, profile.id);
      return;
    }
    if (command.kind === "workspace") {
      run(db, "INSERT INTO clients VALUES (?, ?, ?)", command.id, command.name, command.timeZone);
    } else if (command.kind === "candidate") {
      if (!one(db, "SELECT id FROM jobs WHERE id = ? AND archived_at IS NULL", command.jobId)) throw new PortalError(409, "Select an active job.");
      run(db, "INSERT INTO candidates (job_id, id, profile, internal_note) VALUES (?, ?, ?, '')", command.jobId, command.profile.id, JSON.stringify(command.profile));
      run(db, "INSERT INTO submissions VALUES (?, ?, '', 'draft', NULL, NULL)", command.jobId, command.profile.id);
    } else {
      const workspace = one(db, "SELECT name FROM clients WHERE id = ?", command.workspaceId);
      if (!workspace) throw new PortalError(404, "Select an existing workspace.");
      if (command.kind === "job") {
        const job: Job = { ...command.job, company: String(workspace.name) };
        run(db, "INSERT INTO jobs (id, client_id, data) VALUES (?, ?, ?)", job.id, command.workspaceId, JSON.stringify(job));
      } else {
        insertUser(db, command.id, command.credentials);
        run(db, "INSERT INTO memberships (user_id, client_id, role) VALUES (?, ?, ?)", command.id, command.workspaceId, command.role);
      }
    }
  });
}

function sessionHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const activeUser = `(EXISTS (SELECT 1 FROM administrators WHERE user_id = users.id)
  OR EXISTS (SELECT 1 FROM memberships WHERE user_id = users.id AND enabled = 1))`;

export function startLocalSession(email: string, password: string) {
  const db = database();
  const account = one(db, `SELECT id, salt, password_hash FROM users WHERE email = ? AND ${activeUser}`, email.toLowerCase());
  const actual = scryptSync(password, String(account?.salt ?? "shortlist-unknown-account"), 32);
  const expected = Buffer.from(String(account?.password_hash ?? "00".repeat(32)), "hex");
  if (!timingSafeEqual(actual, expected) || !account) return null;
  const token = randomBytes(32).toString("hex");
  run(db, "DELETE FROM sessions WHERE expires_at <= ?", Date.now());
  run(db, "INSERT INTO sessions VALUES (?, ?, ?)", sessionHash(token), account.id, Date.now() + sessionSeconds * 1000);
  return token;
}

export function localUser(token?: string): User | null {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const user = one(database(), `SELECT users.id, users.name FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE hash = ? AND expires_at > ? AND ${activeUser}`, sessionHash(token), Date.now());
  return user ? { id: String(user.id), name: String(user.name) } : null;
}

export function endLocalSession(token?: string) {
  if (token) run(database(), "DELETE FROM sessions WHERE hash = ?", sessionHash(token));
}

function access(db: DatabaseSync, user: User, jobId?: string): Access | null {
  const base = `SELECT jobs.data, jobs.archived_at, memberships.role FROM jobs JOIN memberships ON memberships.client_id = jobs.client_id
    WHERE memberships.user_id = ? AND memberships.enabled = 1`;
  const row = jobId ? one(db, `${base} AND jobs.id = ?`, user.id, jobId) : one(db, `${base} ORDER BY jobs.archived_at IS NOT NULL, jobs.rowid LIMIT 1`, user.id);
  return row ? { job: jobFromRow(row), role: row.role as Role } : null;
}

function jobFromRow(row: Row) {
  const { id, title, company, code, requirements } = JSON.parse(String(row.data)) as Job;
  return { id, title, company, code, requirements, archivedAt: row.archived_at as string | null };
}

function readNotifications(db: DatabaseSync, user: User) {
  return all(db, `SELECT e.job_id, e.candidate_id, e.sequence, e.title, e.happened_at, e.message,
    json_extract(j.data, '$.title') AS job_title, json_extract(c.profile, '$.name') AS candidate_name, r.user_id IS NOT NULL AS seen
    FROM submission_events e JOIN jobs j ON j.id = e.job_id
    JOIN candidates c ON c.job_id = e.job_id AND c.id = e.candidate_id
    JOIN memberships m ON m.client_id = j.client_id
    LEFT JOIN notification_reads r ON r.user_id = m.user_id AND r.event_id = e.sequence
    WHERE m.user_id = ? AND m.enabled = 1 AND m.role = 'recruiter' AND e.actor = 'client' AND e.title IN (?, ?)
    ORDER BY seen, e.sequence DESC LIMIT 50`, user.id, ...notificationTitles).map((row): Notification => ({
      jobId: String(row.job_id), jobTitle: String(row.job_title), candidateId: String(row.candidate_id), candidateName: String(row.candidate_name),
      version: Number(row.sequence), title: String(row.title), at: String(row.happened_at), message: row.message as string | null, read: Boolean(row.seen),
    }));
}

function markNotification(db: DatabaseSync, user: User, command: Extract<Command, { kind: "readNotification" }>) {
  run(db, `INSERT OR IGNORE INTO notification_reads (user_id, event_id)
    SELECT m.user_id, e.sequence FROM submission_events e JOIN jobs j ON j.id = e.job_id
    JOIN memberships m ON m.client_id = j.client_id
    WHERE m.user_id = ? AND m.role = 'recruiter' AND m.enabled = 1 AND e.job_id = ? AND e.candidate_id = ? AND e.sequence = ?
      AND e.actor = 'client' AND e.title IN (?, ?)`, user.id, command.jobId, command.candidateId, command.version, ...notificationTitles);
}

function workspaceData(db: DatabaseSync, user: User, { job, role }: Access): Workspace {
  const rows = role === "recruiter"
    ? all(db, `SELECT s.*, c.profile, c.internal_note, c.archived_at FROM submissions s JOIN candidates c ON c.job_id = s.job_id AND c.id = s.candidate_id
       WHERE s.job_id = ? ORDER BY c.rowid`, job.id)
    : all(db, `SELECT s.*, s.public_profile AS profile, c.archived_at FROM submissions s JOIN candidates c ON c.job_id = s.job_id AND c.id = s.candidate_id
       WHERE s.job_id = ? AND s.status <> 'draft' ORDER BY s.candidate_id`, job.id);

  const eventsByCandidate = new Map<string, Activity[]>();
  for (const row of all(db, "SELECT * FROM submission_events WHERE job_id = ? ORDER BY sequence", job.id)) {
    const id = String(row.candidate_id);
    const activity: Activity = { actor: row.actor as Role, title: String(row.title), at: String(row.happened_at) };
    if (row.message) activity.message = String(row.message);
    const events = eventsByCandidate.get(id) ?? [];
    events.push(activity);
    eventsByCandidate.set(id, events);
  }

  const candidates: Candidate[] = [];
  const submissions: Record<string, Submission> = {};
  for (const row of rows) {
    const candidate = JSON.parse(String(row.profile)) as Candidate;
    if (role === "recruiter") candidate.internalNote = String(row.internal_note);
    candidate.archivedAt = row.archived_at as string | null;
    candidates.push(candidate);
    submissions[candidate.id] = { note: String(row.note), status: row.status as Status, dueAt: row.due_at as string | null, events: eventsByCandidate.get(candidate.id) ?? [] };
  }
  const jobs = all(db, `SELECT jobs.data, jobs.archived_at FROM jobs JOIN memberships ON memberships.client_id = jobs.client_id
    WHERE memberships.user_id = ? AND memberships.enabled = 1 ORDER BY jobs.archived_at IS NOT NULL, jobs.rowid`, user.id)
    .map(jobFromRow).map(({ id, title, company, archivedAt }) => ({ id, title, company, archivedAt }));
  return { job, jobs, role, userName: user.name, candidates, submissions, notifications: role === "recruiter" ? readNotifications(db, user) : [] };
}

export function localWorkspace(user: User, jobId?: string) {
  const db = database();
  const permission = access(db, user, jobId);
  return permission ? workspaceData(db, user, permission) : null;
}

export function changeLocalWorkspace(user: User, jobId: string, command: Command): Workspace {
  const db = database();
  return transaction(db, () => {
    const permission = access(db, user, jobId);
    if (!permission) throw new PortalError(404, "This workspace could not be found.");
    const { role } = permission;
    if (command.kind !== "decision" && role !== "recruiter") throw new PortalError(403, "This action is available to recruiters.");
    if (command.kind === "readNotification") {
      markNotification(db, user, command);
      return workspaceData(db, user, permission);
    }
    if (permission.job.archivedAt) throw new PortalError(409, "This job is archived and available for review only.");
    const targeted = command.kind === "submit" ? command.ids : [command.id];
    if (one(db, `SELECT id FROM candidates WHERE job_id = ? AND id IN (SELECT value FROM json_each(?)) AND archived_at IS NOT NULL`, jobId, JSON.stringify(targeted))) {
      throw new PortalError(409, "An archived candidate can only be reviewed.");
    }

    if (command.kind === "note") {
      const changed = run(db, "UPDATE submissions SET note = ? WHERE job_id = ? AND candidate_id = ? AND status = 'draft'", command.note, jobId, command.id);
      if (!changed.changes) throw new PortalError(409, "Only draft candidates can be edited.");
      run(db, "UPDATE candidates SET internal_note = ? WHERE job_id = ? AND id = ?", command.internalNote, jobId, command.id);
    } else {
      const { submissions } = workspaceData(db, user, permission);
      if (command.kind === "submit") {
        if (command.ids.some((id) => submissions[id]?.status === "draft" && !submissions[id].note.trim())) {
          throw new PortalError(400, "Add a screening note for every selected candidate.");
        }
        const updated = submitShortlist({ selected: command.ids, submissions });
        for (const id of command.ids) {
          const entry = updated.submissions[id];
          if (submissions[id]?.status !== "draft" || entry?.status !== "review") continue;
          run(db, `UPDATE submissions SET status = ?, due_at = ?, public_profile =
            (SELECT profile FROM candidates WHERE job_id = ? AND id = ?) WHERE job_id = ? AND candidate_id = ?`, entry.status, entry.dueAt, jobId, id, jobId, id);
          addEvent(db, jobId, id, entry.events[0]);
        }
      } else {
        const draft = { selected: [], submissions };
        const current = submissions[command.id];
        if (!current) throw new PortalError(404, "This submission could not be found.");
        if (current.events.length !== command.version) throw new PortalError(409, "The submission changed. Refresh and try again.");
        const updated = applyDecision(draft, command.id, role, command.action, command.message);
        if (updated === draft) throw new PortalError(409, "This action is no longer available.");
        const entry = updated.submissions[command.id];
        run(db, "UPDATE submissions SET status = ?, due_at = ? WHERE job_id = ? AND candidate_id = ?", entry.status, entry.dueAt, jobId, command.id);
        addEvent(db, jobId, command.id, entry.events[entry.events.length - 1]);
      }
    }
    return workspaceData(db, user, permission);
  });
}
