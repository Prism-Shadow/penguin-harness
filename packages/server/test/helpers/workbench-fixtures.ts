/**
 * Shared workbench fixture builders used by `workbenches.test.ts` and
 * `workbenches-editing.test.ts`.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { agentStateDir } from "@prismshadow/penguin-core";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { WorkbenchInfo } from "../../src/api/types.js";
import { apiClient, createTestApp, testGitEnginePlugins, provisionUser } from "../helpers.js";

export const PROJECT = "owner-wf";
export const AGENT = "default_agent";
export const BASE = `/api/projects/${PROJECT}/agents/${AGENT}/workbenches`;
export const HOST_KEY = "penguin#WorkbenchHost";
export const MAIN_KEY = "penguin#WorkbenchMain";

export const TAB = {
  id: "demo.board",
  key: "board",
  title: "Board",
  titleZh: "看板",
  renderer: { iframe: { src: "ui/index.html" } },
};

export const MANIFEST = {
  name: "Workbench",
  requires: { host: { iface: HOST_KEY, from: "Host" } },
  provides: { main: MAIN_KEY },
  contributes: { "WebModule.sessionTabs": [TAB] },
  children: [],
};

export function packageJson(modules: unknown[] = [MANIFEST], extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    name: "Demo",
    version: "1.0.0",
    type: "module",
    penguin: { modules },
    ...extra,
  });
}

export function indexSource(greeting: string): string {
  // These handlers only use ES2022 APIs and Node's own modules, which the server types for
  // every workbench. Loading the DOM declarations on every fixture compilation adds work
  // without exercising another part of the workbench contract.
  return `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";

export default {
  modules: {
    Workbench: {
      create({ use, pageId }) {
        const host = use.host;
        let releaseEvents: (() => void) | undefined;
        return {
          api: {
            main: {
              async handle(req) {
                if (req.path === "/open") {
                  // The SDK's verbs, scoped to this Project: another of its Agents, never a stranger's Session.
                  const agent = req.query["agent"];
                  // No argument at all is this Agent: the rendered types keep the parameter optional.
                  const opened = await (agent ? host.createSession({ agentId: agent }) : host.createSession()).catch((e: Error) => e.message);
                  const ran = await host.run(req.query["session"] ?? "", [{ text: "hi" }]).catch((e: Error) => e.message);
                  return { body: { opened, ran, pageId, hostPageId: host.pageId, agents: host.listAgents().map((a) => a.agentId) } };
                }
                if (req.path === "/talk") {
                  // The mode is whatever the page sent, cast past its type as plain JavaScript could.
                  const mode = req.query["mode"];
                  const modelId = req.query["model"];
                  const opened = await host
                    .createSession({
                      ...(mode === undefined ? {} : { approvalMode: mode as "deny-all" }),
                      ...(modelId ? { model: { provider: "custom", modelId } } : {}),
                    })
                    .catch((e: Error) => e.message);
                  if (typeof opened !== "string") {
                    await host.run(opened.sessionId, [{ text: "read the probe: " + (mode ?? "default") }]);
                  }
                  return { body: { opened } };
                }
                if (req.path === "/page") {
                  const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8", "set-cookie": "x=1" };
                  return { headers, body: "<h1>proxied</h1>" };
                }
                if (req.path === "/upload") {
                  // Whatever was sent comes back as sent, with what the handler saw of the request.
                  const headers: Record<string, string> = {
                    "content-type": req.headers["content-type"] ?? "application/octet-stream",
                    "x-saw-cookie": String("cookie" in req.headers),
                    "x-json-body": JSON.stringify(req.body),
                  };
                  return { status: 201, headers, bytes: req.bytes ?? new Uint8Array() };
                }
                if (req.path === "/events") {
                  const headers: Record<string, string> = { "content-type": "text/event-stream" };
                  const released = new Promise<void>((resolve) => { releaseEvents = resolve; });
                  async function* events() {
                    yield "data: one\\n\\n";
                    await released;
                    yield Uint8Array.from("data: two\\n\\n", (char) => char.charCodeAt(0));
                  }
                  return { headers, stream: events() };
                }
                if (req.path === "/release-events" && req.method === "POST") {
                  releaseEvents?.();
                  return { body: null };
                }
                if (req.path === "/moved") {
                  const headers: Record<string, string> = { location: "page" };
                  return { status: 302, headers };
                }
                if (req.path === "/files" && req.method === "POST") {
                  // The page saves a document the Agent edits with its own file tools: Node's
                  // own fs on the workbench's data folder, behind a route of its own.
                  const paths = host.dataPaths();
                  const at = path.join(paths.dataDir, "decks", "a.json");
                  await mkdir(path.dirname(at), { recursive: true });
                  await writeFile(at, JSON.stringify(req.body));
                  return { body: { at, size: (await stat(at)).size, paths } };
                }
                if (req.path === "/files") {
                  const at = path.join(host.dataPaths().dataDir, "notes", "agent.md");
                  return { body: { notes: await readFile(at, "utf8").catch(() => null) } };
                }
                if (req.path === "/levels") {
                  // Every level this copy of the app has, and why a level it has none of is refused.
                  const ask = (level: "agent" | "server" | "machine") => {
                    try {
                      return host.dataPaths(level);
                    } catch (e) {
                      return (e as Error).message;
                    }
                  };
                  return { body: { default: host.dataPaths(), agent: ask("agent"), server: ask("server"), machine: ask("machine") } };
                }
                if (req.path === "/socket") {
                  // A local socket in the state folder: listen, connect, and say what came back.
                  const level = req.query["level"] as "agent" | "server" | undefined;
                  const at = host.socketPath("t.sock", level);
                  let tooLong: string | null = null;
                  try {
                    host.socketPath("x".repeat(120));
                  } catch (e) {
                    tooLong = (e as Error).message;
                  }
                  const server = net.createServer((socket) => socket.end("pong"));
                  await new Promise<void>((resolve) => server.listen(at, resolve));
                  const reply = await new Promise<string>((resolve) => {
                    let text = "";
                    net.connect(at).on("data", (chunk) => (text += chunk.toString())).on("end", () => resolve(text));
                  });
                  await new Promise<void>((resolve) => server.close(() => resolve()));
                  return { body: { at, reply, tooLong } };
                }
                if (req.path === "/count" && req.method === "POST") {
                  const n = (((host.getState() ?? {}) as { count?: number }).count ?? 0) + 1;
                  await host.setState({ count: n });
                  return { body: { count: n } };
                }
                return { status: 200, body: { greeting: ${JSON.stringify(greeting)}, path: req.path, q: req.query } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
`;
}

/** Rewrites the table the harness wrote into the folder: the workbench was written against an OLDER one. */
export async function writtenAgainst(
  dir: string,
  edit: (table: IfaceTable) => void,
): Promise<void> {
  const file = path.join(dir, ".harness", "ifaces.json");
  const table = JSON.parse(await fs.readFile(file, "utf8")) as IfaceTable;
  edit(table);
  await fs.writeFile(file, JSON.stringify(table));
}

