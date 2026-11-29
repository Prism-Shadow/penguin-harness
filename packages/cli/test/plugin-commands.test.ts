/**
 * `penguin plugin`, driven through `cli()` in-process against the fake server:
 *
 * - `install` asks the Project's server to install the specifier, with the local API token,
 *   and says what landed — a plugin of Skills goes to the library, server modules are loaded.
 * - The server's refusal reaches the caller as it said it, with a failing exit code.
 * - `remove` drops the plugin; `list` shows the server modules the Project lists, with their
 *   state, and the packages of Skills or hooks installed on the server.
 * - A local package directory is read with the plugin library's reader, zipped under one
 *   top-level directory without node_modules or .git, and posted to the zip route.
 * - A package of MCP servers alone is a plugin too: it is posted, and the summary names each
 *   server with its transport and target — the URL it reaches, or the command it runs.
 * - A directory the library would refuse, one never built (no ifaces.json), one whose table
 *   declares nothing a plugin carries, or one past the server's caps is reported and nothing is
 *   posted.
 * - Another version on the server answers 409: the CLI says how to replace it, and
 *   `--overwrite` sends the same package again with `overwrite`.
 * - `link` takes any kind of plugin, a package of workbenches alone included, and names the way
 *   onto an agent; a built package that carries nothing is refused before anything is sent.
 * - `build` writes the package's ifaces.json with the harness's own generator — the package needs
 *   no node_modules — and says what it carries; it needs a tsconfig.json, and finds the generator
 *   beside a bundled CLI before core's bin.
 * - `agent plugin install` installs a library plugin on the agent it names (never a default) and
 *   lists what that plugin brought; `agent plugin remove` uninstalls it and fails on a part left.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cli } from "../src/index.js";
import { genIfacesScript } from "../src/commands/plugin.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en");

/** The ifaces.json gen-ifaces writes for a package of content: one empty component contributing `contributes`. */
const table = (packageName: string, contributes: Record<string, unknown[]>) =>
  JSON.stringify({
    ifaces: { [`${packageName}#Content`]: { name: "Content", methods: {}, slots: {} } },
    types: {},
    modules: {
      Content: {
        name: "Content",
        kind: "component",
        requires: {},
        provides: { Content: `${packageName}#Content` },
        contributes,
        children: [],
      },
    },
    plugin: { modules: ["Content"], replaces: [] },
  });

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
});

const out = () => stdout.join("");

describe("penguin plugin install", () => {
  it("installs the specifier in the Project and says a plugin of Skills went to the library", async () => {
    server.plugins.install = () => ({
      body: { installed: { name: "@acme/notes", version: "1.0.0", library: true, modules: false } },
    });
    const code = await cli([
      "plugin",
      "install",
      "https://github.com/acme/notes",
      "--project-id",
      "proj-1",
    ]);
    expect(code).toBe(0);
    const post = server.requests.find((r) => r.method === "POST");
    expect(post).toMatchObject({
      path: "/api/projects/proj-1/plugins/installed",
      body: { specifier: "https://github.com/acme/notes" },
    });
    expect(out()).toContain(t.plugin.installed("@acme/notes", "1.0.0"));
    expect(out()).toContain(t.plugin.libraryNext("notes"));
  });

  it("says a plugin of server modules was loaded for the Project", async () => {
    server.plugins.install = () => ({
      body: {
        installed: { name: "@acme/sandbox-x", version: "0.3.0", library: false, modules: true },
      },
    });
    expect(await cli(["plugin", "install", "@acme/sandbox-x"])).toBe(0);
    // Without --project-id the default Project's server is asked.
    expect(server.requests.find((r) => r.method === "POST")?.path).toBe(
      "/api/projects/default_project/plugins/installed",
    );
    expect(out()).toContain(t.plugin.modulesLoaded("default_project"));
  });

  it("hands the server's refusal back with a failing exit code", async () => {
    server.plugins.install = () => ({
      status: 403,
      body: {
        error: { code: "admin_required", message: "Only an admin can perform this operation." },
      },
    });
    expect(await cli(["plugin", "install", "@acme/notes"])).not.toBe(0);
    expect(stderr.join("")).toContain("Only an admin can perform this operation.");
  });
});

