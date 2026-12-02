import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const baseURL = "http://127.0.0.1:3107";
const hostedURL = "http://127.0.0.1:3108";
const authFixtureURL = "http://127.0.0.1:3109";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: { viewport: { width: 1280, height: 800 }, trace: "retain-on-failure" },
  projects: [
    { name: "local", testMatch: "portal.spec.ts", use: { baseURL } },
    { name: "recovery", testMatch: "password-recovery.spec.ts", use: { baseURL: hostedURL } },
    { name: "verification", testMatch: "email-verification.spec.ts", use: { baseURL: hostedURL } },
    { name: "invitations", testMatch: "workspace-invitations.spec.ts", use: { baseURL: hostedURL } },
  ],
  webServer: [
    {
      name: "Local portal",
      command: "npm run start -- --port 3107",
      url: baseURL,
      timeout: 60000,
      env: {
        VERCEL: "",
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
        SHORTLIST_LOCAL_DB: join(mkdtempSync(join(tmpdir(), "shortlist-test-")), "portal.sqlite"),
      },
    },
    { name: "Supabase Auth fixture", command: "node tests/fixtures/supabase-auth.mjs", url: `${authFixtureURL}/health` },
    {
      name: "Hosted-mode portal",
      command: "npm run start -- --port 3108",
      url: `${hostedURL}/sign-in`,
      timeout: 60000,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: authFixtureURL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "shortlist-test-key",
        SUPABASE_SECRET_KEY: "shortlist-test-service-key",
        SHORTLIST_SITE_URL: hostedURL,
      },
    },
  ],
});
