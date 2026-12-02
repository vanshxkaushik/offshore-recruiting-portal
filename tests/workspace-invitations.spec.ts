import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const mailbox = "http://127.0.0.1:3109/mailbox/invitations";
const newPassword = "Portal-Invited-Test-2026!";
const unavailable = "This invitation has expired or is no longer available.";

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function openManagement(page: Page) {
  await page.goto("/manage");
  await signIn(page, "admin@portal.test", "Portal-Admin-Test-2026!");
  await expect(page.getByRole("heading", { name: "Manage portal" })).toBeVisible();
  return page.getByRole("region", { name: "Invitations" });
}

async function sendInvitation(page: Page, email: string, role: "recruiter" | "client") {
  const panel = page.getByRole("region", { name: "Invitations" });
  const nameInput = panel.getByLabel("Name", { exact: true });
  if (!await nameInput.isVisible()) await panel.getByText("Invite user", { exact: true }).click();
  await nameInput.fill(`Invited ${role}`);
  await panel.getByLabel("Email address").fill(email);
  await panel.getByLabel("Role", { exact: true }).selectOption(role);
  await panel.getByLabel("Workspace", { exact: true }).selectOption(role === "recruiter" ? "meridian" : "harbor");
  await panel.getByRole("button", { name: "Send invitation" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Invitation sent." })).toBeVisible();
}

async function invitationLinks(request: APIRequestContext, email: string): Promise<string[]> {
  const response = await request.get(mailbox, { params: { email } });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

for (const role of ["recruiter", "client"] as const) {
  test(`a new ${role} accepts an email invitation and signs in to their workspace`, async ({ page, browser, request, baseURL }) => {
    const email = `${role}-${randomUUID()}@portal.test`;
    const panel = await openManagement(page);
    await sendInvitation(page, email, role);
    await expect(panel.getByRole("listitem").filter({ hasText: email })).toContainText("Pending");
    const [link] = await invitationLinks(request, email);

    const recipientBrowser = await browser.newContext({ baseURL });
    try {
      const recipient = await recipientBrowser.newPage();
      await recipient.goto(link);
      await expect(recipient.getByRole("heading", { name: "Workspace invitation" })).toBeVisible();
      await recipient.reload();
      await recipient.getByRole("button", { name: "Continue" }).click();
      await expect(recipient).toHaveURL(/\/accept-invitation\/[a-f0-9-]+$/);
      await expect(recipient.getByText(`as a ${role}`, { exact: false })).toBeVisible();
      const workspaceProbe = await recipientBrowser.newPage();
      await workspaceProbe.goto("/");
      await expect(workspaceProbe).toHaveURL(/\/sign-in$/);
      await workspaceProbe.close();
      await recipient.getByLabel("Password", { exact: true }).fill(newPassword);
      await recipient.getByLabel("Confirm password").fill(newPassword);
      await recipient.getByRole("button", { name: "Accept invitation" }).click();
      await expect(recipient.getByRole("status")).toContainText("Invitation accepted.");
      await signIn(recipient, email, newPassword);
      const workspaceName = role === "recruiter" ? "Meridian Systems" : "Harbor Labs";
      await expect(recipient.getByRole("heading", { name: `${workspaceName} Engineer` })).toBeVisible();
      await expect(recipient.getByText(role === "recruiter" ? "Recruiter account" : "Client account")).toBeVisible();
      await expect(recipient.getByRole("link", { name: "Manage portal" })).toHaveCount(0);

      await recipient.goto(link);
      await recipient.getByRole("button", { name: "Continue" }).click();
      await expect(recipient.getByRole("main").getByRole("alert")).toContainText(unavailable);
      await page.reload();
      await expect(panel.getByRole("listitem").filter({ hasText: email })).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Users" }).getByText(email, { exact: false })).toBeVisible();
    } finally {
      await recipientBrowser.close();
    }
  });
}

test("resending invalidates a previous email and revoking blocks the replacement", async ({ page, browser, request, baseURL }) => {
  const email = `revoked-${randomUUID()}@portal.test`;
  const panel = await openManagement(page);
  await sendInvitation(page, email, "client");
  const row = panel.getByRole("listitem").filter({ hasText: email });
  await row.getByText("Resend invitation", { exact: true }).click();
  await row.getByRole("button", { name: "Send again" }).click();
  await expect(row.getByRole("status")).toContainText("Invitation resent.");
  const links = await invitationLinks(request, email);
  expect(links).toHaveLength(2);
  await row.locator("summary").filter({ hasText: "Revoke invitation" }).click();
  await row.getByRole("button", { name: "Revoke invitation" }).click();
  await expect(row).toHaveCount(0);

  const recipientBrowser = await browser.newContext({ baseURL });
  try {
    const recipient = await recipientBrowser.newPage();
    await recipient.goto(links[0]);
    await recipient.getByRole("button", { name: "Continue" }).click();
    await expect(recipient.getByRole("main").getByRole("alert")).toContainText(unavailable);
    await recipient.goto(links[1]);
    await recipient.getByRole("button", { name: "Continue" }).click();
    await expect(recipient.getByText(unavailable, { exact: false })).toBeVisible();
    await expect(recipient.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);
  } finally {
    await recipientBrowser.close();
  }
});

test("a verified account accepts an invitation and keeps its password", async ({ page, browser, request, baseURL }) => {
  const email = "invitation-existing@portal.test";
  await openManagement(page);
  await sendInvitation(page, email, "client");
  const [link] = await invitationLinks(request, email);
  expect(new URL(link).searchParams.get("type")).toBe("magiclink");

  const recipientBrowser = await browser.newContext({ baseURL });
  try {
    const recipient = await recipientBrowser.newPage();
    await recipient.goto(link);
    await recipient.getByRole("button", { name: "Continue" }).click();
    await expect(recipient.getByRole("button", { name: "Accept invitation" })).toBeVisible();
    await expect(recipient.getByLabel("Password", { exact: true })).toHaveCount(0);
    await recipient.getByRole("button", { name: "Accept invitation" }).click();
    await expect(recipient.getByRole("status")).toContainText("Invitation accepted.");
    await signIn(recipient, email, "Portal-Existing-Test-2026!");
    await expect(recipient.getByRole("heading", { name: "Harbor Labs Engineer" })).toBeVisible();
  } finally {
    await recipientBrowser.close();
  }
});
