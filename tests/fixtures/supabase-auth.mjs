import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const origin = "http://127.0.0.1:3109";
const callback = "http://127.0.0.1:3108/reset-password/confirm";
const verificationCallback = "http://127.0.0.1:3108/verify-email";
const verificationTemplate = readFileSync(new URL("../../supabase/templates/confirm-signup.html", import.meta.url), "utf8");
const accounts = new Map();
const messages = new Map();
const codes = new Map();
const sessions = new Map();
const verificationMessages = new Map();
const verificationTokens = new Map();

function createAccount(email, password, metadata = {}, confirmed = false) {
  const user = { id: randomUUID(), email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: metadata };
  if (confirmed) user.email_confirmed_at = new Date().toISOString();
  const account = { user, password };
  accounts.set(email, account);
  return account;
}

createAccount("recovery@portal.test", "Portal-Original-Test-2026!", {}, true);
createAccount("verified-existing@portal.test", "Portal-Verified-Test-2026!", {}, true);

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
      case "POST /auth/v1/verify": {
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
        if (!session?.recovery) return fail(response, "session_not_found", 401);
        if (body.password === session.account.password) return fail(response, "same_password", 422);
        session.account.password = body.password;
        for (const [token, current] of sessions) if (token !== accessToken && current.account === session.account) sessions.delete(token);
        return send(response, session.account.user);
      case "POST /auth/v1/logout":
        sessions.delete(accessToken);
        return response.writeHead(204).end();
      case "GET /rest/v1/portal_admins":
      case "GET /rest/v1/jobs":
        return session && !session.recovery ? send(response, []) : fail(response, "session_not_found", 401);
      default:
        return fail(response, "not_found", 404);
    }
  } catch (error) {
    console.error(error);
    fail(response, "unexpected_failure", 500);
  }
});

server.listen(3109, "127.0.0.1");
