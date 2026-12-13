import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4178",
    channel: process.env.BROWSER_CHANNEL,
    viewport: { width: 1440, height: 1000 },
  },
  webServer: {
    command: "node --import ./test/mailbox.ts server/index.ts",
    url: "http://127.0.0.1:4178",
    env: {
      PORT: "4178",
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_PASSWORD: "test-staff-only",
      SEED: "true",
      ACCOUNT_KEY: "a5".repeat(32),
      RESEND_API_KEY: "isolated-test-sender",
    },
  },
});
