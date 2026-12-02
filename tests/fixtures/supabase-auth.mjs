import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const origin = "http://127.0.0.1:3109";
const callback = "http://127.0.0.1:3108/reset-password/confirm";
const verificationCallback = "http://127.0.0.1:3108/verify-email";
const verificationTemplate = readFileSync(new URL("../../supabase/templates/confirm-signup.html", import.meta.url), "utf8");
const invitationTemplates = {
  invite: readFileSync(new URL("../../supabase/templates/invite-user.html", import.meta.url), "utf8"),
  magiclink: readFileSync(new URL("../../supabase/templates/magic-link.html", import.meta.url), "utf8"),
};
const accounts = new Map();
const messages = new Map();
const codes = new Map();
const sessions = new Map();
const verificationMessages = new Map();
const verificationTokens = new Map();
const invitationMessages = new Map();
const invitationTokens = new Map();
const invitations = new Map();
const memberships = [];
const workspaces = [{ id: "meridian", name: "Meridian Systems" }, { id: "harbor", name: "Harbor Labs" }];
const jobs = workspaces.map(({ id, name }) => ({
  id: `${id}-engineer`, client_id: id, title: `${name} Engineer`, code: id.toUpperCase(), requirements: [], archived_at: null, clients: { name },
}));

function createAccount(email, password, metadata = {}, confirmed = false) {
  const user = { id: randomUUID(), email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: metadata };
  if (confirmed) user.email_confirmed_at = new Date().toISOString();
  const account = { user, password };
  accounts.set(email, account);
  return account;
}

createAccount("recovery@portal.test", "Portal-Original-Test-2026!", {}, true);
createAccount("verified-existing@portal.test", "Portal-Verified-Test-2026!", {}, true);
createAccount("invitation-existing@portal.test", "Portal-Existing-Test-2026!", {}, true);
const administrator = createAccount("admin@portal.test", "Portal-Admin-Test-2026!", {}, true);

function sendVerification(account) {
  verificationTokens.delete(account.verificationToken);
  const token = randomUUID();
  account.verificationToken = token;
  verificationTokens.set(token, { account, expiresAt: Date.now() + 3600_000 });
  const html = verificationTemplate.replace("{{ .RedirectTo }}", verificationCallback).replace("{{ .TokenHash }}", token);
  const link = html.match(/href="([^"]+)"/)?.[1];
  const inbox = verificationMessages.get(account.user.email) ?? [];
  verificationMessages.set(account.user.email, [...inbox, { link }]);
}

function inviteByEmail(response, account, redirectTo, type) {
  const destination = URL.parse(redirectTo ?? "");
  if (destination?.origin !== "http://127.0.0.1:3108" || !/^\/accept-invitation\/[a-f0-9-]{36}$/.test(destination.pathname)) {
    return fail(response, "invalid_redirect_url");
  }
  invitationTokens.delete(account.invitationToken);
  const token = randomUUID();
  account.invitationToken = token;
  invitationTokens.set(token, { account, type });
  const html = invitationTemplates[type].replace("{{ .RedirectTo }}", redirectTo).replace("{{ .TokenHash }}", token);
  const link = html.match(/href="([^"]+)"/)?.[1].replaceAll("&amp;", "&");
  const inbox = invitationMessages.get(account.user.email) ?? [];
  invitationMessages.set(account.user.email, [...inbox, link]);
  return send(response, type === "invite" ? account.user : {});
}

function send(response, body, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" }).end(JSON.stringify(body));
}

function fail(response, code, status = 400) {
  send(response, { code, message: code }, status);
}

function redirect(response, location) {
  response.writeHead(302, { Location: location }).end();
}

