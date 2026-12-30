/**
 * Given an Agent that has just got the plugin and no app loaded yet, the guide's index is there, and
 * what its lines name is on the disk: a file for each part and each flow, a whole app for each start.
 * Given a start and a name, the helper makes the whole package and never writes over files.
 * Given a server that takes long to load an app, the check says so and reports the result.
 * Given a server that never answers, the check stops and says what to do.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { agentDir, installPlugin, readLibraryPackage } from "@prismshadow/penguin-core";
import { afterEach, beforeEach, expect, it } from "vitest";

const plugin = path.join(import.meta.dirname, "..");
const project = "default_project";
const agent = "builder";
let root: string;
let server: http.Server | undefined;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-new-app-"));
});
afterEach(async () => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
  await fs.rm(root, { recursive: true, force: true });
});

it("what the guide's index names is on disk before any app is loaded", async () => {
  await installPlugin(root, project, agent, (await readLibraryPackage(plugin))!);
  const state = path.join(agentDir(root, project, agent), "agent_state");
  const everything = await fs.readdir(state, { recursive: true });
  expect(everything.filter((file) => file.includes(".harness"))).toEqual([]);

  const skill = path.join(state, "skills/penguin-plugin");
  const guide = await fs.readFile(path.join(skill, "SKILL.md"), "utf8");
  const [, index] = /<!-- generated:kit-index -->([^]*?)<!-- \/generated:kit-index -->/.exec(
    guide,
  )!;
  const meet = /^- deleting something: ([\w, -]+); flow `([\w-]+)`$/m.exec(index!)!;
  for (const part of meet[1]!.split(", "))
    expect(await fs.readFile(path.join(skill, `kit/${part}.md`), "utf8")).toContain("## Usage");
  const flow = await fs.readFile(path.join(skill, `kit/flows/${meet[2]!}.md`), "utf8");
  expect(flow).toContain("## Guidelines");
  for (const [, start] of index!.matchAll(/start `([\w-]+)`/g))
    expect(await fs.readdir(path.join(skill, "starts", start!))).toContain("index.ts");
});

/**
 * Runs the check, its clock `speed` times as fast, against a server that answers the list of
 * workbenches once the check has said `answersAt`, or never.
 */
async function check(speed: number, answersAt?: string) {
  let answer = () => {};
  server = http.createServer((req, res) => {
    if (!req.url!.endsWith("/workbenches"))
      return void res.end(JSON.stringify({ agents: [{ agentId: agent }] }));
    const board = { id: "board", error: null, tabs: [{ key: "main" }], hints: [] };
    answer = () => void res.end(JSON.stringify({ workbenches: [board] }));
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  const clock = `data:text/javascript,const real = setInterval; globalThis.setInterval = (f, ms) => real(f, ms / ${speed});`;
  const child = spawn(
    process.execPath,
    [
      "--import",
      clock,
      path.join(plugin, "skills/penguin-plugin/scripts/check.mjs"),
      agent,
      "board",
    ],
    {
      env: {
        ...process.env,
        PENGUIN_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        PENGUIN_API_TOKEN: "made-up",
        PENGUIN_PROJECT_ID: project,
      },
    },
  );
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => {
    err += chunk;
    if (answersAt && err.includes(answersAt)) answer();
  });
  const code = await new Promise((done) => child.on("close", done));
  return { code, out, err };
}

it("a slow load is waited for, and the check says it is still loading", async () => {
  const { code, out, err } = await check(20, "Still loading after 30 seconds.");
  expect(err).toContain("Still loading after 30 seconds.");
  expect(JSON.parse(out)).toMatchObject({ id: "board", error: null });
  expect(code).toBe(0);
});

it("a server that never answers is given up after five minutes", async () => {
  const { code, out, err } = await check(100);
  expect(err).toContain("Still loading after 285 seconds.");
  expect(err).toContain("No answer in 5 minutes.");
  expect(out).toBe("");
  expect(code).toBe(1);
});

const helper = path.join(plugin, "skills/penguin-plugin/scripts/new.mjs");
/** Runs the helper that makes an app from a start. */
async function make(...args: string[]) {
  const child = spawn(process.execPath, [helper, ...args]);
  let err = "";
  child.stderr.on("data", (chunk) => (err += chunk));
  const code = await new Promise((done) => child.on("close", done));
  return { code, err };
}

it("an app is made from each start, under its own name and titles", async () => {
  for (const start of await fs.readdir(path.join(plugin, "skills/penguin-plugin/starts"))) {
    const app = path.join(root, `my-${start}`);
    expect(await make(app, start, 'The "tide" table', "潮汐表")).toEqual({ code: 0, err: "" });

    const card = await fs.readFile(path.join(app, "src/index.ts"), "utf8");
    expect(card).toContain(String.raw`title: "The \"tide\" table"`);
    expect(card).toContain(`path: "workbenches/my-${start}"`);
    expect(card).not.toMatch(/my-app|My app|我的应用/);
    const { name, penguin } = JSON.parse(
      await fs.readFile(path.join(app, `workbenches/my-${start}/package.json`), "utf8"),
    );
    expect(name).toBe(`my-${start}`);
    expect(penguin.appCenter).toMatchObject({ title: 'The "tide" table', titleZh: "潮汐表" });
    expect(penguin.modules[0].contributes["WebModule.sessionTabs"]).toMatchObject([
      { id: `my-${start}.main`, title: 'The "tide" table', titleZh: "潮汐表" },
    ]);
  }
});

it("a folder that has files is left as it is", async () => {
  await fs.writeFile(path.join(root, "mine.txt"), "mine");
  const { code, err } = await make(root, "list", "Orders", "订单");
  expect(err).toContain("already has files");
  expect(code).toBe(1);
  expect(await fs.readdir(root)).toEqual(["mine.txt"]);
});
