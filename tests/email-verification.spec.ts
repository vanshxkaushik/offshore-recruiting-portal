import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const mailbox = "http://127.0.0.1:3109/mailbox/verification";
const password = "Portal-Signup-Test-2026!";
const invalidLink = "This verification link is invalid, expired, or already used.";
const verified = "Your email address is verified.";

async function createAccount(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Sign up", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign up", exact: true })).toBeVisible();
  await page.getByLabel("Your name").fill("Portal QA");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue(email);
}

async function signIn(page: Page, email: string, secret = password) {
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function verificationLinks(request: APIRequestContext, email: string) {
  const response = await request.get(mailbox, { params: { email } });
  expect(response.ok()).toBeTruthy();
  const messages: { link: string }[] = await response.json();
  return messages.map(({ link }) => link);
}

test("sign-up requires email verification and then sign-in before opening the landing page", async ({ page, browser, request, baseURL }) => {
  const email = `signup-${randomUUID()}@portal.test`;
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await createAccount(page, email);

  const links = await verificationLinks(request, email);
  expect(links).toHaveLength(1);
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/check-email\?reason=unverified$/);
  await expect(page.getByText("Verify your email address before signing in.")).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue(email);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  const inboxBrowser = await browser.newContext({ baseURL });
  try {
    const inboxPage = await inboxBrowser.newPage();
    await inboxPage.goto(links[0]);
    await expect(inboxPage).toHaveURL(/\/sign-in\?email=verified$/);
    await expect(inboxPage.getByRole("status")).toContainText(verified);
    await signIn(inboxPage, email);
    await expect(inboxPage).toHaveURL(new URL("/", baseURL).href);
    await expect(inboxPage.getByRole("heading", { name: "No jobs yet" })).toBeVisible();
    await expect(inboxPage.getByRole("button", { name: "Sign out" })).toBeVisible();
  } finally {
    await inboxBrowser.close();
  }
});

test("expired and invalid verification links offer a resend, and the new link can only be used once", async ({ page, request }) => {
  const alert = page.getByRole("main").getByRole("alert");
  await page.goto("/verify-email?token_hash=invalid-test-token");
  await expect(alert).toContainText(invalidLink);
  const email = `resend-${randomUUID()}@portal.test`;
  await createAccount(page, email);

  const [expired] = await verificationLinks(request, email);
  const token = new URL(expired).searchParams.get("token_hash");
  expect(token).toBeTruthy();
  const expiredResponse = await request.post(`${mailbox}/expire`, { params: { token_hash: token! } });
  expect(expiredResponse.ok()).toBeTruthy();
  await page.goto(expired);
  await expect(alert).toContainText(invalidLink);
  await expect(page.getByLabel("Email address")).toHaveValue(email);
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(page.getByRole("status")).toContainText("If verification is pending for that address");
  const links = await verificationLinks(request, email);
  expect(links).toHaveLength(2);
  expect(links[1]).not.toEqual(expired);
  await page.goto(links[1]);
  await expect(page.getByRole("status")).toContainText(verified);
  await page.goto(links[1]);
  await expect(alert).toContainText(invalidLink);
  await expect(page.getByRole("button", { name: "Resend verification email" })).toBeVisible();
});

test("a signed-in browser sees verification success on its existing landing page", async ({ page, browser, request, baseURL }) => {
  const email = `verified-${randomUUID()}@portal.test`;
  const signupBrowser = await browser.newContext({ baseURL });
  try {
    await createAccount(await signupBrowser.newPage(), email);
  } finally {
    await signupBrowser.close();
  }
  const [link] = await verificationLinks(request, email);

  await page.goto("/sign-in");
  await signIn(page, "verified-existing@portal.test", "Portal-Verified-Test-2026!");
  await expect(page.getByRole("heading", { name: "No jobs yet" })).toBeVisible();
  await page.goto(link);
  await expect(page).toHaveURL(/\/\?email=verified$/);
  await expect(page.getByRole("status")).toHaveText(verified);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});
