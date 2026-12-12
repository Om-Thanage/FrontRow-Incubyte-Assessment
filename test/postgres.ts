import EmbeddedPostgres from "embedded-postgres";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

const port = Number(process.env.TEST_PORT ?? 55440);
const password = randomBytes(16).toString("hex");
const server = new EmbeddedPostgres({
  databaseDir: mkdtempSync(join(tmpdir(), "frontrow-")),
  port,
  user: "postgres",
  password,
  persistent: false,
  autoRehydrateSymlinks: true,
  initdbFlags: ["--encoding=UTF8", "--no-sync"],
  onLog: (message) => {
    if (/FATAL|ERROR/.test(message)) console.error(message);
  },
});
await server.initialise();
await server.start();
try {
  const args = process.argv.slice(2);
  const child = spawn(process.execPath, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL:
        "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres",
    },
  });
  process.exitCode = await new Promise<number>((resolve) =>
    child.on("exit", (code) => resolve(code ?? 1)),
  );
} finally {
  await server.stop();
}
