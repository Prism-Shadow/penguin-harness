/** A real server process whose output nobody reads any more. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, onTestFinished } from "vitest";
import { makeTempRoot } from "./helpers.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

/** The port the server announces in `portFile` once it is up. */
async function announcedPort(portFile: string): Promise<number> {
  return await new Promise((resolve) => {
    const check = () => {
      const port = fs.existsSync(portFile) ? Number(fs.readFileSync(portFile, "utf8")) : 0;
      if (port === 0) return;
      watcher.close();
      resolve(port);
    };
    const watcher = fs.watch(path.dirname(portFile), check).on("error", () => {});
    check();
  });
}

it("keeps answering, and stops when asked, after the reader of its output has gone", async () => {
  const root = await makeTempRoot();
  const portFile = path.join(root, "port");
  const server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PENGUIN_HOME: root,
      PENGUIN_WEB_DB: path.join(root, "web.db"),
      HOST: "127.0.0.1",
      PORT: "0",
      PENGUIN_PORT_FILE: portFile,
      PENGUIN_SEED_ADMIN_PASSWORD: "closed-output-password-1234",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(server, "exit");
  onTestFinished(async () => {
    server.kill("SIGKILL");
    await exited;
  });
  server.stdout.resume();
  server.stderr.resume();
  const port = await announcedPort(portFile);
  server.stdout.destroy();
  server.stderr.destroy();
  // Each answer is logged, so each is a write to the closed pipe.
  for (let i = 0; i < 3; i += 1) {
    const res = await fetch(`http://127.0.0.1:${port}/api/me`);
    expect(res.status).toBe(401);
  }
  server.kill("SIGTERM");
  await exited;
}, 30_000);
