#!/usr/bin/env node
/**
 * Compiles the apps an installation ships, once, while it is packed: opening one for the first time
 * then loads the output instead of compiling and checking it on the reader's machine.
 *
 *   node scripts/prebuild-workbenches.mjs <server.js> <web dist> [--out <dir>]
 *
 * It starts that server on a new data root and has it load every app its Agents come with. The server
 * writes the output (library/workbench/src/builds.ts) aside; once all of it is there it goes into
 * `<dir>`, by default `workbench-builds/` beside `<server.js>`, where the installed app's server
 * looks for it. The output goes by the file the server compiles on (workbench-compile-worker.mjs),
 * the compiler, the page runtime and the apps' sources, so another build of the server from the same
 * sources takes it too. An app that does not load, or is not written, stops the packing.
 *
 * The last output stays in node_modules/.cache: what is still the same is not compiled again.
 *
 *   node scripts/prebuild-workbenches.mjs <server.js> <web dist> --check
 *
 * writes nothing: it fails unless that server opens every one of them from the output it was packed
 * with. An output that no longer fits is no error to a server, which then compiles. Name the server
 * and the web files of the finished app (`<app>/dist/server.js <app>/web-dist`): electron-builder
 * changes files while it packs them, so what was built beside the app says nothing about it. The app
 * is opened from a copy outside this checkout, as an installed one lies: inside a checkout the server
 * takes the plugins of the checkout, not the app's (workspacePluginRoot in penguin-core).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string" }, check: { type: "boolean" } },
});
let [serverFile, webDist] = positionals.map((arg) => path.resolve(arg));
if (serverFile === undefined || webDist === undefined) {
  console.error(
    "usage: node scripts/prebuild-workbenches.mjs <server.js> <web dist> [--out <dir> | --check]",
  );
  process.exit(2);
}
const out = path.resolve(values.out ?? path.join(path.dirname(serverFile), "workbench-builds"));
const cache = path.resolve(
  import.meta.dirname,
  "../node_modules/.cache/penguin-prebuilt-workbenches",
);
if (!values.check) fs.rmSync(out, { recursive: true, force: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-prebuild-"));
/** The copy of the app that is checked. */
let installed = null;
const tidy = () => {
  for (const dir of [root, installed]) if (dir) fs.rmSync(dir, { recursive: true, force: true });
};
if (values.check) {
  const app = path.resolve(path.dirname(serverFile), "..");
  const inApp = [serverFile, webDist].map((file) => path.relative(app, file));
  if (inApp[1].startsWith("..")) {
    fs.rmSync(root, { recursive: true });
    console.error(`[prebuild-workbenches] ${webDist} is not in the app ${app}`);
    process.exit(2);
  }
  installed = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-installed-"));
  fs.cpSync(app, installed, {
    recursive: true,
    verbatimSymlinks: true,
    mode: fs.constants.COPYFILE_FICLONE,
  });
  [serverFile, webDist] = inApp.map((file) => path.join(installed, file));
}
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
// As the desktop app runs it, in a utility process: there the compiler is a process of its own, which
// a busy Mac does not rank last (library/workbench/src/compiler-thread.ts).
const asInTheApp = "data:text/javascript,process.type='utility'";
const server = spawn(process.execPath, ["--import", asInTheApp, serverFile], {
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
    ...(values.check
      ? {}
      : { PENGUIN_PACK_WORKBENCHES_INTO: packed, PENGUIN_PACK_WORKBENCHES_FROM: cache }),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", (text) => (log += text));
const exited = new Promise((resolve) => server.once("exit", resolve));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    server.kill("SIGKILL");
    tidy();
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
      if (!values.check) continue;
      const agent = path.join(root, "projects", projectId, "agents", agentId);
      const record = path.join(agent, "workbench-builds", `${app.id}.json`);
      if (JSON.parse(fs.readFileSync(record, "utf8")).packed !== true) {
        throw new Error(`${app.id} was compiled: the output it is packed with does not fit`);
      }
    }
  }
  const seconds = Math.round(performance.now() / 1000);
  if (values.check) {
    if (apps.length === 0) throw new Error("there is no app to open");
    console.log(`[prebuild-workbenches] ${apps.join(", ")}: opened as packed in ${seconds} s`);
  } else {
    const files = fs.existsSync(packed) ? fs.readdirSync(packed) : [];
    if (apps.length === 0 || files.length !== apps.length) {
      throw new Error(`${files.length} of ${apps.length} apps were written (${apps.join(", ")})`);
    }
    const bytes = files.reduce((sum, name) => sum + fs.statSync(path.join(packed, name)).size, 0);
    const again = files.filter((name) => fs.existsSync(path.join(cache, name))).length;
    fs.cpSync(packed, out, { recursive: true });
    fs.rmSync(cache, { recursive: true, force: true });
    fs.cpSync(packed, cache, { recursive: true });
    console.log(
      `[prebuild-workbenches] ${apps.join(", ")}: ${Math.round(bytes / 1024)} KB in ${seconds} s, ${again} as last time`,
    );
  }
} catch (err) {
  // The reason last and in one line: it is what a build's log ends with.
  const why = err.message.split("\n").join(" | ");
  console.error(`${log.split("\n").slice(-30).join("\n")}\n[prebuild-workbenches] ${why}`);
  process.exitCode = 1;
} finally {
  if (server.exitCode === null) server.kill("SIGTERM");
  const late = setTimeout(() => server.kill("SIGKILL"), 20_000);
  await exited;
  clearTimeout(late);
  tidy();
}
