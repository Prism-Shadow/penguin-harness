#!/usr/bin/env node
/**
 * Compiles the apps an installation ships, once, while it is packed: opening one for the first time
 * then loads the output instead of compiling and checking it on the reader's machine.
 *
 *   node scripts/prebuild-workbenches.mjs <server.js> <web dist>
 *
 * It starts that server on a new data root and has it load every app its Agents come with. The server
 * writes what it compiled (library/workbench/src/builds.ts) aside; once all of it is there it goes
 * into `workbench-builds/` beside `<server.js>`, where the installed app's server looks for it. That
 * file is part of the key, so this runs last: after any change of it the output fits no more, and is
 * not used. An app that does not load, or is not written, stops the packing.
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
const packed = path.join(root, "packed");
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
    PENGUIN_PACK_WORKBENCHES_INTO: packed,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", (text) => (log += text));
const exited = new Promise((resolve) => server.once("exit", resolve));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    server.kill("SIGKILL");
    fs.rmSync(root, { recursive: true, force: true });
    process.exit(1);
  });
}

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
  const get = async (url) => {
    const res = await fetch(`${base}/api/projects${url}`, { headers });
    if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const [{ projectId }] = (await get("")).projects;
  const apps = [];
  for (const { agentId } of (await get(`/${projectId}/agents`)).agents) {
    for (const app of (await get(`/${projectId}/agents/${agentId}/workbenches`)).workbenches) {
      if (app.error !== null) throw new Error(`${app.id} does not load: ${app.error}`);
      apps.push(app.id);
    }
  }
  const files = fs.existsSync(packed) ? fs.readdirSync(packed) : [];
  if (apps.length === 0 || files.length !== apps.length) {
    throw new Error(`${files.length} of ${apps.length} apps were written (${apps.join(", ")})`);
  }
  const bytes = files.reduce((sum, name) => sum + fs.statSync(path.join(packed, name)).size, 0);
  fs.cpSync(packed, out, { recursive: true });
  const seconds = Math.round(performance.now() / 1000);
  console.log(
    `[prebuild-workbenches] ${apps.join(", ")}: ${Math.round(bytes / 1024)} KB in ${seconds} s`,
  );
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
