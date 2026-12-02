# Offshore Recruiting Portal

This Next.js portal uses Supabase for email and password sign-in, account verification, and password reset. Administrators assign workspace access so recruiters and clients can share candidate shortlists, review feedback, and track follow-ups.

## Set up locally

Use Node.js 22.13 or newer.

```sh
npm ci
npm run dev -- --port 3002
```

Open [Shortlist](http://127.0.0.1:3002). The app starts with an empty SQLite database at `.shortlist/workspace.sqlite`. Create your administrator account on the first visit. The setup form closes once the account is created.

## Add users manually

1. Sign in as the administrator and open [Manage portal](http://127.0.0.1:3002/manage).
2. Select **Create workspace** and enter the workspace name.
3. Select **Add user**. Enter the person's name and email, set a password, and choose their workspace and role. Do this for each recruiter and client who needs access.
4. Use **Add job** and **Add candidate** when you have recruiting records to enter.

Recruiters prepare screening notes and submit candidates for client review. Clients can ask a question, request an interview, or pass. An accepted decision updates the submission and its activity log in the same transaction. Active handoffs are due in 48 hours.

Under **Manage portal**, use **Manage access** to change a user’s role, revoke workspace access, or restore it. Use **Edit job** and **Edit candidate** to correct details or archive records while keeping their activity history. The recruiter’s **Notifications** view shows client questions and interview requests and saves read receipts for each user.

## Invite recruiters and clients

In **Manage portal → Invitations**, select **Invite user** and enter the recipient’s name, email, workspace, and role. The recipient opens the email, verifies the link, and accepts the invitation. New users choose a password before signing in. Existing users sign in with their current password.

Use **Resend invitation** if a link expires or delivery fails, or **Revoke invitation** to cancel it before it’s accepted. Each email address can have one pending invitation at a time. After acceptance, use **Manage access** to update or revoke membership. Email invitations require Supabase and a configured portal URL.

## Verify changes

```sh
npm run build
npm run test:policies
npx playwright install chromium --only-shell
npm run test:e2e
```

The browser tests create their own temporary database, enter accounts and recruiting records through the manual forms, and verify access and the shortlist workflow. Hosted authentication tests use a local Supabase Auth fixture and a test mailbox for password reset, sign-up, email verification, and invitations. The PostgreSQL policy tests use test fixtures in a separate database.

## Deploy with Supabase and Vercel

1. Apply the SQL files in `supabase/migrations` in order. Each migration initializes schema and permissions.
2. Create and confirm the first administrator in the Supabase Auth dashboard, then grant access with your account's email in the SQL editor.

   ```sql
   insert into public.portal_admins (user_id)
   select id from auth.users where email = '<your administrator email>'
   on conflict do nothing;
   ```

3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Set `SUPABASE_SECRET_KEY` as a server-only environment variable for the administrator's account management operations. See `.env.example` for the environment variables.
4. Sign in with the administrator account and create the workspace and other accounts through **Manage portal**. Confirm that a recruiter and client each see their assigned workspace before sharing the hosted URL.

The Supabase app uses each user's session and row-level security for the recruiting workflow. The server checks administrator membership before using its secret key for manual account provisioning.

### Enable sign-up, verification, and password reset

1. Set `SHORTLIST_SITE_URL` to the public origin where users sign in, such as `https://shortlist.example.com`.
2. In Supabase Auth, enable **Allow new users to sign up** and **Confirm email**. Set **Site URL** to the public portal origin and allow that origin with `/verify-email` and `/reset-password/confirm` under **Redirect URLs**.
3. Use [confirm-signup.html](supabase/templates/confirm-signup.html) as the **Confirm signup** email template. Keep the **Reset password** email template's link pointed at `{{ .ConfirmationURL }}`. Open password reset links in the same browser that requested them.
4. Configure Supabase Auth custom SMTP for delivery to portal users. Run sign-up, verification, sign-in, and **Forgot password?** with a test account on the deployed site.

Public sign-up creates a portal account. An administrator grants access to recruiting data by assigning that verified user a workspace membership. Existing self-registered users can be assigned by adding their Supabase user ID to the appropriate `public.memberships` record.

### Enable workspace invitations

1. Apply both invitation migrations in `supabase/migrations` in filename order after the earlier migrations. Use the same server-side `SUPABASE_SECRET_KEY`, `SHORTLIST_SITE_URL`, and SMTP setup as above. Configure custom SMTP before setting the email templates if the project is on Supabase Free.
2. In Supabase Auth **Redirect URLs**, allow `<portal origin>/accept-invitation/*`. In **Email Templates**, use [invite-user.html](supabase/templates/invite-user.html) for **Invite user** and [magic-link.html](supabase/templates/magic-link.html) for **Magic link**. The portal uses the latter when the recipient already has a verified account.
3. Invite a recruiter and a client with test email addresses. Accept each invitation, sign in, and confirm the assigned role and workspace.

Local SQLite mode has no email delivery. To test with a local Supabase stack, set the Supabase variables and `SHORTLIST_SITE_URL=http://127.0.0.1:3002`. Enable email confirmations and allow both callback paths for that origin. The local Supabase inbox captures verification and recovery messages.
