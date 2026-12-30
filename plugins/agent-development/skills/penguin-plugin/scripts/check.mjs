#!/usr/bin/env node
// Activate the target Agent's watcher and report this server's actual load result; with --sync,
// bring a plugin package onto the server and the Agent first; or, with --follow, print a Session's
// records as a workbench page would receive them.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const args = process.argv.slice(2);
const mode = args[0] === "--follow" ? "follow" : args[0] === "--sync" ? "sync" : "check";
const [agentId, workbenchId] = mode === "check" ? args : mode === "sync" ? [args[2]] : [];
const sessionId = mode === "follow" ? args[1] : undefined;
const packageDir = mode === "sync" && args[1] ? path.resolve(args[1]) : undefined;
const {
  PENGUIN_API_URL: base,
  PENGUIN_API_TOKEN: token,
  PENGUIN_PROJECT_ID: project,
} = process.env;
const missing = {
  check: !project || !agentId || !workbenchId,
  sync: !project || !agentId || !packageDir,
  follow: !sessionId,
}[mode];
if (!base || !token || missing) {
  console.error(
    "Usage: node check.mjs --sync <package_dir> <agent_id>, node check.mjs <agent_id> <workbench_id>, or node check.mjs --follow <session_id>, inside a PenguinHarness Session. Requires its injected PENGUIN_API_URL, PENGUIN_API_TOKEN and PENGUIN_PROJECT_ID. Do not search for another server or credentials.",
  );
  process.exit(1);
}
/** How long --follow waits for the main conversation's task_end. */
const FOLLOW_LIMIT_MS = 60_000;
/** How long one answer may take, and how often the wait says so: a busy machine compiles slowly. */
const ANSWER_LIMIT_MS = 300_000;
const STILL_LOADING_MS = 15_000;
/** One JSON request to the injected server; a refusal rejects with the server's own message. */
async function request(method, route, body) {
  const url = new URL(route, base);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  // Direct to the injected server; shell proxies must not redirect loopback requests.
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(payload === undefined ? {} : { "content-type": "application/json" }),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          if (res.statusCode < 200 || res.statusCode >= 300) {
            const said = json?.error?.message;
            reject(
              new Error(
                `Server returned HTTP ${res.statusCode} for ${method} ${url.pathname}${said ? `: ${said}` : ". Check this Session's Project access."}`,
              ),
            );
          } else if (json === undefined) reject(new Error("Server returned invalid JSON"));
          else resolve(json);
        });
      },
    );
    let waited = 0;
    const wait = setInterval(() => {
      waited += STILL_LOADING_MS;
      if (waited < ANSWER_LIMIT_MS)
        console.error(`Still loading after ${waited / 1000} seconds. Waiting for the server.`);
      else
        req.destroy(
          new Error(
            `No answer in ${waited / 60_000} minutes. The server goes on loading by itself: run this command again before you change any file.`,
          ),
        );
    }, STILL_LOADING_MS);
    req.on("close", () => clearInterval(wait));
    req.on("error", reject);
    req.end(payload);
  });
}
const readJson = (route) => request("GET", route);
/**
 * Reads the Session's AMSP stream through the signed-in user's door, the one a workbench page
 * reads, and prints each record as one JSON line. Live only: it shows what is written from now.
 * Resolves the exit code: 0 at the main conversation's task_end, or at the time limit once
 * records came; 1 when none came or the stream ended first.
 */
