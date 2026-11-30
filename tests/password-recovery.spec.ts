import { expect, test, type Page } from "@playwright/test";

const mailbox = "http://127.0.0.1:3109/mailbox";
const email = "recovery@portal.test";
const oldPassword = "Portal-Original-Test-2026!";
const newPassword = "Portal-Replacement-Test-2026!";
const invalidLink = "This link is invalid or has expired.";

async function requestReset(page: Page, address: string) {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email address").fill(address);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists for that address, a reset link will arrive by email.");
}

async function submitPassword(page: Page, password: string, confirmation = password) {
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Confirm new password").fill(confirmation);
  await page.getByRole("button", { name: "Update password" }).click();
}

test("uses an emailed recovery link and requires the new password on the next sign-in", async ({ page, browser, request }) => {
  await requestReset(page, "unknown@portal.test");
  expect(await (await request.get(mailbox)).json()).toEqual([]);

  await requestReset(page, email);
  const links: string[] = await (await request.get(mailbox)).json();
  expect(links).toHaveLength(1);
  const emailResponse = await request.get(links[0], { maxRedirects: 0 });
  const recoveryLink = emailResponse.headers().location;
  expect(recoveryLink).toContain("/reset-password/confirm?code=");

  const otherContext = await browser.newContext();
  try {
    const otherPage = await otherContext.newPage();
    await otherPage.goto(recoveryLink);
    await expect(otherPage.getByRole("main").getByRole("alert")).toContainText(invalidLink);
  } finally {
    await otherContext.close();
  }

  await page.goto(recoveryLink);
  await expect(page).toHaveURL(/\/reset-password\/update$/);
  const workspace = await page.context().newPage();
  await workspace.goto(new URL("/", recoveryLink).href);
  await expect(workspace).toHaveURL(/\/sign-in$/);
  await workspace.close();

  await submitPassword(page, newPassword, oldPassword);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The passwords do not match.");
  await submitPassword(page, oldPassword);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Choose a password different from your old password.");
  await submitPassword(page, newPassword);
  await expect(page.getByRole("status")).toContainText("Your password has been updated.");

  await page.goto(recoveryLink);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(invalidLink);
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(oldPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The email or password is incorrect.");
  await page.getByLabel("Password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No jobs yet" })).toBeVisible();
  await page.goto("/reset-password/update");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(invalidLink);
});

test("direct visits and expired links return to the reset request form", async ({ page }) => {
  await page.goto("/reset-password/update");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(invalidLink);
  await page.goto("/reset-password/confirm?error=access_denied&error_code=otp_expired");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(invalidLink);
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
});

test("reset requests give the same confirmation and verifier cookies when email is rate limited", async ({ page, context }) => {
  const verifierCookies = async () => (await context.cookies())
    .map(({ name }) => name.replace(/-flow-[a-f0-9]+-/, "-flow-"))
    .sort();
  await requestReset(page, "unknown@portal.test");
  const normalCookies = await verifierCookies();
  expect(normalCookies).toContain("shortlist-recovery-code-verifier");

  await context.clearCookies();
  await requestReset(page, "rate-limited@portal.test");
  expect(await verifierCookies()).toEqual(normalCookies);
});