/** Writes the demo workbench into `dir`: its manifest, its handler, its one page and its PNG icon. */
export async function writeDemo(dir: string): Promise<void> {
  await fs.mkdir(path.join(dir, "ui"), { recursive: true });
  await fs.writeFile(path.join(dir, "index.ts"), indexSource("hello"));
  await fs.writeFile(path.join(dir, "ui", "index.html"), "<h1>demo v1</h1>");
  await fs.writeFile(path.join(dir, "package.json"), packageJsonWithPenguinIcon());
}

/** The demo's package.json (no icon of its own; the manifest falls back to the penguin SVG). */
export function packageJsonWithPenguinIcon(): string {
  return JSON.stringify({
    name: "Demo",
    version: "1.0.0",
    type: "module",
    penguin: { modules: [MANIFEST] },
  });
}

/** An app with the owner's Project and the demo workbench written into its default Agent. */
export async function workbenchApp() {
  const t = await createTestApp({
    preinstallRsiWorkbench: true,
    plugins: await testGitEnginePlugins(),
  });
  const a = await provisionUser(t.app, "owner");
  const owner = apiClient(t.app, a.cookie);
  const created = await owner.post("/api/projects", { projectId: PROJECT, name: "wf" });
  expect(created.status, await created.text()).toBe(201);
  await t.deps.agentConfigService.requireExists(PROJECT, AGENT);
  const dir = path.join(agentStateDir(t.root, PROJECT, AGENT), "workbenches", "demo");
  await writeDemo(dir);
  return { t, owner, ownerCookie: a.cookie, dir };
}

export async function listOf(
  owner: ReturnType<typeof apiClient>,
  base = BASE,
): Promise<WorkbenchInfo[]> {
  const res = await owner.get(base);
  expect(res.status).toBe(200);
  return ((await res.json()) as { workbenches: WorkbenchInfo[] }).workbenches;
}

/** Read the demo by its installed id; the default Agent also owns its preset workbenches. */
export async function demoOf(owner: ReturnType<typeof apiClient>): Promise<WorkbenchInfo> {
  const [demo] = await listOf(owner, `${BASE}?id=demo`);
  expect(demo?.id).toBe("demo");
  return demo!;
}
