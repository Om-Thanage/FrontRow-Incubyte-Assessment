// Loaded only by Playwright against the disposable database.
import { mkdirSync, writeFileSync } from "node:fs";
if (
  new URL(process.env.DATABASE_URL!).hostname !== "127.0.0.1" ||
  process.env.RESEND_API_KEY !== "isolated-test-sender"
)
  throw Error("Expected the local test environment");
const original = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (String(url) !== "https://api.resend.com/emails")
    return original(url, options);
  const mail = JSON.parse(String(options?.body));
  if (mail.to[0] !== "updated@example.test")
    throw Error("Unexpected test recipient");
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/inbox.txt", mail.text);
  return Response.json({ id: "local" });
};
