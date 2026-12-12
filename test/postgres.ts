import EmbeddedPostgres from "embedded-postgres";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";

const port = Number(process.env.TEST_PORT ?? 55440);
const password = randomBytes(16).toString("hex");
const dir = mkdtempDisposableSync(join(tmpdir(), "frontrow-"));
const server = new EmbeddedPostgres({
  databaseDir: dir.path,
  port,
  user: "postgres",
  password,
  persistent: true,
  autoRehydrateSymlinks: true,
  initdbFlags: ["--encoding=UTF8", "--no-sync"],
  onLog: (message) => {
    if (/FATAL|ERROR/.test(message)) console.error(message);
  },
});
await server.initialise();
// On Windows a forced process tree kill can strand a worker with the port open.
const windowsBinaries = "@embedded-postgres/windows-x64";
const pgCtl =
  process.platform === "win32" ? (await import(windowsBinaries)).pg_ctl : null;
function control(...args: string[]) {
  execFileSync(pgCtl, ["-D", dir.path, "-w", "-t", "25", ...args], {
    windowsHide: true,
    stdio: "inherit",
  });
}
if (pgCtl)
  control("start", "-l", join(dir.path, "test.log"), "-o", "-p " + port);
else await server.start();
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
  if (pgCtl) control("stop", "-m", "fast");
  else await server.stop();
  dir.remove();
}
