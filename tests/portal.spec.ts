import { expect, test, type Locator, type Page } from "@playwright/test";

const password = "Portal-QA-Only-2026!";
const admin = "owner@portal.test";
const recruiter = "recruiter@portal.test";
const client = "client@portal.test";
const otherClient = "other@portal.test";

async function signIn(page: Page, email: string, heading: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
}

async function manageForm(page: Page, section: string): Promise<Locator> {
  const panel = page.getByRole("region", { name: section, exact: true });
  const details = panel.locator(":scope > details");
  if (await details.getAttribute("open") === null) await details.locator("summary").click();
  return details.locator("form");
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3107" });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByLabel("Your name")).toHaveValue("");
    await expect(page.getByLabel("Email address")).toHaveValue("");
    await expect(page.getByLabel("Password")).toHaveValue("");
    await page.getByLabel("Your name").fill("Test owner");
    await page.getByLabel("Email address").fill(admin);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create administrator" }).click();
    await expect(page.getByRole("heading", { name: "Manage portal" })).toBeVisible();
    await expect(page.getByText("No workspaces yet.")).toBeVisible();
    await expect(page.getByText("No recruiter or client users yet.")).toBeVisible();
    await expect(page.getByText("No jobs yet.")).toBeVisible();

    for (const name of ["Main test workspace", "Separate test workspace"]) {
      const form = await manageForm(page, "Workspaces");
      await expect(form.getByLabel("Workspace name")).toHaveValue("");
      await form.getByLabel("Workspace name").fill(name);
      await form.getByRole("button", { name: "Create workspace" }).click();
      await expect(page.getByRole("region", { name: "Workspaces" }).getByRole("listitem").filter({ hasText: name })).toBeVisible();
    }

    for (const [name, email, role, workspace] of [
      ["Test recruiter", recruiter, "recruiter", "Main test workspace"],
      ["Test client", client, "client", "Main test workspace"],
      ["Unrelated client", otherClient, "client", "Separate test workspace"],
    ]) {
      const form = await manageForm(page, "Users");
      await expect(form.getByLabel("Name", { exact: true })).toHaveValue("");
      await expect(form.getByLabel("Role")).toHaveValue("");
      await form.getByLabel("Name", { exact: true }).fill(name);
      await form.getByLabel("Email address").fill(email);
      await form.getByLabel("Password", { exact: true }).fill(password);
      await form.getByLabel("Role").selectOption(role);
      await form.getByLabel("Workspace").selectOption({ label: workspace });
      await form.getByRole("button", { name: "Add user" }).click();
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }

    for (const [title, workspace] of [["Backend role", "Main test workspace"], ["Support role", "Separate test workspace"]]) {
      const form = await manageForm(page, "Jobs");
      await form.getByLabel("Workspace").selectOption({ label: workspace });
      await form.getByLabel("Job title").fill(title);
      await form.getByRole("button", { name: "Add job" }).click();
      await expect(page.getByRole("region", { name: "Jobs" }).getByRole("listitem").filter({ hasText: title })).toBeVisible();
    }

    const form = await manageForm(page, "Candidates");
    await form.getByLabel("Job", { exact: true }).selectOption({ label: "Backend role · Main test workspace" });
    await form.getByLabel("Name", { exact: true }).fill("Test candidate");
    await form.getByLabel("Professional title").fill("Software engineer");
    await form.getByRole("button", { name: "Add candidate" }).click();
    await expect(form.getByText("Candidate added.")).toBeVisible();
    await signOut(page);
    await expect(page.getByLabel("Email address")).toHaveValue("");
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    await page.goto("/setup");
    await expect(page).toHaveURL(/\/sign-in$/);
  } finally {
    await context.close();
  }
});

