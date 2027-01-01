/**
 * `penguin plugin`, driven through `cli()` in-process against the fake server:
 *
 * - `install` asks the Project's server to install the specifier, with the local API token,
 *   and says what landed — a plugin of Skills goes to the library, server modules are loaded.
 * - The server's refusal reaches the caller as it said it, with a failing exit code.
 * - Ctrl-C during an install asks the server to cancel the run the install named: once the
 *   server has rolled it back the CLI says it was cancelled and exits 130; an install already
 *   past its commit point is said to be finishing, and its answer is waited for.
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
 * - A local `.tgz` as npm packs it (every path under `package/`) is unpacked and installs as its
 *   directory would: zipped under one directory and posted to the zip route.
 * - Given a tarball, try loads it without a server, ignores unused source exports and reports
 *   a missing runtime import against the consuming entry.
 * - A tarball with a path that climbs out of the package, or without package.json at its top, is
 *   reported, nothing is posted, and nothing lands beside the scratch directory.
 * - A tarball of a few MB whose large text files come before small ones installs whole; one that
 *   unpacks past the server's 50 MB is refused with the reason, a failing exit code and no post.
 * - `link` takes any kind of plugin, a package of workbenches alone included, and names the way
 *   onto an agent; a built package that carries nothing is refused before anything is sent.
 * - `build` writes the package's ifaces.json with the harness's own generator — the package needs
 *   no node_modules — and says what it carries; it needs a tsconfig.json, and finds the generator
 *   beside a bundled CLI before core's bin.
 * - `list` shows a linked package of content once, as a link in the plugin library.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cli } from "../src/index.js";
import { penguinKitScript } from "../src/commands/plugin.js";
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
    expect(out()).toContain(t.plugin.libraryNext("@acme/notes"));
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

describe("penguin plugin install, interrupted with Ctrl-C", () => {
  /** Holds the install's answer open until the test hands one over. */
  const heldInstall = () => {
    let answer!: (a: { status?: number; body: unknown }) => void;
    server.plugins.install = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    return (a: { status?: number; body: unknown }) => answer(a);
  };

  /** Starts the install and answers the SIGINT handler it registered. */
  const startInstall = async () => {
    const before = new Set(process.listeners("SIGINT"));
    const command = cli(["plugin", "install", "@acme/notes"]);
    await vi.waitFor(() => expect(server.requests.some((r) => r.method === "POST")).toBe(true));
    const onSigint = process.listeners("SIGINT").find((l) => !before.has(l))!;
    return { command, interrupt: () => onSigint("SIGINT") };
  };

  it("cancels the run on the server, says so once it is rolled back, and exits 130", async () => {
    const answer = heldInstall();
    const cancelled: string[] = [];
    server.plugins.cancelRun = (run) => {
      cancelled.push(run);
      // The server stops the install and rolls it back: the install's own answer says so.
      answer({
        status: 409,
        body: {
          error: {
            code: "install_cancelled",
            message: "The install was cancelled; the plugin library is as it was before it.",
          },
        },
      });
      return { status: 202, body: { state: "cancelling" } };
    };
    const { command, interrupt } = await startInstall();
    interrupt();
    expect(await command).toBe(130);
    const post = server.requests.find((r) => r.method === "POST")!;
    const run = (post.body as { run: string }).run;
    expect(run).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(cancelled).toEqual([run]);
    expect(stderr.join("")).toContain(t.plugin.cancelling());
    expect(stderr.join("")).toContain(t.plugin.cancelled());
    expect(out()).not.toContain(t.plugin.installed("@acme/notes", "1.0.0"));
  });

  it("says an install past its commit point is finishing, and reports it once it lands", async () => {
    const answer = heldInstall();
    server.plugins.cancelRun = () => ({
      status: 409,
      body: { error: { code: "install_committing", message: "It is finishing." } },
    });
    const { command, interrupt } = await startInstall();
    interrupt();
    await vi.waitFor(() => expect(stderr.join("")).toContain(t.plugin.finishing()));
    answer({
      body: { installed: { name: "@acme/notes", version: "1.0.0", library: true, modules: false } },
    });
    expect(await command).toBe(0);
    expect(out()).toContain(t.plugin.installed("@acme/notes", "1.0.0"));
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
    expect(out()).toContain(t.plugin.libraryNext("@acme/notes"));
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

/** A gzipped ustar archive of `files`, each path written into its header exactly as given. */
function tgz(files: Record<string, string>): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const header = Buffer.alloc(512);
    header.write(name, 0, 100);
    header.write("0000644\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(`${data.byteLength.toString(8).padStart(11, "0")}\0`, 124);
    header.write("00000000000\0", 136);
    header.write("        ", 148);
    header.write("0", 156);
    header.write("ustar\0", 257);
    header.write("00", 263);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.byteLength % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

describe("penguin plugin install and try <file.tgz>", () => {
  let work: string;
  beforeEach(async () => {
    work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cli-plugin-tgz-"));
  });
  afterEach(async () => {
    await fs.rm(work, { recursive: true, force: true });
  });

  const NOTES = {
    "package/package.json": JSON.stringify({ name: "@acme/notes", version: "1.0.0" }),
    "package/ifaces.json": table("@acme/notes", {
      "PluginLibraryModule.skills": [
        { id: "notes.skill.notes", name: "notes", path: "skills/notes" },
      ],
    }),
    "package/skills/notes/SKILL.md":
      "---\nname: notes\ndescription: Take notes.\nversion: 2026.10.10.1\n---\n\nBody.\n",
  };

  /** Writes `files` as a tarball named `name` in the work directory; answers its path. */
  const packed = async (files: Record<string, string>, name = "acme-notes-1.0.0.tgz") => {
    const file = path.join(work, name);
    await fs.writeFile(file, tgz(files));
    return file;
  };

  // In-process tests run under Vitest. Re-entry must use the real Penguin CLI.
  const trial = async (file: string) => {
    const argv = process.argv;
    const entry = path.resolve(import.meta.dirname, "../dist/penguin.js");
    const bin = path.join(work, "penguin");
    if (process.platform !== "win32") await fs.symlink(entry, bin);
    process.argv = [process.execPath, process.platform === "win32" ? entry : bin];
    try {
      return await cli(["plugin", "try", file]);
    } finally {
      process.argv = argv;
    }
  };

  it("configures a package-local MCP server from the trial prefix without starting it", async () => {
    const file = await packed({
      "package/package.json": JSON.stringify({ name: "@ported/mail", version: "0.1.9" }),
      "package/ifaces.json": table("@ported/mail", {
        "PluginLibraryModule.mcpServers": [
          {
            id: "mail.mcp.mail-local",
            name: "mail-local",
            config: { command: "node", args: ["${PLUGIN_ROOT}/server.mjs", "--stdio"] },
          },
        ],
      }),
      "package/server.mjs": "export {};\n",
    });
    expect(await trial(file), stderr.join("")).toBe(0);
    expect(out()).toContain("MCP mail-local (configured, not started)");
    expect(server.requests).toHaveLength(0);
  }, 30_000);

  it("tries a packed skill without contacting the server or checking unused exports", async () => {
    const file = await packed({
      ...NOTES,
      "package/package.json": JSON.stringify({
        name: "@acme/notes",
        version: "1.0.0",
        exports: { "./web": "./src/web.ts" },
      }),
    });
    vi.stubEnv("PENGUIN_HOME", path.join(work, "home"));
    try {
      expect(await trial(file), stderr.join("")).toBe(0);
      expect(existsSync(path.join(work, "home", "plugins"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(out()).toContain("@acme/notes@1.0.0");
    expect(server.requests).toHaveLength(0);
  }, 30_000);

  it("names a declared Workbench missing from the archive", async () => {
    const file = await packed({
      "package/package.json": DESK["package.json"],
      "package/ifaces.json": DESK["ifaces.json"],
    });
    expect(await trial(file)).toBe(1);
    expect(stderr.join("")).toContain("workbenches/desk: Workbench not installed");
  }, 30_000);

  it("reports a Workbench even when its update owner has changed", async () => {
    const name = "agent-evaluation";
    const file = await packed({
      "package/package.json": JSON.stringify({ name, version: "1.0.0" }),
      "package/ifaces.json": table(name, {
        "PluginLibraryModule.workbenches": [
          { id: "eval.desk", name: "benchmark", path: "workbenches/benchmark" },
        ],
      }),
      "package/workbenches/benchmark/package.json": DESK["workbenches/desk/package.json"],
    });
    expect(await trial(file)).toBe(0);
    expect(out()).toContain("workbenches/benchmark@2026.11.28.1 (installed, not launched)");
    expect(server.requests).toHaveLength(0);
  }, 30_000);

  it("keeps a valid skill and shows why the library skipped a Workbench", async () => {
    const file = await packed({
      ...NOTES,
      "package/ifaces.json": table("@acme/notes", {
        "PluginLibraryModule.skills": [
          { id: "notes.skill.notes", name: "notes", path: "skills/notes" },
        ],
        "PluginLibraryModule.workbenches": [
          { id: "notes.slides", name: "slides", path: "workbenches/slides-v2" },
        ],
      }),
    });
    expect(await trial(file)).toBe(0);
    expect(out()).toContain("skills/notes (installed)");
    expect(out()).toContain('name "slides" is not the name of its directory workbenches/slides-v2');
    expect(out()).not.toContain("installed, not launched");
  }, 30_000);

  it("admits data packages without pretending to load a server module", async () => {
    const file = await packed({
      "package/package.json": JSON.stringify({ name: "native-bin", version: "1.0.0" }),
    });
    expect(await trial(file)).toBe(0);
    expect(out()).toContain("native-bin@1.0.0: package.json (no runtime modules)");
  }, 30_000);

  it("does not treat a plugin exiting with help text as a successful load", async () => {
    const file = await packed({
      "package/package.json": JSON.stringify({
        name: "@acme/notes",
        version: "1.0.0",
        main: "./index.js",
      }),
      "package/index.js": 'console.log("usage"); process.exit(0);',
      "package/ifaces.json": table("@acme/notes", {}),
    });
    expect(await trial(file)).toBe(1);
    expect(stderr.join("")).toContain("Plugin load did not finish");
  }, 30_000);

  it("names the server entry and the file it imports only from the checkout", async () => {
    await fs.writeFile(path.join(work, "database.js"), "export default 1;");
    const file = await packed({
      "package/package.json": JSON.stringify({
        name: "@acme/notes",
        version: "1.0.0",
        type: "module",
        main: "./index.js",
      }),
      "package/index.js": 'import "./database.js";',
      "package/ifaces.json": table("@acme/notes", {}),
    });
    expect(await trial(file)).toBe(1);
    expect(stderr.join("")).toContain("index.js");
    expect(stderr.join("")).toContain("database.js");
    expect(server.requests).toHaveLength(0);
  }, 30_000);

  it("unpacks a package tarball and posts it to the zip route as its directory", async () => {
    const file = await packed(NOTES);
    expect(await cli(["plugin", "install", file, "--project-id", "proj-1"])).toBe(0);
    const post = server.requests.find((r) => r.method === "POST");
    expect(post?.path).toBe("/api/projects/proj-1/plugins/installed/archive");
    const zip = unzipSync(new Uint8Array(Buffer.from(String(post?.body?.dataBase64), "base64")));
    expect(Object.keys(zip).sort()).toEqual([
      "notes/ifaces.json",
      "notes/package.json",
      "notes/skills/notes/SKILL.md",
    ]);
    expect(out()).toContain(t.plugin.installed("@acme/notes", "1.0.0"));
  });

  it("refuses a tarball whose path climbs out of the package, or that has no package.json, and posts nothing", async () => {
    const climbing = await packed(
      { ...NOTES, "package/../../escaped.txt": "boom" },
      "climbing.tgz",
    );
    expect(await cli(["plugin", "install", climbing])).not.toBe(0);
    expect(stderr.join("")).toContain(`${climbing} cannot be unpacked`);
    expect(stderr.join("")).toContain("climbs out of the package");
    expect(existsSync(path.join(os.tmpdir(), "escaped.txt"))).toBe(false);

    const bare = await packed({ "package/README.md": "# Notes\n" }, "bare.tar.gz");
    expect(await cli(["plugin", "install", bare])).not.toBe(0);
    expect(stderr.join("")).toContain(t.plugin.tarballNoManifest(bare));
    expect(server.requests.filter((r) => r.method === "POST")).toEqual([]);
  });

  it("installs a tarball of a few MB whose large text files come before small ones, as its directory would", async () => {
    // A workbench carrying base64 previews, as npm packs it: a dozen files of ~220 KB of base64
    // (random, so gzip shrinks them by a quarter only), then small files.
    const previews = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        `package/skills/notes/previews/style-${i}.b64`,
        randomBytes(165 * 1024).toString("base64"),
      ]),
    );
    const file = await packed({
      ...NOTES,
      ...previews,
      "package/skills/notes/index.html": "<!doctype html><title>Notes</title>\n",
    });
    expect((await fs.stat(file)).size).toBeGreaterThan(1.5 * 1024 * 1024);

    expect(await cli(["plugin", "install", file, "--project-id", "proj-1"])).toBe(0);
    const post = server.requests.find((r) => r.method === "POST");
    expect(post?.path).toBe("/api/projects/proj-1/plugins/installed/archive");
    const zip = unzipSync(new Uint8Array(Buffer.from(String(post?.body?.dataBase64), "base64")));
    expect(Object.keys(zip).sort()).toEqual(
      [
        "notes/ifaces.json",
        "notes/package.json",
        "notes/skills/notes/SKILL.md",
        "notes/skills/notes/index.html",
        ...Object.keys(previews).map((rel) => rel.replace(/^package\//, "notes/")),
      ].sort(),
    );
    for (const [rel, text] of Object.entries(previews)) {
      expect(strFromU8(zip[rel.replace(/^package\//, "notes/")]!)).toBe(text);
    }
    expect(out()).toContain(t.plugin.installed("@acme/notes", "1.0.0"));
  });

  it("refuses a tarball that unpacks past the server's 50 MB with the reason, fails, and posts nothing", async () => {
    const file = await packed({
      ...NOTES,
      "package/assets/blank.txt": "\0".repeat(51 * 1024 * 1024),
    });

    expect(await cli(["plugin", "install", file])).not.toBe(0);
    expect(stderr.join("")).toContain(`${file} cannot be unpacked, so nothing was sent`);
    expect(stderr.join("")).toContain("unpacks to more than 50 MB");
    expect(server.requests.filter((r) => r.method === "POST")).toEqual([]);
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
    expect(out()).toContain(t.plugin.libraryNext("@acme/desk"));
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
    await fs.writeFile(path.join(work, "penguin-kit.js"), "");
    expect(penguinKitScript(path.join(work, "penguin.js"))).toBe(path.join(work, "penguin-kit.js"));
    expect(penguinKitScript()).toMatch(/penguin-core[\\/]bin[\\/]penguin-kit\.mjs$/);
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