describe("penguin plugin install <directory>", () => {
  let work: string | null = null;
  afterEach(async () => {
    if (work !== null) await fs.rm(work, { recursive: true, force: true });
    work = null;
  });

  /** A package directory holding `files` (paths relative to it); answers its path. */
  async function packageDir(files: Record<string, string>): Promise<string> {
    work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-plugin-"));
    const dir = path.join(work, "notes-port");
    for (const [rel, text] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
      await fs.writeFile(path.join(dir, rel), text);
    }
    return dir;
  }

  const NOTES = {
    "package.json": JSON.stringify({
      name: "@acme/notes",
      version: "1.0.0",
      description: "Take notes.",
    }),
    "ifaces.json": table("@acme/notes", {
      "PluginLibraryModule.cards": [
        { id: "notes.card", shortDescription: "Notes.", category: "office-productivity" },
      ],
      "PluginLibraryModule.skills": [
        { id: "notes.skill.notes", name: "notes", path: "skills/notes" },
      ],
    }),
    "skills/notes/SKILL.md":
      "---\nname: notes\ndescription: Take notes.\nversion: 2026.10.10.1\n---\n\nBody.\n",
    "node_modules/left-pad/index.js": "module.exports = 1;\n",
    ".git/HEAD": "ref: refs/heads/main\n",
  };

  /** The files of the zip the last archive request carried. */
  const uploaded = () => {
    const post = server.requests.find((r) => r.path.endsWith("/plugins/installed/archive"));
    const zip = Buffer.from(String(post?.body?.dataBase64), "base64");
    return Object.keys(unzipSync(new Uint8Array(zip))).sort();
  };

  it("reads the package, zips it under one directory without node_modules or .git, and posts it to the zip route", async () => {
    const dir = await packageDir(NOTES);
    expect(await cli(["plugin", "install", dir, "--project-id", "proj-1"])).toBe(0);
    const post = server.requests.find((r) => r.method === "POST");
    expect(post?.path).toBe("/api/projects/proj-1/plugins/installed/archive");
    expect(post?.body).not.toHaveProperty("overwrite");
    expect(uploaded()).toEqual([
      "notes/ifaces.json",
      "notes/package.json",
      "notes/skills/notes/SKILL.md",
    ]);
    const zip = unzipSync(new Uint8Array(Buffer.from(String(post?.body?.dataBase64), "base64")));
    expect(JSON.parse(strFromU8(zip["notes/package.json"]!))).toMatchObject({
      name: "@acme/notes",
    });
    expect(out()).toContain(t.plugin.installed("@acme/notes", "1.0.0"));
    expect(out()).toContain(t.plugin.libraryNext("notes"));
  });

  it("posts a package of MCP servers alone, and names each server with its transport and target", async () => {
    const dir = await packageDir({
      "package.json": JSON.stringify({ name: "@ported/mail", version: "0.1.9" }),
      "ifaces.json": table("@ported/mail", {
        "PluginLibraryModule.mcpServers": [
          {
            id: "mail.mcp.gmail",
            name: "gmail",
            config: {
              transport: "http",
              url: "https://gmailmcp.googleapis.com/mcp/v1",
              oauth: { client_id: "${GMAIL_CLIENT_ID}" },
            },
          },
          {
            id: "mail.mcp.mail-local",
            name: "mail-local",
            config: { command: "node", args: ["${PLUGIN_ROOT}/server.mjs", "--stdio"] },
          },
        ],
      }),
      "server.mjs": "export {};\n",
    });
    expect(await cli(["plugin", "install", dir, "--project-id", "proj-1"])).toBe(0);
    expect(uploaded()).toEqual(["mail/ifaces.json", "mail/package.json", "mail/server.mjs"]);
    expect(out()).toContain(
      t.plugin.mcpServerLine("gmail", "http", "https://gmailmcp.googleapis.com/mcp/v1"),
    );
    expect(out()).toContain(
      t.plugin.mcpServerLine("mail-local", "stdio", "node ${PLUGIN_ROOT}/server.mjs --stdio"),
    );
  });

  it("reports a directory the library would refuse, one never built, or one that is no plugin, and posts nothing", async () => {
    const noVersion = await packageDir({
      ...NOTES,
      "package.json": JSON.stringify({ name: "@acme/notes", description: "Take notes." }),
    });
    expect(await cli(["plugin", "install", noVersion])).not.toBe(0);
    expect(stderr.join("")).toContain("no release version");
    await fs.rm(work!, { recursive: true, force: true });

    const unbuilt = await packageDir({
      "package.json": JSON.stringify({ name: "x", version: "1.0.0" }),
      "skills/x/SKILL.md": "---\nname: x\ndescription: X.\n---\n",
    });
    expect(await cli(["plugin", "install", unbuilt])).not.toBe(0);
    expect(stderr.join("")).toContain(t.plugin.dirNotBuilt(unbuilt));
    await fs.rm(work!, { recursive: true, force: true });

    const empty = await packageDir({
      "package.json": JSON.stringify({ name: "x", version: "1.0.0" }),
      "ifaces.json": table("x", {}),
    });
    expect(await cli(["plugin", "install", empty])).not.toBe(0);
    expect(stderr.join("")).toContain(t.plugin.dirNotPlugin(empty));
    expect(server.requests.filter((r) => r.method === "POST")).toEqual([]);
  });

  it("reports a directory past the server's caps, and posts nothing", async () => {
    const dir = await packageDir(NOTES);
    // One file over the 5 MB a package file may weigh, sized without writing it (sparse).
    const big = path.join(dir, "assets.bin");
    await fs.writeFile(big, "");
    await fs.truncate(big, 6 * 1024 * 1024);
    expect(await cli(["plugin", "install", dir])).not.toBe(0);
    expect(stderr.join("")).toContain(t.plugin.dirTooLarge(dir));
    expect(server.requests.filter((r) => r.method === "POST")).toEqual([]);
  });

  it("says how to replace another version on the server, and --overwrite sends it again with overwrite", async () => {
    server.plugins.archive = (body) =>
      body.overwrite === true
        ? {
            status: 201,
            body: {
              installed: { name: "@acme/notes", version: "1.0.0", library: true, modules: false },
            },
          }
        : {
            status: 409,
            body: {
              error: {
                code: "plugin_exists",
                message: "Plugin @acme/notes is installed at 0.9.0; the zip holds 1.0.0.",
              },
            },
          };
    const dir = await packageDir(NOTES);
    expect(await cli(["plugin", "install", dir])).not.toBe(0);
    expect(stderr.join("")).toContain("is installed at 0.9.0");
    expect(stderr.join("")).toContain(t.plugin.overwriteHint());

    expect(await cli(["plugin", "install", dir, "--overwrite"])).toBe(0);
    const posts = server.requests.filter((r) => r.method === "POST");
    expect(posts.map((r) => r.body?.overwrite)).toEqual([undefined, true]);
    expect(out()).toContain(t.plugin.installed("@acme/notes", "1.0.0"));
  });
});

