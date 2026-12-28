import { defineConfig, devices } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./e2e/testUser";

const port = 3100;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "iPhone", use: devices["iPhone 15"] },
    { name: "Android", use: devices["Pixel 7"] },
  ],
  webServer: [
    { command: "node e2e/fakeSupabase.ts", url: `${FAKE_SUPABASE_URL}/health` },
    {
      command: `npm run build && npm run start -- -p ${port}`,
      url: `http://localhost:${port}`,
      timeout: 120_000,
      // .env.local より優先される。本番の Supabase には接続しない
      env: {
        NEXT_PUBLIC_SUPABASE_URL: FAKE_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e",
      },
    },
  ],
});
