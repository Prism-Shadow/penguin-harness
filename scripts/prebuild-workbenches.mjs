#!/usr/bin/env node
/**
 * Compiles the apps an installation ships, once, while it is packed: opening one for the first time
 * then loads the output instead of compiling and checking it on the reader's machine.
 *
 *   node scripts/prebuild-workbenches.mjs <server.js> <web dist>
 *
 * It starts that server on a new data root, has it load every app the default Agent comes with, and
 * puts what the server kept (library/workbench/src/builds.ts) into `workbench-builds/` beside
 * `<server.js>`, where the same server looks for it. The server's own code is part of what the
 * output is kept by, so run this last: after any change of the file everything is compiled again,
 * which is slower and never wrong.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const [serverFile, webDist] = process.argv.slice(2).map((arg) => path.resolve(arg));
if (serverFile === undefined || webDist === undefined) {
  console.error("usage: node scripts/prebuild-workbenches.mjs <server.js> <web dist>");
  process.exit(2);
}
const out = path.join(path.dirname(serverFile), "workbench-builds");
fs.rmSync(out, { recursive: true, force: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-prebuild-"));
const home = path.join(root, "home");
fs.mkdirSync(home);
const port = await new Promise((resolve, reject) => {
  const probe = net.createServer().once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const password = "prebuild-only";
const server = spawn(process.execPath, [serverFile], {
  cwd: root,
  env: {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    PENGUIN_HOME: root,
    PENGUIN_WEB_DB: path.join(root, "web.db"),
    PENGUIN_WEB_DIST: webDist,
    PENGUIN_SEED_ADMIN_PASSWORD: password,
    HOST: "127.0.0.1",
    PORT: String(port),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", (text) => (log += text));
const exited = new Promise((resolve) => server.once("exit", resolve));

const base = `http://localhost:${port}`;
const headers = { "content-type": "application/json", origin: base };
async function signIn() {
  for (const end = Date.now() + 300_000; Date.now() < end;) {
    if (server.exitCode !== null) throw new Error("the server did not start");
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers,
      body: JSON.stringify({ userId: "admin", password }),
    }).catch(() => null);
    if (res?.ok) {
      headers.cookie = res.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; ");
      return;
    }
    await new Promise((done) => setTimeout(done, 300));
  }
  throw new Error("the server did not answer in five minutes");
}

try {
  await signIn();
  const { projects } = await (await fetch(`${base}/api/projects`, { headers })).json();
  const res = await fetch(
    `${base}/api/projects/${projects[0].projectId}/agents/default_agent/workbenches`,
    { headers },
  );
  if (!res.ok) throw new Error(`the apps were not listed: ${res.status} ${await res.text()}`);
  const { workbenches } = await res.json();
  const failed = workbenches.filter((app) => app.error !== null);
  if (failed.length > 0) {
    throw new Error(failed.map((app) => `${app.id}: ${app.error}`).join("\n"));
  }
  const kept = path.join(root, "workbench-builds");
  const count = fs.existsSync(kept)
    ? fs.readdirSync(kept, { recursive: true }).filter((name) => name.endsWith(".json")).length
    : 0;
  if (count === 0 || count < workbenches.length) {
    throw new Error(`${workbenches.length} apps loaded, ${count} of them kept`);
  }
  fs.cpSync(kept, out, { recursive: true });
  console.log(`[prebuild-workbenches] ${count} apps compiled into ${out}`);
} catch (err) {
  console.error(`[prebuild-workbenches] ${err.message}\n${log.split("\n").slice(-30).join("\n")}`);
  process.exitCode = 1;
} finally {
  if (server.exitCode === null) server.kill("SIGTERM");
  const late = setTimeout(() => server.kill("SIGKILL"), 20_000);
  await exited;
  clearTimeout(late);
  fs.rmSync(root, { recursive: true, force: true });
}