/** A workbench-only package, `@acme/desk`, as files of its built package directory. */
const DESK = {
  "package.json": JSON.stringify({ name: "@acme/desk", version: "0.1.0" }),
  "ifaces.json": table("@acme/desk", {
    "PluginLibraryModule.workbenches": [
      { id: "desk.workbench.desk", name: "desk", path: "workbenches/desk" },
    ],
  }),
  "workbenches/desk/package.json": JSON.stringify({
    name: "desk",
    version: "1.0.0",
    type: "module",
    penguin: { version: "2026.11.28.1", modules: [{ name: "Workbench" }] },
  }),
  "workbenches/desk/index.ts": "export default { modules: {} };\n",
};

describe("penguin plugin link", () => {
  let work: string | null = null;
  afterEach(async () => {
    if (work !== null) await fs.rm(work, { recursive: true, force: true });
    work = null;
  });
  const packageDir = async (files: Record<string, string>) => {
    work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-link-"));
    const dir = path.join(work, "desk");
    for (const [rel, text] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
      await fs.writeFile(path.join(dir, rel), text);
    }
    return dir;
  };

  it("links a package of workbenches alone and says how to install it on an agent", async () => {
    server.plugins.link = (body) => ({
      status: 201,
      body: {
        installed: { name: "@acme/desk", version: null, library: true, modules: false },
        plugins: [
          { specifier: "@acme/other", linked: true, linkPath: "/elsewhere/other" },
          { specifier: "@acme/desk", linked: true, linkPath: String(body.dir) },
        ],
      },
    });
    const dir = await packageDir(DESK);
    expect(await cli(["plugin", "link", dir, "--project-id", "proj-1"])).toBe(0);
    expect(server.requests.find((r) => r.method === "POST")).toMatchObject({
      path: "/api/projects/proj-1/plugins/installed/link",
      body: { dir },
    });
    expect(out()).toContain(t.plugin.linked(dir));
    expect(out()).not.toContain("/elsewhere/other");
    expect(out()).toContain(t.plugin.libraryNext("desk"));
  });

  it("refuses a built package that carries nothing, and sends nothing", async () => {
    const dir = await packageDir({
      "package.json": JSON.stringify({ name: "x", version: "1.0.0" }),
      "ifaces.json": table("x", {}),
    });
    expect(await cli(["plugin", "link", dir])).not.toBe(0);
    expect(stderr.join("")).toContain(t.plugin.dirNotPlugin(dir));
    expect(server.requests.filter((r) => r.method === "POST")).toEqual([]);
  });
});

