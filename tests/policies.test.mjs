import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const recruiter = "11111111-1111-4111-8111-111111111111";
const client = "22222222-2222-4222-8222-222222222222";
const otherClient = "33333333-3333-4333-8333-333333333333";

async function initializeDatabase(db) {
  await db.exec(`
    create role authenticated; create role anon; create role service_role bypassrls;
    create schema auth; create table auth.users (
      id uuid primary key, email text unique, raw_app_meta_data jsonb, email_confirmed_at timestamptz,
      invited_at timestamptz, encrypted_password text
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261128000000_shortlist.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261128000100_manual_management.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261128000200_record_controls.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261202000000_workspace_invitations.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261202000100_invitation_password_setup.sql", import.meta.url), "utf8"));
}

async function actAs(db, user, work) {
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  try { await work(); } finally { await db.exec("reset role"); }
}

test("Supabase migration enforces workspace access and atomic shortlist transitions", async () => {
  const db = new PGlite();
  try {
    await initializeDatabase(db);
    assert.equal((await db.query("select * from clients")).rows.length, 0);
    assert.equal((await db.query("select * from portal_admins")).rows.length, 0);
    await db.query(`insert into auth.users (id, email) values ($1, 'recruiter@shortlist.test'), ($2, 'client@shortlist.test'), ($3, 'second-client@shortlist.test')`, [recruiter, client, otherClient]);
    const seed = await readFile(new URL("./fixtures/recruiting.sql", import.meta.url), "utf8");
    await db.exec(seed);
    await db.exec(seed);
    const addedClient = "44444444-4444-4444-8444-444444444444";
    await db.query("insert into auth.users (id,email,raw_app_meta_data) values ($1,$2,$3::jsonb)", [addedClient, "manual@shortlist.test", JSON.stringify({ shortlist_membership: { workspace_id: "meridian", role: "client", display_name: "Manually added" } })]);
    assert.equal((await db.query("select email from memberships where user_id = $1", [addedClient])).rows[0].email, "manual@shortlist.test");
    await db.exec("set role service_role");
    await db.query("select add_shortlist_candidate($1, $2::jsonb)", ["eng-024", JSON.stringify({ id: "new-draft", name: "Unscreened candidate" })]);
    await db.exec("reset role");
    assert.equal((await db.query("select note from submissions where candidate_id = 'new-draft'")).rows[0].note, "");

    const withUser = (user, work) => actAs(db, user, work);

    const run = (jobId, command) => db.query("select public.change_shortlist($1, $2::jsonb)", [jobId, JSON.stringify(command)]);
    const decision = (id, action, version, message = "") => ({ kind: "decision", id, action, version, message });

    await withUser(client, async () => {
      assert.deepEqual((await db.query("select id from jobs")).rows, [{ id: "eng-024" }]);
      assert.equal((await db.query("select * from candidates")).rows.length, 0);
      assert.deepEqual((await db.query("select candidate_id from submissions order by candidate_id")).rows, [{ candidate_id: "rohan" }, { candidate_id: "sofia" }]);
      await assert.rejects(run("eng-024", { kind: "submit", ids: ["maya"] }), { code: "42501" });
      await assert.rejects(db.query("update public.submissions set status = 'passed'"), { code: "42501" });
      await assert.rejects(db.query("select add_shortlist_candidate('eng-024', '{}'::jsonb)"), { code: "42501" });
    });

    await withUser(recruiter, async () => {
      await run("eng-024", { kind: "note", id: "maya", note: "Shared AWS evidence", internalNote: "Recruiter-only follow-up" });
      await run("eng-024", { kind: "submit", ids: ["maya", "arjun", "maya"] });
      await run("eng-024", { kind: "submit", ids: ["maya", "arjun"] });
      assert.equal((await db.query("select count(*)::int as n from submission_events where candidate_id = 'maya'")).rows[0].n, 1);
      await assert.rejects(run("eng-024", decision("maya", "interview", 1)), { code: "42501" });
    });

    await withUser(client, async () => {
      const { rows: [entry] } = await db.query("select * from submissions where candidate_id = 'maya'");
      assert.equal(entry.note, "Shared AWS evidence");
      assert.equal(entry.public_profile.name, "Maya Rao");
      assert.doesNotMatch(JSON.stringify(entry), /Recruiter-only follow-up/);
      await run("eng-024", decision("maya", "interview", 1));
      await run("eng-024", decision("arjun", "question", 1, "Who owned the AWS deployment?"));
      await assert.rejects(run("eng-024", decision("maya", "interview", 1)), { code: "40001" });
    });

    await withUser(otherClient, async () => {
      assert.deepEqual((await db.query("select id from jobs")).rows, [{ id: "eng-031" }]);
      assert.equal((await db.query("select * from submissions where job_id = 'eng-024'")).rows.length, 0);
      assert.equal((await db.query("select * from submission_events where job_id = 'eng-024'")).rows.length, 0);
      await assert.rejects(run("eng-024", decision("maya", "interview", 1)), { code: "P0002" });
    });

    await withUser(recruiter, async () => {
      await run("eng-024", decision("maya", "arrange", 2, "Monday at 10 a.m. ET"));
      await run("eng-024", decision("arjun", "reply", 2, "Arjun owned one production deployment."));
      const rows = (await db.query("select candidate_id,status,due_at from submissions where candidate_id in ('maya','arjun') order by candidate_id")).rows;
      assert.equal(rows[0].status, "review");
      assert.ok(rows[0].due_at);
      assert.equal(rows[1].status, "arranged");
      assert.equal(rows[1].due_at, null);
    });

    await withUser(client, async () => {
      await assert.rejects(run("eng-024", decision("arjun", "question", 1, "Replay")), { code: "40001" });
      assert.equal((await db.query("select count(*)::int as n from submission_events where candidate_id = 'arjun'")).rows[0].n, 3);
    });

    await withUser(recruiter, async () => {
      const { rows: notifications } = await db.query("select * from shortlist_notifications()");
      const question = notifications.find((entry) => entry.candidateId === "arjun");
      assert.equal(question.read, false);
      const receipt = { kind: "readNotification", jobId: "eng-024", candidateId: "arjun", version: question.version };
      await run("eng-024", receipt);
      await run("eng-024", receipt);
      const { rows: updated } = await db.query("select * from shortlist_notifications()");
      assert.equal(updated.find((entry) => entry.candidateId === "arjun").read, true);
    });
    await db.query("update memberships set enabled = false where user_id = $1", [client]);
    await withUser(client, async () => {
      assert.equal((await db.query("select id from jobs")).rows.length, 0);
      await assert.rejects(run("eng-024", decision("arjun", "pass", 3)), { code: "P0002" });
      await assert.rejects(db.query("select change_shortlist_v1('eng-024', '{}'::jsonb)"), { code: "42501" });
    });
    await db.query("update memberships set enabled = true where user_id = $1", [client]);
    await db.query("update jobs set archived_at = now() where id = 'eng-024'");
    await withUser(client, async () => {
      assert.equal((await db.query("select title from submission_events where candidate_id = 'arjun'")).rows.length, 3);
      await assert.rejects(run("eng-024", decision("arjun", "pass", 3)), { code: "55000" });
    });
  } finally {
    await db.close();
  }
});

test("workspace invitations grant only the intended verified account and preserve existing access", async () => {
  const db = new PGlite();
  const invite = "77777777-7777-4777-8777-777777777777";
  const replacement = "88888888-8888-4888-8888-888888888888";
  const details = (id) => db.query("select * from shortlist_invitation_details($1)", [id]);
  const accept = (id) => db.query("select accept_shortlist_invitation($1)", [id]);
  const create = (id, role) => db.query(`insert into workspace_invitations (id, client_id, email, display_name, role)
    values ($1, 'meridian', 'recruiter@shortlist.test', 'Invited recruiter', $2)`, [id, role]);

  try {
    await initializeDatabase(db);
    await db.query(`insert into auth.users (id, email, email_confirmed_at, invited_at, encrypted_password)
      values ($1, 'recruiter@shortlist.test', null, now(), ''), ($2, 'client@shortlist.test', now(), null, 'set')`, [recruiter, client]);
    await db.exec("insert into clients (id, name, time_zone) values ('meridian', 'Meridian Systems', 'UTC')");
    await db.exec("set role service_role");
    await create(invite, "recruiter");
    await assert.rejects(create(replacement, "client"), { code: "23505" });
    await db.exec("reset role");

    await actAs(db, client, async () => {
      assert.deepEqual((await details(invite)).rows, []);
      await assert.rejects(accept(invite), { code: "P0002" });
      await assert.rejects(db.query("select * from workspace_invitations"), { code: "42501" });
    });
    await actAs(db, recruiter, async () => {
      assert.deepEqual((await details(invite)).rows, []);
      await assert.rejects(accept(invite), { code: "P0002" });
    });
    await db.query("update auth.users set encrypted_password = 'supabase-temporary' where id = $1", [recruiter]);
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [recruiter]);
    await actAs(db, recruiter, async () => {
      assert.deepEqual((await details(invite)).rows, [{ workspace: "Meridian Systems", role: "recruiter", needs_password: true }]);
      await assert.rejects(accept(invite), { code: "P0002" });
      assert.deepEqual((await db.query("select role from memberships")).rows, []);
    });

    await db.query("update auth.users set encrypted_password = 'set' where id = $1", [recruiter]);
    await db.query("update workspace_invitations set expires_at = now() where id = $1", [invite]);
    await actAs(db, recruiter, async () => { await assert.rejects(accept(invite), { code: "P0002" }); });
    await db.query("update workspace_invitations set expires_at = now() + interval '1 day' where id = $1", [invite]);
    await actAs(db, recruiter, async () => {
      assert.equal((await details(invite)).rows[0].needs_password, false);
      await accept(invite);
      assert.deepEqual((await db.query("select client_id, role from memberships")).rows, [{ client_id: "meridian", role: "recruiter" }]);
      await assert.rejects(accept(invite), { code: "P0002" });
    });

    await db.query("update memberships set enabled = false where user_id = $1", [recruiter]);
    await create(replacement, "client");
    await actAs(db, recruiter, async () => { await assert.rejects(accept(replacement), { code: "23505" }); });
    assert.deepEqual((await db.query("select role, enabled from memberships")).rows, [{ role: "recruiter", enabled: false }]);
    assert.equal((await db.query("select accepted_at from workspace_invitations where id = $1", [replacement])).rows[0].accepted_at, null);
    await db.query("update workspace_invitations set revoked_at = now() where id = $1", [replacement]);
    await actAs(db, recruiter, async () => { await assert.rejects(accept(replacement), { code: "P0002" }); });
  } finally {
    await db.close();
  }
});