function follow(id) {
  const url = new URL(`/api/sessions/${encodeURIComponent(id)}/amsp`, base);
  return new Promise((resolve, reject) => {
    let records = 0;
    let announced = false;
    let pending = "";
    let settled = false;
    const finish = (code, note) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      if (note) console.error(note);
      req.destroy();
      resolve(code);
    };
    // finish() destroys the request, and the response then reports an "aborted" error: ignored.
    const fail = (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      reject(e);
    };
    const frame = (text) => {
      const lines = text.split("\n");
      const event = lines
        .find((l) => l.startsWith("event:"))
        ?.slice(6)
        .trim();
      const data = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (event === "ping" && !announced) {
        announced = true;
        console.error(
          `Following ${id}. Records print as they are written; start a turn if none come.`,
        );
      }
      // A named event is a control frame; only records carry no name.
      if (event !== undefined || data === "") return;
      records++;
      console.log(data);
      let record;
      try {
        record = JSON.parse(data);
      } catch {
        return;
      }
      if (record.type === "event_msg" && record.payload?.type === "task_end" && !record.origin)
        finish(0);
    };
    const req = (url.protocol === "https:" ? https : http).get(
      url,
      { headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" } },
      (res) => {
        res.on("error", fail);
        if (res.statusCode !== 200) {
          res.resume();
          fail(
            new Error(
              `Server returned HTTP ${res.statusCode} for ${url.pathname}. Check the Session id and this Session's Project access.`,
            ),
          );
          return;
        }
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          pending += chunk.replaceAll("\r\n", "\n");
          let end;
          while (!settled && (end = pending.indexOf("\n\n")) !== -1) {
            frame(pending.slice(0, end));
            pending = pending.slice(end + 2);
          }
        });
        res.on("end", () => finish(1, "The stream ended before the main conversation's task_end."));
      },
    );
    const limit = setTimeout(
      () =>
        finish(
          records > 0 ? 0 : 1,
          records > 0
            ? `Stopped after ${FOLLOW_LIMIT_MS / 1000} seconds without the main conversation's task_end; the turn is still running.`
            : `No record in ${FOLLOW_LIMIT_MS / 1000} seconds. The stream is live only: start a turn, then follow it.`,
        ),
      FOLLOW_LIMIT_MS,
    );
    req.on("error", fail);
  });
}
const agentsRoute = () => `/api/projects/${encodeURIComponent(project)}/agents`;
/** Refreshes the Project's Agent index, which registers an Agent created through file tools. */
async function requireAgent() {
  const discovered = await readJson(agentsRoute());
  if (!discovered.agents?.some((agent) => agent.agentId === agentId)) {
    throw new Error(
      `Agent ${agentId} is not initialized. Check its agent_state/system_config.yaml before loading its workbench.`,
    );
  }
}
/** A workbench passes when it loaded, contributes a tab and its manifest needs no fix. */
const loaded = (workbench) =>
  !workbench.error && workbench.tabs?.length && !workbench.hints?.length;
/** How long the hints about an app's pages may take: they are looked for once it has loaded. */
const HINTS_LIMIT_MS = 20_000;
/**
 * What `read` returns, once the hints about its pages are in: `pageHints` is null until then. They
 * say what to mend and fail nothing. Where they don't come in time, a line in their place says so:
 * without it the page would pass for one that has nothing to mend.
 */
async function withHints(read) {
  let workbench = await read();
  // From here: on a busy machine the first answer alone, which loads the app, may take as long.
  const until = Date.now() + HINTS_LIMIT_MS;
  while (workbench && !workbench.error && workbench.pageHints === null && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    workbench = await read();
  }
  if (workbench && !workbench.error && workbench.pageHints === null)
    workbench.pageHints = [
      `Not ready yet: which parts of this page the kit has is still being worked out, so the page may have some to mend. Ask again in a minute: check.mjs ${agentId} ${workbench.id}`,
    ];
  return workbench;
}
/** Lists the target's workbenches, which loads them, and prints this one's load result. */
async function check() {
  await requireAgent();
  const workbench = await withHints(async () => {
    const body = await readJson(`${agentsRoute()}/${encodeURIComponent(agentId)}/workbenches`);
    return body.workbenches?.find((item) => item.id === workbenchId);
  });
  if (!workbench)
    throw new Error(
      `No workbench ${workbenchId} under Agent ${agentId}. Check the target folder and package.json.`,
    );
  console.log(JSON.stringify(workbench, null, 2));
  return loaded(workbench) ? 0 : 1;
}
/** Runs this Session's `penguin`, its output on stderr; true when it succeeded. */
function penguin(...argv) {
  const windows = process.platform === "win32";
  const result = spawnSync(
    windows ? "penguin.cmd" : "penguin",
    windows ? argv.map((a) => `"${a}"`) : argv,
    { stdio: ["ignore", 2, 2], shell: windows },
  );
  if (result.error) throw new Error(`Cannot run penguin: ${result.error.message}`);
  return result.status === 0;
}
const realpath = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};
/**
 * Puts the package at `dir` where the Agent's install reads it: a link to the directory stays as
 * it is, since the library reads the directory itself; an uploaded copy is uploaded again, the
 * same version replaced; a package the server does not have yet is linked, or uploaded where the
 * server has no npm to link with.
 */