function issueSession(account, recovery = false) {
  const { user } = account;
  const sessionId = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const payload = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, aud: user.aud, exp: expiresAt, session_id: sessionId })}`;
  const accessToken = `${payload}.${createHmac("sha256", "portal-test-signing-key").update(payload).digest("base64url")}`;
  sessions.set(accessToken, { account, recovery });
  return { access_token: accessToken, refresh_token: randomUUID(), expires_in: 3600, expires_at: expiresAt, token_type: "bearer", user };
}

const server = createServer(async (request, response) => {
  try {
    const { pathname, searchParams } = new URL(request.url, origin);
    const route = `${request.method} ${pathname}`;
    if (route === "GET /health") return send(response, {});
    if (route === "GET /mailbox") return send(response, [...messages.keys()].map((token) => `${origin}/auth/v1/verify?token=${token}`));
    if (route === "GET /mailbox/verification") return send(response, verificationMessages.get(searchParams.get("email")) ?? []);
    if (route === "GET /mailbox/invitations") return send(response, invitationMessages.get(searchParams.get("email")) ?? []);
    if (route === "POST /mailbox/verification/expire") {
      const pending = verificationTokens.get(searchParams.get("token_hash"));
      if (!pending) return fail(response, "not_found", 404);
      pending.expiresAt = 0;
      return send(response, {});
    }

    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
    const accessToken = request.headers.authorization?.replace(/^Bearer /, "");
    const session = sessions.get(accessToken);
    const account = accounts.get(body.email);
    const isService = request.headers.apikey === "shortlist-test-service-key";
    const signedIn = session && !session.recovery;

    switch (route) {
      case "GET /auth/v1/settings":
        return send(response, { external: { email: true }, disable_signup: false, mailer_autoconfirm: false });
      case "POST /auth/v1/signup": {
        if (searchParams.get("redirect_to") !== verificationCallback || body.code_challenge_method !== "s256" || !body.code_challenge) {
          return fail(response, "validation_failed");
        }
        const registered = account ?? createAccount(body.email, body.password, body.data);
        if (!registered.user.email_confirmed_at) sendVerification(registered);
        return send(response, registered.user);
      }
      case "POST /auth/v1/resend":
        if (searchParams.get("redirect_to") !== verificationCallback || body.type !== "signup") return fail(response, "validation_failed");
        if (account && !account.user.email_confirmed_at) sendVerification(account);
        return send(response, {});
      case "POST /auth/v1/invite":
        if (!isService) return fail(response, "not_admin", 403);
        if (account?.user.email_confirmed_at) return fail(response, "email_exists", 422);
        return inviteByEmail(response, account ?? createAccount(body.email, null), searchParams.get("redirect_to"), "invite");
      case "POST /auth/v1/otp":
        if (!account?.user.email_confirmed_at || body.create_user !== false) return fail(response, "validation_failed");
        return inviteByEmail(response, account, searchParams.get("redirect_to"), "magiclink");
      case "POST /auth/v1/verify": {
        if (body.type === "invite" || body.type === "magiclink") {
          const delivery = invitationTokens.get(body.token_hash);
          if (!delivery || delivery.type !== body.type) return fail(response, "otp_expired", 403);
          invitationTokens.delete(body.token_hash);
          delivery.account.user.email_confirmed_at ??= new Date().toISOString();
          return send(response, issueSession(delivery.account));
        }
        const pending = verificationTokens.get(body.token_hash);
        if (body.type !== "signup" || !pending || pending.expiresAt <= Date.now()) return fail(response, "otp_expired", 403);
        verificationTokens.delete(body.token_hash);
        pending.account.user.email_confirmed_at = new Date().toISOString();
        return send(response, issueSession(pending.account));
      }
      case "POST /auth/v1/recover": {
        if (searchParams.get("redirect_to") !== callback || body.code_challenge_method !== "s256" || !body.code_challenge) {
          return fail(response, "validation_failed");
        }
        if (body.email === "rate-limited@portal.test") return fail(response, "over_email_send_rate_limit", 429);
        if (account) messages.set(randomUUID(), { account, challenge: body.code_challenge });
        return send(response, {});
      }
      case "GET /auth/v1/verify": {
        const token = searchParams.get("token");
        const message = messages.get(token);
        if (!message) return redirect(response, `${callback}?error=access_denied&error_code=otp_expired`);
        messages.delete(token);
        const code = randomUUID();
        codes.set(code, message);
        return redirect(response, `${callback}?code=${code}`);
      }
      case "POST /auth/v1/token": {
        if (searchParams.get("grant_type") === "pkce") {
          const recovery = codes.get(body.auth_code);
          const verified = body.code_verifier && createHash("sha256").update(body.code_verifier).digest("base64url");
          if (!recovery || recovery.challenge !== verified) return fail(response, "flow_state_not_found");
          codes.delete(body.auth_code);
          return send(response, issueSession(recovery.account, true));
        }
        if (searchParams.get("grant_type") === "password" && account && body.password === account.password) {
          if (!account.user.email_confirmed_at) return fail(response, "email_not_confirmed");
          return send(response, issueSession(account));
        }
        return fail(response, "invalid_credentials");
      }
      case "GET /auth/v1/user":
        return session ? send(response, session.account.user) : fail(response, "session_not_found", 401);
      case "PUT /auth/v1/user":
        if (!session || (!session.recovery && session.account.password)) return fail(response, "session_not_found", 401);
        if (body.password === session.account.password) return fail(response, "same_password", 422);
        session.account.password = body.password;
        for (const [token, current] of sessions) if (token !== accessToken && current.account === session.account) sessions.delete(token);
        return send(response, session.account.user);
      case "POST /auth/v1/logout":
        sessions.delete(accessToken);
        return response.writeHead(204).end();
      case "GET /rest/v1/portal_admins":
        return signedIn ? send(response, session.account === administrator ? [{ user_id: administrator.user.id }] : []) : fail(response, "session_not_found", 401);
      case "GET /rest/v1/clients":
        return isService ? send(response, workspaces) : fail(response, "permission_denied", 403);
      case "GET /rest/v1/jobs": {
        if (isService) return send(response, jobs);
        if (!signedIn) return fail(response, "session_not_found", 401);
        const visibleJobs = jobs.filter((job) => memberships.some((member) => member.user_id === session.account.user.id && member.client_id === job.client_id));
        return send(response, searchParams.has("limit") ? visibleJobs.slice(0, 1) : visibleJobs);
      }
      case "GET /rest/v1/memberships":
        if (isService) return send(response, memberships);
        if (!signedIn) return fail(response, "session_not_found", 401);
        return send(response, memberships.filter((member) => member.user_id === session.account.user.id && `eq.${member.client_id}` === searchParams.get("client_id")));
      case "GET /rest/v1/candidates":
      case "GET /rest/v1/submissions":
      case "POST /rest/v1/rpc/shortlist_notifications":
        return isService || signedIn ? send(response, []) : fail(response, "session_not_found", 401);
      case "GET /rest/v1/workspace_invitations":
        if (!isService) return fail(response, "permission_denied", 403);
        return send(response, [...invitations.values()].filter((entry) => !entry.accepted_at && !entry.revoked_at));
      case "POST /rest/v1/workspace_invitations": {
        if (!isService) return fail(response, "permission_denied", 403);
        if ([...invitations.values()].some((entry) => entry.email === body.email && !entry.accepted_at && !entry.revoked_at)) return fail(response, "23505", 409);
        const workspace = workspaces.find(({ id }) => id === body.client_id);
        if (!workspace) return fail(response, "23503", 409);
        invitations.set(body.id, { ...body, clients: { name: workspace.name }, expires_at: new Date(Date.now() + 86400_000).toISOString() });
        return response.writeHead(201).end();
      }
      case "PATCH /rest/v1/workspace_invitations": {
        if (!isService) return fail(response, "permission_denied", 403);
        const entry = invitations.get(searchParams.get("id")?.slice(3));
        if (!entry || entry.accepted_at || entry.revoked_at) return send(response, []);
        Object.assign(entry, body);
        return send(response, [{ email: entry.email }]);
      }
      case "POST /rest/v1/rpc/shortlist_invitation_details":
      case "POST /rest/v1/rpc/accept_shortlist_invitation": {
        if (!signedIn) return fail(response, "permission_denied", 403);
        const entry = invitations.get(body.p_id);
        const eligible = entry && entry.email === session.account.user.email && !entry.accepted_at && !entry.revoked_at && Date.parse(entry.expires_at) > Date.now();
        if (pathname.endsWith("details")) {
          return send(response, eligible ? [{ workspace: entry.clients.name, role: entry.role, needs_password: !session.account.password }] : []);
        }
        if (!eligible || !session.account.password) return fail(response, "P0002", 404);
        if (memberships.some((member) => member.user_id === session.account.user.id && member.client_id === entry.client_id)) return fail(response, "23505", 409);
        entry.accepted_at = new Date().toISOString();
        memberships.push({ user_id: session.account.user.id, client_id: entry.client_id, role: entry.role, email: entry.email,
          display_name: entry.display_name, enabled: true, clients: entry.clients });
        return response.writeHead(204).end();
      }
      default:
        return fail(response, "not_found", 404);
    }
  } catch (error) {
    console.error(error);
    fail(response, "unexpected_failure", 500);
  }
});

server.listen(3109, "127.0.0.1");