describe("penguin plugin build", () => {
  let work: string | null = null;
  afterEach(async () => {
    if (work !== null) await fs.rm(work, { recursive: true, force: true });
    work = null;
  });
  const packageDir = async (files: Record<string, string>) => {
    work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-build-"));
    const dir = path.join(work, "desk");
    for (const [rel, text] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
      await fs.writeFile(path.join(dir, rel), text);
    }
    return dir;
  };

  it("writes ifaces.json with the harness's own generator, with no node_modules in the package, and says what it carries", async () => {
    const { "ifaces.json": _table, ...sources } = DESK;
    const dir = await packageDir({
      ...sources,
      "tsconfig.json": JSON.stringify({
        compilerOptions: { target: "ES2022", module: "NodeNext", strict: true, noEmit: true },
        include: ["src"],
      }),
      "src/index.ts": `import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.workbenches": [
      { id: "desk.workbench.desk", name: "desk", path: "workbenches/desk" },
    ],
  },
})
export class DeskPlugin {}

export default { modules: [DeskPlugin] } satisfies Plugin;
`,
    });
    expect(await cli(["plugin", "build", dir])).toBe(0);
    const written = JSON.parse(await fs.readFile(path.join(dir, "ifaces.json"), "utf8"));
    expect(written.plugin).toEqual({ modules: ["DeskPlugin"], replaces: [] });
    expect(out()).toContain(t.plugin.built(path.join(dir, "ifaces.json")));
    expect(out()).toContain(
      t.plugin.builtCarries([t.plugin.builtWorkbench("desk", "2026.11.28.1")]),
    );
    expect(server.requests).toEqual([]);
  }, 60_000);

  it("refuses a directory without a tsconfig.json, and writes nothing", async () => {
    const dir = await packageDir({ "package.json": DESK["package.json"] });
    expect(await cli(["plugin", "build", dir])).not.toBe(0);
    expect(stderr.join("")).toContain(t.plugin.buildNoTsconfig(dir));
    await expect(fs.stat(path.join(dir, "ifaces.json"))).rejects.toThrow();
  });

  it("takes the generator beside a bundled CLI first, else core's bin", async () => {
    work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-gen-"));
    await fs.writeFile(path.join(work, "gen-ifaces.js"), "");
    expect(genIfacesScript(path.join(work, "penguin.js"))).toBe(path.join(work, "gen-ifaces.js"));
    expect(genIfacesScript()).toMatch(/penguin-core[\\/]bin[\\/]gen-ifaces\.mjs$/);
  });
});