test("manually added recruiter and client can complete the shortlist handoff", async ({ page }) => {
  await signIn(page, recruiter, "Recruiting workspace");
  const job = await (await page.request.get("/api/portal")).json();
  await page.getByRole("checkbox", { name: "Select Test candidate" }).check();
  await expect(page.getByRole("button", { name: "Submit shortlist" })).toBeDisabled();
  await page.getByRole("button", { name: /Test candidate/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Screening note to share with the client")).toHaveValue("");
  await dialog.getByLabel("Screening note to share with the client").fill("Screening notes for client review.");
  await dialog.getByLabel("Internal note · Recruiter only").fill("Private test note.");
  await dialog.getByRole("button", { name: "Save screening notes" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Submit shortlist" }).click();
  await expect(page.getByText("1 candidate sent for client review.")).toBeVisible();
  await signOut(page);

  await signIn(page, client, "Client review");
  const clientData = await (await page.request.get(`/api/portal?jobId=${job.job.id}`)).json();
  expect(JSON.stringify(clientData)).not.toContain("Private test note.");
  await page.getByRole("button", { name: "Review Test candidate" }).click();
  await dialog.getByRole("button", { name: "Ask a question" }).click();
  await dialog.getByLabel("What would you like the recruiter to verify?").fill("What did the candidate build?");
  await dialog.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText("Question sent to the recruiter.")).toBeVisible();
  await signOut(page);

  await signIn(page, recruiter, "Recruiting workspace");
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText("1 unread", { exact: true })).toBeVisible();
  await expect(page.getByText("Client asked a question", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mark as read" }).click();
  await expect(page.getByText("0 unread", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText("0 unread", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Follow-ups/ }).click();
  await expect(page.getByText("What did the candidate build?")).toBeVisible();
  await page.getByRole("button", { name: "Open follow-up for Test candidate" }).click();
  await dialog.getByRole("button", { name: "Reply to client" }).click();
  await dialog.getByLabel("Reply to the client").fill("A production service.");
  await dialog.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("You’re all caught up")).toBeVisible();
  await signOut(page);
  await signIn(page, client, "Client review");
  await page.getByRole("button", { name: "Review Test candidate" }).click();
  await expect(dialog.getByText("A production service.")).toBeVisible();
});

test("regular users cannot manage accounts or access another workspace", async ({ page, request }) => {
  expect((await request.get("/api/portal")).status()).toBe(401);
  await signIn(page, recruiter, "Recruiting workspace");
  const { job } = await (await page.request.get("/api/portal")).json();
  expect((await page.goto("/manage"))?.status()).toBe(404);
  await signOut(page);
  await signIn(page, otherClient, "Client review");
  await expect(page.getByRole("heading", { name: "Support role" })).toBeVisible();
  expect((await page.goto(`/jobs/${job.id}`))?.status()).toBe(404);
  expect((await page.request.get(`/api/portal?jobId=${job.id}`)).status()).toBe(404);
});

test("administrators can change access and archive existing records without losing history", async ({ page, browser }) => {
  const userContext = await browser.newContext({ baseURL: "http://127.0.0.1:3107" });
  try {
    const signedIn = await userContext.newPage();
    await signIn(signedIn, recruiter, "Recruiting workspace");
    const { job } = await (await signedIn.request.get("/api/portal")).json();
    await signIn(page, admin, "Manage portal");

    const account = page.getByRole("region", { name: "Users" }).getByRole("listitem").filter({ hasText: "Test recruiter" });
    await account.locator("summary").click();
    await account.getByLabel("Role").selectOption("client");
    await account.getByRole("button", { name: "Save access" }).click();
    await expect(account.getByText(/Client.*Active/)).toBeVisible();
    expect((await (await signedIn.request.get(`/api/portal?jobId=${job.id}`)).json()).role).toBe("client");

    await account.getByLabel("Access").selectOption("revoked");
    await account.getByRole("button", { name: "Save access" }).click();
    await expect(account.getByText(/Access revoked/)).toBeVisible();
    expect((await signedIn.request.get(`/api/portal?jobId=${job.id}`)).status()).toBe(401);

    await account.getByLabel("Role").selectOption("recruiter");
    await account.getByLabel("Access").selectOption("enabled");
    await account.getByRole("button", { name: "Save access" }).click();
    await expect(account.getByText(/Recruiter.*Active/)).toBeVisible();
    await signIn(signedIn, client, "Client review");

    const candidate = page.getByRole("region", { name: "Candidates" }).getByRole("listitem").filter({ hasText: "Test candidate" });
    await candidate.locator("summary").click();
    await candidate.getByLabel("Professional title").fill("Senior software engineer");
    await candidate.getByLabel("Record status").selectOption("archived");
    await candidate.getByRole("button", { name: "Save candidate" }).click();
    await expect(candidate.getByText(/Senior software engineer.*Archived/)).toBeVisible();
    const records = await (await signedIn.request.get(`/api/portal?jobId=${job.id}`)).json();
    const submitted = records.candidates[0];
    expect(submitted.title).toBe("Senior software engineer");
    expect(submitted.archivedAt).toBeTruthy();
    expect(records.submissions[submitted.id].events.length).toBeGreaterThan(1);
    await signedIn.reload();
    await signedIn.getByRole("button", { name: "View activity for Test candidate" }).click();
    await expect(signedIn.getByRole("dialog").getByText("Archived", { exact: true })).toBeVisible();
    await expect(signedIn.getByRole("dialog").getByRole("button", { name: "Ask a question" })).toHaveCount(0);
    const decision = { kind: "decision", id: submitted.id, action: "interview", version: records.submissions[submitted.id].events.length, message: "" };
    expect((await signedIn.request.post(`/api/portal?jobId=${job.id}`, { data: decision })).status()).toBe(409);

    await candidate.getByLabel("Record status").selectOption("active");
    await candidate.getByRole("button", { name: "Save candidate" }).click();
    await expect(candidate.getByText(/Senior software engineer.*Active/)).toBeVisible();
    const jobRecord = page.getByRole("region", { name: "Jobs" }).getByRole("listitem").filter({ hasText: "Backend role" });
    await jobRecord.locator("summary").click();
    await jobRecord.getByLabel("Job title").fill("Backend role updated");
    await jobRecord.getByLabel("Record status").selectOption("archived");
    await jobRecord.getByRole("button", { name: "Save job" }).click();
    await expect(jobRecord.getByText("Backend role updated", { exact: true })).toBeVisible();
    const archived = await (await signedIn.request.get(`/api/portal?jobId=${job.id}`)).json();
    expect(archived.job.archivedAt).toBeTruthy();
    expect(archived.submissions[submitted.id].events).toEqual(records.submissions[submitted.id].events);
    expect((await signedIn.request.post(`/api/portal?jobId=${job.id}`, { data: decision })).status()).toBe(409);
  } finally {
    await userContext.close();
  }
});
