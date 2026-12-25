/**
 * `penguin agent plugin add|rm`, driven through `cli()` in-process against the fake server's Agent
 * plugin routes.
 *
 * - `add` sends every plugin it is given in one POST to the agent's plugins, named as typed — the
 *   npm package name `penguin plugin list` prints goes as it is — and prints what it installed
 *   where, with a line for each server module that now waits for an administrator or did not start.
 * - A plugin the library does not have fails with the server's code, and nothing is printed as
 *   installed.
 * - `rm` deletes the one plugin, its package name encoded as one path segment, and prints what it
 *   uninstalled and each workbench data folder the server kept, with its path; a part the server
 *   could not take off is printed and the command exits 1.
 * - `rm --delete-data` asks the server to delete the workbenches' data too (`deleteData=1`); without
 *   it the request asks nothing of the kind.
 * - `--json` prints the server's answer as it came.
 * - The agent is never a default: without `--agent-id`, nothing is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";

import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");
const REF = "default_project/lf_lab";
const PLUGINS = "/api/projects/default_project/agents/lf_lab/plugins";

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let restore: Array<{ mockRestore(): void }>;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  restore = [
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout.push(String(chunk));
      return true;
    }),
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr.push(String(chunk));
      return true;
    }),
  ];
});
afterEach(() => {
  for (const spy of restore) spy.mockRestore();
  uninstall();
});

const out = () => stdout.join("");
const err = () => stderr.join("");
/** The writes sent, in order: method, path as sent, body. */
const writes = () =>
  server.requests
    .filter((r) => r.method !== "GET")
    .map((r) => [r.method, r.path, r.body ?? null] as const);

describe("penguin agent plugin add", () => {
  it("installs the plugins named as the list prints them, and says which server module waits", async () => {
    server.plugins.agentInstall = () => ({
      body: {
        skills: [],
        hooks: [],
        moduleActions: [
          { plugin: "@acme/notes", action: "enabled" },
          { plugin: "@penguinharness/use-llamafactory", action: "requested" },
        ],
      },
    });
    expect(
      await cli([
        "agent",
        "plugin",
        "add",
        "@penguinharness/use-llamafactory",
        "@acme/notes",
        "--agent-id",
        "lf_lab",
      ]),
    ).toBe(0);
    expect(writes()).toEqual([
      ["POST", PLUGINS, { names: ["@penguinharness/use-llamafactory", "@acme/notes"] }],
    ]);
    expect(out()).toBe(
      [
        t.agent.pluginAdded(["@penguinharness/use-llamafactory", "@acme/notes"], REF),
        t.agent.pluginModuleRequested("@penguinharness/use-llamafactory"),
      ].join("\n") + "\n",
    );
  });

  it("fails with the server's code for a plugin the library does not have", async () => {
    server.plugins.agentInstall = (names) => ({
      status: 404,
      body: {
        error: { code: "unknown_plugin", message: `Unknown plugin: ${names.join(", ")}` },
      },
    });
    expect(await cli(["agent", "plugin", "add", "@acme/nowhere", "--agent-id", "lf_lab"])).toBe(1);
    expect(err()).toContain("unknown_plugin");
    expect(out()).not.toContain(t.agent.pluginAdded(["@acme/nowhere"], REF));
  });

  it("prints the server's answer as it came with --json", async () => {
    expect(await cli(["agent", "plugin", "add", "notes", "--agent-id", "lf_lab", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({ skills: [], hooks: [], moduleActions: [] });
  });

  it("sends nothing without --agent-id", async () => {
    expect(await cli(["agent", "plugin", "add", "@acme/notes"])).not.toBe(0);
    expect(writes()).toEqual([]);
  });
});

describe("penguin agent plugin rm", () => {
  it("uninstalls the plugin by its package name and says so", async () => {
    const asked: string[] = [];
    server.plugins.agentUninstall = (name) => {
      asked.push(name);
      return {
        body: {
          removed: { skills: ["notes"], hooks: [], mcpServers: [], workbenches: ["notes-board"] },
          keptData: [{ workbench: "notes-board", path: "/srv/agents/lf_lab/app/data/notes-board" }],
        },
      };
    };
    expect(await cli(["agent", "plugin", "rm", "@acme/notes", "--agent-id", "lf_lab"])).toBe(0);
    expect(writes()).toEqual([["DELETE", `${PLUGINS}/%40acme%2Fnotes`, null]]);
    expect(server.requests.at(-1)?.search).toBe("");
    expect(asked).toEqual(["@acme/notes"]);
    expect(out()).toBe(
      [
        t.agent.pluginRemoved("@acme/notes", REF),
        t.agent.pluginDataKept("notes-board", "/srv/agents/lf_lab/app/data/notes-board"),
      ].join("\n") + "\n",
    );
  });

  it("asks the server to delete the workbenches' data too with --delete-data", async () => {
    expect(
      await cli(["agent", "plugin", "rm", "notes", "--agent-id", "lf_lab", "--delete-data"]),
    ).toBe(0);
    expect(writes()).toEqual([["DELETE", `${PLUGINS}/notes`, null]]);
    expect(server.requests.at(-1)?.search).toBe("?deleteData=1");
    expect(out()).toBe(`${t.agent.pluginRemoved("notes", REF)}\n`);
  });

  it("prints each part the server could not take off and exits 1", async () => {
    server.plugins.agentUninstall = () => ({
      body: {
        removed: { skills: ["notes"], hooks: [], mcpServers: [], workbenches: [] },
        failed: [{ kind: "workbench", name: "notes-board", error: "EBUSY: resource busy" }],
      },
    });
    expect(await cli(["agent", "plugin", "rm", "notes", "--agent-id", "lf_lab"])).toBe(1);
    expect(out()).toBe(
      [
        t.agent.pluginRemoved("notes", REF),
        t.agent.pluginRemoveFailed("workbench", "notes-board", "EBUSY: resource busy"),
      ].join("\n") + "\n",
    );
  });
});