async function placeOnServer(dir, npmName) {
  const installed = await readJson(
    `/api/projects/${encodeURIComponent(project)}/plugins/installed`,
  );
  const link = installed.plugins?.find((row) => row.specifier === npmName && row.linked);
  if (link) {
    if (realpath(link.linkPath) !== realpath(dir))
      throw new Error(
        `${npmName} is linked to ${link.linkPath}, not to ${dir}. Edit that directory, or link this one with penguin plugin link ${dir} --overwrite.`,
      );
    return;
  }
  const library = await readJson("/api/plugins");
  const listed = library.groups
    ?.flatMap((group) => group.plugins)
    .find((plugin) => plugin.package === npmName);
  if (listed && listed.source !== "installed")
    throw new Error(
      `${npmName} ships with this PenguinHarness: give your package another name in package.json.`,
    );
  if (listed) {
    if (!penguin("plugin", "install", dir, "--overwrite"))
      throw new Error(`penguin plugin install ${dir} --overwrite failed; its message is above.`);
    return;
  }
  if (penguin("plugin", "link", dir)) return;
  console.error(
    "Linking failed (a server without npm cannot link); uploading the package instead.",
  );
  if (!penguin("plugin", "install", dir))
    throw new Error(`penguin plugin install ${dir} failed; its message is above.`);
}
/**
 * Brings the plugin package at `packageDir` onto the server and the Agent, then checks each of its
 * workbenches as `check` does, and that each one the App Center should show has its tile.
 */
async function sync() {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8"));
  const npmName = String(manifest.name);
  const pluginName = npmName.slice(npmName.lastIndexOf("/") + 1);
  await requireAgent();
  if (!penguin("plugin", "build", packageDir))
    throw new Error(`penguin plugin build ${packageDir} failed; its message is above.`);
  await placeOnServer(packageDir, npmName);
  const agentRoute = `${agentsRoute()}/${encodeURIComponent(agentId)}`;
  // Installing again rewrites the Agent's copy from the library as it is now.
  const install = await request("POST", `${agentRoute}/plugins`, { names: [pluginName] });
  const ids = (install.workbenches ?? []).filter((w) => w.plugin === pluginName).map((w) => w.name);
  const report = { plugin: pluginName, agentId, workbenches: [] };
  let ok = true;
  for (const id of ids) {
    const workbench = await withHints(async () => {
      const body = await readJson(`${agentRoute}/workbenches?id=${encodeURIComponent(id)}`);
      return body.workbenches?.find((item) => item.id === id);
    });
    // Asked after the load, or it would still tell of the version before.
    const appCenter = await readJson(`/api/projects/${encodeURIComponent(project)}/app-center`);
    const tile = appCenter.shortcuts?.find((s) => s.agentId === agentId && s.workbenchId === id);
    const shown = workbench?.appCenter?.show !== false;
    report.workbenches.push({
      id,
      error: workbench ? workbench.error : "not listed",
      revision: workbench?.revision,
      tabs: workbench?.tabs?.map((tab) => ({ key: tab.key, title: tab.title })),
      hints: workbench?.hints ?? [],
      pageHints: workbench?.pageHints ?? undefined,
      appCenter: tile ? { title: tile.title, path: tile.path, build: tile.build } : null,
    });
    if (!workbench || !loaded(workbench) || (shown && !tile)) ok = false;
  }
  if (ids.length === 0) {
    report.note =
      "The install wrote no workbench: check that src/index.ts declares it, that penguin plugin build printed no warning about it, and that the name isn't the name of a plugin that is there already.";
    ok = false;
  }
  console.log(JSON.stringify(report, null, 2));
  return ok ? 0 : 1;
}
try {
  process.exitCode =
    mode === "follow" ? await follow(sessionId) : mode === "sync" ? await sync() : await check();
} catch (e) {
  console.error(
    e instanceof Error ? e.message.replaceAll(token, "[redacted]") : "Workbench check failed",
  );
  process.exitCode = 1;
}