describe("penguin agent plugin", () => {
  it("installs a library plugin on the named agent and lists the workbenches and MCP servers it brought", async () => {
    server.plugins.agentInstall = () => ({
      status: 201,
      body: {
        workbenches: [
          { name: "desk", plugin: "desk", version: "2026.11.28.1" },
          { name: "slides", plugin: "use-bento-slides", version: "2026.11.23.3" },
        ],
        skills: [],
        hooks: [],
        mcpServers: [
          {
            name: "desk-index",
            transport: "stdio",
            target: "node /plugins/desk/index.mjs",
            plugin: "desk",
            missingKeys: [],
            signIn: false,
          },
        ],
      },
    });
    const code = await cli([
      "agent",
      "plugin",
      "install",
      "desk",
      "--agent-id",
      "notes_agent",
      "--project-id",
      "proj-1",
    ]);
    expect(code).toBe(0);
    expect(server.requests.find((r) => r.method === "POST")).toMatchObject({
      path: "/api/projects/proj-1/agents/notes_agent/plugins",
      body: { names: ["desk"] },
    });
    expect(out()).toContain(t.agent.pluginInstalled("desk", "notes_agent"));
    expect(out()).toContain(t.agent.pluginWorkbench("desk", "2026.11.28.1"));
    expect(out()).not.toContain("slides");
    expect(out()).toContain(
      t.plugin.mcpServerLine("desk-index", "stdio", "node /plugins/desk/index.mjs"),
    );
  });

  it("names the agent explicitly: without --agent-id nothing is sent", async () => {
    expect(await cli(["agent", "plugin", "install", "desk"])).not.toBe(0);
    expect(server.requests.filter((r) => r.method === "POST")).toEqual([]);
  });

  it("uninstalls a plugin from the agent, and fails when a part stayed", async () => {
    server.plugins.agentRemove = () => ({
      body: {
        removed: { skills: [], hooks: [], mcpServers: [], workbenches: [] },
        failed: [{ kind: "workbench", name: "desk", error: "busy" }],
      },
    });
    expect(await cli(["agent", "plugin", "remove", "desk", "--agent-id", "notes_agent"])).not.toBe(
      0,
    );
    expect(server.requests.find((r) => r.method === "DELETE")?.path).toBe(
      "/api/projects/default_project/agents/notes_agent/plugins/desk",
    );
    expect(out()).toContain(t.agent.pluginRemoved("desk", "notes_agent"));
    expect(out()).toContain(t.agent.pluginRemoveFailed("workbench", "desk", "busy"));
  });
});

describe("penguin plugin remove and list", () => {
  it("removes a plugin by name, and lists what remains with its state", async () => {
    server.plugins.listed = [
      { specifier: "@acme/sandbox-x", active: true, builtin: false, modules: [], replaces: [] },
      {
        specifier: "@acme/broken",
        active: false,
        builtin: false,
        modules: [],
        replaces: [],
        error: "entry missing",
      },
    ];
    server.plugins.library = [
      { name: "notes", package: "@acme/notes", version: "1.0.0", source: "installed" },
      { name: "a2ui", package: "@penguinharness/a2ui", version: "0.2.13", source: "builtin" },
    ];
    expect(await cli(["plugin", "remove", "@acme/broken"])).toBe(0);
    expect(server.requests.find((r) => r.method === "DELETE")).toMatchObject({
      path: "/api/projects/default_project/plugins/installed",
      search: "?specifier=%40acme%2Fbroken",
    });
    expect(out()).toContain(t.plugin.removed("@acme/broken"));

    stdout.length = 0;
    expect(await cli(["plugin", "list"])).toBe(0);
    const lines = out().split("\n");
    expect(lines.find((l) => l.includes("@acme/sandbox-x"))).toContain(t.plugin.active());
    expect(lines.find((l) => l.includes("@acme/notes"))).toContain(t.plugin.kindLibrary());
    // A built-in plugin is the build's, not installed on the server: it is not listed.
    expect(out()).not.toContain("@acme/broken");
    expect(out()).not.toContain("@penguinharness/a2ui");
  });

  it("lists a linked package of content once, as a link in the plugin library", async () => {
    server.plugins.listed = [
      {
        specifier: "@acme/desk",
        active: false,
        builtin: false,
        modules: [],
        replaces: [],
        linked: true,
        linkPath: "/work/desk",
        everywhere: false,
        machines: [],
        here: false,
      },
    ];
    server.plugins.library = [
      { name: "desk", package: "@acme/desk", version: "0.1.0", source: "installed" },
    ];
    expect(await cli(["plugin", "list"])).toBe(0);
    const rows = out()
      .split("\n")
      .filter((l) => l.includes("@acme/desk"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(t.plugin.kindLink());
    expect(rows[0]).toContain(t.plugin.inLibrary());
  });
});
