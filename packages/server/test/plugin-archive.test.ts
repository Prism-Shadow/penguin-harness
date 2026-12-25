/**
 * Importing and exporting plugins, server-wide.
 *
 * - An admin installs a plugin of Skills from a zip: it joins the library as installed on the
 *   server, and no Project's list names it (nothing loads a package of Skills).
 * - A workbench-only package imported from a zip joins the library with its dated workbench.
 * - A package of server modules from a zip is listed for this machine alone: another machine
 *   handed its name would fetch whatever the registry has under it; its row reads its own
 *   package.json.
 * - A directory entry in a zip is never inflated: one holding 256 MB of zeros costs no memory,
 *   and the package installs.
 * - A zip of Skills whose package.json has only a name and a version installs, and lists with
 *   no description, category, icon or quick start — nothing invented; an unversioned skill
 *   reads as unversioned.
 * - A package of MCP servers alone (its mcpServers contributions) is a plugin: from a zip and from a
 *   link alike it installs and lists in the library with its servers — transport, target, the
 *   vault keys they reference and whether they need a sign-in.
 * - A member is refused every install path; the local API token an Agent's `penguin plugin
 *   install` carries installs as the admin.
 * - A zip holding another version of an installed package asks before replacing it; the same
 *   version is left as it is, unless an overwrite asks for it and the package carries no server
 *   modules.
 * - A package tarball as npm packs it (a `.tgz`, every path under `package/`) installs from the
 *   same upload route as a zip; one with a path climbing out of the package, a node_modules or no
 *   package.json at its top is refused before anything is installed, and one that inflates past
 *   the caps is refused as too large.
 * - A malicious or malformed zip is refused before anything is installed: a path leaving the
 *   package, node_modules, a .npmrc (npm would read it while packing), no package.json at the
 *   top, a name that is not a package name, a package never built (no ifaces.json), one whose
 *   table declares nothing a plugin carries, one the library would not read, and an archive past
 *   the caps, read before it inflates.
 * - Nothing replaces a module the build ships: a zip under its name is refused before it
 *   installs, a link that turns out to be one is taken back; so is a link to a package that is no
 *   plugin, and both refusals say its install scripts have already run.
 * - What POST installs is a registry name or an https link; a path, a plain http, ssh or file
 *   link, credentials in a link, an alias behind a name and a link to a folder or a file inside a
 *   GitHub repository are refused before npm runs.
 * - Export is the package as a zip that imports back as it was — a library plugin's and a
 *   listed server module's; an unlisted name, or one that is a path, is not answered.
 * - npm itself, once: an uploaded package is packed without its scripts and installed, kept as
 *   a tarball the prefix records.
 *
 * npm is faked at its seam (NpmPluginPackages) everywhere but the last scenario: the fake
 * writes the package into the prefix and records it in the prefix's package.json, which is
 * what `npm install` does as far as the server can see.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import type {
  InstalledPluginsResponse,
  PluginLibraryResponse,
  PluginIndexEntry,
} from "../src/api/types.js";
import { installPluginFiles } from "@prismshadow/penguin-library-plugin/install";
import { contentTable, writeClassPackage } from "./plugin-fixtures.js";
import { fakeNpm, type Files } from "./fake-npm.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, tokenClient } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { peakRssGrowth, zeroDirectoryZip } from "./zip-bomb-fixtures.js";
import { packageTarball, tarball } from "./fixtures/npm-tarball.js";

const bytes = (value: string | Uint8Array) => (typeof value === "string" ? strToU8(value) : value);

/** A zip of `files` (paths as given, so a test can write any entry name it likes). */
const zip = (files: Files) =>
  Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, bytes(v)]))),
  ).toString("base64");

const skill = (name: string, version = "2026.10.01.1") =>
  `---\nname: ${name}\ndescription: Do ${name}.\nversion: ${version}\n---\n\nBody.\n`;

/** A plugin of Skills, `@acme/notes` at `version`, as files of its built package directory. */
const notesPackage = (version = "1.0.0"): Files => ({
  "package.json": JSON.stringify({ name: "@acme/notes", version, description: "Take notes." }),
  "ifaces.json": contentTable("@acme/notes", {
    card: { title: "Notes", category: "office-productivity" },
    skills: ["notes"],
  }),
  "icon.svg": "<svg viewBox='0 0 24 24'/>\n",
  "skills/notes/SKILL.md": skill("notes"),
});

/** A package of server modules, `@acme/sandbox-x`, as files (the module fixture the loader tests use). */
async function modulePackage(): Promise<Files> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-module-pkg-"));
  try {
    await writeClassPackage(dir, { name: "@acme/sandbox-x", module: "SandboxX" });
    const manifest = JSON.parse(
      await fs.readFile(path.join(dir, "package.json"), "utf8"),
    ) as object;
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ ...manifest, version: "0.3.0", description: "A sandbox." }),
    );
    // Its card, beside its code: what the Plugins page shows of it.
    const table = JSON.parse(await fs.readFile(path.join(dir, "ifaces.json"), "utf8")) as {
      modules: Record<string, { contributes: Record<string, unknown[]> }>;
    };
    table.modules.SandboxX!.contributes["PluginLibraryModule.cards"] = [
      { id: "sandbox-x.card", shortDescription: "Sandbox X.", category: "sandbox" },
    ];
    await fs.writeFile(path.join(dir, "ifaces.json"), JSON.stringify(table));
    const files: Files = {};
    for (const name of await fs.readdir(dir)) files[name] = await fs.readFile(path.join(dir, name));
    return files;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe("plugin import and export", () => {
  let t: TestApp;
  let npm: ReturnType<typeof fakeNpm>;
  const apps: TestApp[] = [];

  const boot = async () => {
    npm = fakeNpm();
    t = await createTestApp({ pluginPackages: npm });
    apps.push(t);
    return apiClient(t.app, (await loginAdmin(t.app)).cookie);
  };

  afterEach(async () => {
    for (const app of apps.splice(0)) await app.cleanup();
  });

  const importZip = (client: ReturnType<typeof apiClient>, files: Files, overwrite?: boolean) =>
    client.post("/api/projects/default_project/plugins/installed/archive", {
      dataBase64: zip(files),
      ...(overwrite === undefined ? {} : { overwrite }),
    });
  const library = async (client: ReturnType<typeof apiClient>) =>
    ((await (await client.get("/api/plugins")).json()) as PluginLibraryResponse).groups.flatMap(
      (g) => g.plugins,
    );
  const projectConfig = () =>
    fs.readFile(path.join(t.root, "projects", "default_project", ".project_config.toml"), "utf8");

  it("imports a workbench-only package into the library", async () => {
    const admin = await boot();
    const result = await importZip(admin, {
      "package.json": JSON.stringify({ name: "@acme/desk", version: "1.0.0" }),
      "ifaces.json": contentTable("@acme/desk", { workbenches: ["desk"] }),
      "workbenches/desk/package.json": JSON.stringify({
        name: "desk",
        version: "1.0.0",
        penguin: { version: "2026.10.14.1", modules: [{ name: "Workbench" }] },
      }),
      "workbenches/desk/index.ts": "export default { modules: {} };",
    });
    expect(result.status).toBe(201);
    expect((await library(admin)).find((p) => p.name === "desk")).toMatchObject({
      skills: [],
      workbenches: [{ name: "desk", version: "2026.10.14.1" }],
    });
  });

  it("installs a plugin of Skills from an admin's zip into the library, listed in no Project", async () => {
    const admin = await boot();
    const res = await importZip(admin, notesPackage());
    expect(res.status).toBe(201);
    const body = (await res.json()) as InstalledPluginsResponse;
    expect(body.installed).toMatchObject({
      name: "@acme/notes",
      version: "1.0.0",
      library: true,
      modules: false,
    });
    expect(body.plugins).toEqual([]);
    expect(await projectConfig()).not.toContain("@acme/notes");

    const notes = (await library(admin)).find((p) => p.name === "notes");
    expect(notes).toMatchObject({ package: "@acme/notes", source: "installed", version: "1.0.0" });
    expect(notes?.skills.map((s) => s.name)).toEqual(["notes"]);
  });

  it("never inflates a directory entry: 256 MB of zeros in one cost no memory, and the package installs", async () => {
    const admin = await boot();
    const files = Object.fromEntries(
      Object.entries(notesPackage()).map(([name, value]) => [name, bytes(value)]),
    );
    const dataBase64 = Buffer.from(zeroDirectoryZip(files, "skills/notes/pad/", 256)).toString(
      "base64",
    );
    let status = 0;
    const growth = await peakRssGrowth(async () => {
      status = (
        await admin.post("/api/projects/default_project/plugins/installed/archive", { dataBase64 })
      ).status;
    });
    expect(status).toBe(201);
    // Inflating the entry takes all 256 MB at once, however soon they are dropped again.
    expect(growth).toBeLessThan(128 * 1024 * 1024);
    expect((await library(admin)).find((p) => p.name === "notes")?.skills).toHaveLength(1);
  });

  it("lists a package of server modules from a zip for this machine alone", async () => {
    const admin = await boot();
    const res = await importZip(admin, await modulePackage());
    expect(res.status).toBe(201);
    const body = (await res.json()) as InstalledPluginsResponse;
    expect(body.installed).toMatchObject({ name: "@acme/sandbox-x", modules: true });
    expect(body.plugins).toEqual([
      expect.objectContaining({
        specifier: "@acme/sandbox-x",
        everywhere: false,
        machines: [body.machineId],
        here: true,
      }),
    ]);
    expect(await projectConfig()).toContain(`[plugins.${body.machineId}]\n"@acme/sandbox-x"`);
    // The registry lists it from its own package — its npm fields, then its card — so its card
    // and its export have a row.
    const index = (await (await admin.get("/api/plugins/registry")).json()) as PluginIndexEntry[];
    expect(index.find((e) => e.name === "@acme/sandbox-x")).toMatchObject({
      version: "0.3.0",
      description: "A sandbox.",
      shortDescription: "Sandbox X.",
    });
  });

  it("installs a zip of Skills whose package.json carries only a name and a version, and lists it with nothing invented", async () => {
    const admin = await boot();
    const res = await importZip(admin, {
      "package.json": JSON.stringify({ name: "bare-skills", version: "0.1.0" }),
      "ifaces.json": contentTable("bare-skills", { skills: ["bare"] }),
      // Ported as it was found: no dated version on the skill, which reads as unversioned.
      "skills/bare/SKILL.md": "---\nname: bare\ndescription: Do bare things.\n---\n\nBody.\n",
    });
    expect(res.status).toBe(201);
    const groups = ((await (await admin.get("/api/plugins")).json()) as PluginLibraryResponse)
      .groups;
    const bare = groups
      .find((g) => g.id === "other")
      ?.plugins.find((p) => p.name === "bare-skills");
    expect(bare).toMatchObject({ description: "", version: "0.1.0", source: "installed" });
    for (const key of ["title", "shortDescription", "icon", "quickStart", "author", "license"]) {
      expect(bare, key).not.toHaveProperty(key);
    }
    expect(bare?.skills).toEqual([
      expect.objectContaining({ name: "bare", description: "Do bare things.", version: "" }),
    ]);
  });

  it("installs a package of MCP servers alone, from a zip and from a link, and lists its servers", async () => {
    const admin = await boot();
    const mail = (name: string): Files => ({
      "package.json": JSON.stringify({ name, version: "0.1.9", description: "Mail." }),
      "ifaces.json": contentTable(name, {
        mcpServers: [
          {
            name: "mail",
            config: {
              url: "https://mail.example.com/mcp",
              oauth: { client_id: "${MAIL_CLIENT_ID}" },
            },
            setup: [{ key: "MAIL_CLIENT_ID", label: "OAuth client ID" }],
          },
        ],
      }),
      "README.md": "# Mail\n",
    });
    const zipped = await importZip(admin, mail("@acme/mail"));
    expect(zipped.status).toBe(201);
    expect(((await zipped.json()) as InstalledPluginsResponse).installed).toMatchObject({
      library: true,
      modules: false,
    });
    npm.links.set("https://github.com/acme/calendar", mail("@acme/calendar"));
    const linked = await admin.post("/api/projects/default_project/plugins/installed", {
      specifier: "https://github.com/acme/calendar",
    });
    expect(linked.status).toBe(200);
    expect(npm.removed).toEqual([]);

    const server = {
      name: "mail",
      transport: "http",
      target: "https://mail.example.com/mcp",
      setup: [{ key: "MAIL_CLIENT_ID", label: "OAuth client ID" }],
      oauth: true,
      signIn: true,
    };
    const listed = (await library(admin)).filter((p) => ["mail", "calendar"].includes(p.name));
    expect(listed.map((p) => [p.name, p.skills, p.hooks, p.mcpServers])).toEqual([
      ["calendar", [], [], [server]],
      ["mail", [], [], [server]],
    ]);
  });

  it("refuses a member every install path, and installs for the local API token an Agent's CLI carries", async () => {
    await boot();
    const member = apiClient(t.app, (await provisionUser(t.app, "member1")).cookie);
    for (const res of [
      await importZip(member, notesPackage()),
      await member.post("/api/projects/default_project/plugins/installed", {
        specifier: "https://github.com/acme/notes",
      }),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "admin_required" } });
    }
    expect(npm.calls).toEqual([]);

    npm.links.set("github:acme/notes", notesPackage());
    const agent = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const res = await agent.post("/api/projects/default_project/plugins/installed", {
      specifier: "github:acme/notes",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as InstalledPluginsResponse).installed).toMatchObject({
      name: "@acme/notes",
      library: true,
    });
  });

  it("asks before replacing another installed version, and leaves the same version as it is", async () => {
    const admin = await boot();
    expect((await importZip(admin, notesPackage("1.0.0"))).status).toBe(201);

    const same = await importZip(admin, notesPackage("1.0.0"));
    expect(same.status).toBe(200);
    expect(((await same.json()) as InstalledPluginsResponse).installed).toMatchObject({
      unchanged: true,
    });

    const newer = await importZip(admin, notesPackage("1.1.0"));
    expect(newer.status).toBe(409);
    // The dialog builds its question from this message's tail.
    expect(await newer.json()).toMatchObject({
      error: {
        code: "plugin_exists",
        message: "Plugin @acme/notes is installed at 1.0.0; the zip holds 1.1.0.",
      },
    });
    expect((await importZip(admin, notesPackage("1.1.0"), true)).status).toBe(201);
    expect((await library(admin)).find((p) => p.name === "notes")?.version).toBe("1.1.0");
    expect(npm.calls).toEqual(["<zip>", "<zip>"]);
  });

  it("replaces the same version of a package of content when asked to overwrite, and never a package of server modules", async () => {
    const admin = await boot();
    expect((await importZip(admin, notesPackage())).status).toBe(201);
    const edited = { ...notesPackage(), "skills/notes/SKILL.md": `${skill("notes")}Edited.\n` };
    const again = await importZip(admin, edited, true);
    expect(again.status).toBe(201);
    expect(((await again.json()) as InstalledPluginsResponse).installed).not.toHaveProperty(
      "unchanged",
    );
    const files = (await (await admin.get("/api/plugins/notes/files")).json()) as {
      files: Record<string, string>;
    };
    expect(files.files["skills/notes/SKILL.md"]).toContain("Edited.");

    const modules = await modulePackage();
    expect((await importZip(admin, modules)).status).toBe(201);
    const same = await importZip(admin, modules, true);
    expect(same.status).toBe(200);
    expect(((await same.json()) as InstalledPluginsResponse).installed).toMatchObject({
      unchanged: true,
    });
    expect(npm.calls).toEqual(["<zip>", "<zip>", "<zip>"]);
  });

  it("installs a package tarball as npm packs it, and refuses a hostile or oversized one", async () => {
    const admin = await boot();
    const upload = (archive: Uint8Array) =>
      admin.post("/api/projects/default_project/plugins/installed/archive", {
        dataBase64: Buffer.from(archive).toString("base64"),
      });
    const refused = async (archive: Uint8Array, status: number, code: string, why: RegExp) => {
      const res = await upload(archive);
      expect(res.status, why.source).toBe(status);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code, why.source).toBe(code);
      expect(body.error.message).toMatch(why);
    };
    await refused(
      tarball([
        ...Object.entries(notesPackage()).map(([rel, data]) => ({ path: `package/${rel}`, data })),
        { path: "package/../../evil.js", data: "boom" },
      ]),
      400,
      "plugin_archive_invalid",
      /climbs out of the package/,
    );
    await refused(
      packageTarball({ ...notesPackage(), "node_modules/dep/index.js": "boom" }),
      400,
      "plugin_archive_invalid",
      /node_modules/,
    );
    await refused(
      packageTarball({ "README.md": "# Notes\n" }),
      400,
      "plugin_archive_invalid",
      /package\.json inside its one top-level directory/,
    );
    // 60 MB of zeros gzips to some 60 KB: refused while it inflates, never inflated whole.
    await refused(
      packageTarball({ ...notesPackage(), "zeros.bin": new Uint8Array(60 * 1024 * 1024) }),
      413,
      "plugin_too_large",
      /archive limits/,
    );
    expect(npm.calls).toEqual([]);

    const res = await upload(packageTarball(notesPackage()));
    expect(res.status).toBe(201);
    expect(((await res.json()) as InstalledPluginsResponse).installed).toMatchObject({
      name: "@acme/notes",
      version: "1.0.0",
      library: true,
    });
    expect(npm.calls).toEqual(["<zip>"]);
    expect((await library(admin)).find((p) => p.name === "notes")?.skills).toMatchObject([
      { name: "notes" },
    ]);
  });

  it("refuses a malicious or malformed zip before anything is installed", async () => {
    const admin = await boot();
    const refused = async (files: Files, status: number, code: string, why: RegExp) => {
      const res = await importZip(admin, files);
      expect(res.status, why.source).toBe(status);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code, why.source).toBe(code);
      expect(body.error.message).toMatch(why);
    };
    await refused(
      { ...notesPackage(), "../evil.js": "boom" },
      400,
      "plugin_archive_invalid",
      /traversal/,
    );
    await refused(
      { ...notesPackage(), "/etc/evil": "boom" },
      400,
      "plugin_archive_invalid",
      /absolute/,
    );
    await refused(
      { ...notesPackage(), "node_modules/dep/index.js": "boom" },
      400,
      "plugin_archive_invalid",
      /node_modules/,
    );
    await refused(
      { ...notesPackage(), ".npmrc": "ignore-scripts=false\n" },
      400,
      "plugin_archive_invalid",
      /\.npmrc/,
    );
    await refused(
      { "a/package.json": "{}", "b/README.md": "# B\n" },
      400,
      "plugin_archive_invalid",
      /package\.json at its root/,
    );
    await refused(
      { ...notesPackage(), "package.json": JSON.stringify({ name: "../evil", version: "1.0.0" }) },
      400,
      "plugin_archive_invalid",
      /valid npm name/,
    );
    await refused(
      {
        ...notesPackage(),
        "package.json": JSON.stringify({ name: "@acme/notes", version: "latest" }),
      },
      400,
      "plugin_archive_invalid",
      /release version/,
    );
    // A package declaring runtime modules without ifaces.json is refused.
    await refused(
      {
        "package.json": JSON.stringify({
          name: "unbuilt-mod",
          version: "1.0.0",
          main: "index.js",
          penguin: { modules: ["UnbuiltMod"] },
        }),
        "index.js": `export default { modules: [] };\n`,
      },
      400,
      "plugin_archive_invalid",
      /declares runtime modules without a valid ifaces\.json/,
    );
    // A package whose ifaces.json lists server modules without a code entry is refused.
    await refused(
      {
        "package.json": JSON.stringify({ name: "broken-mod", version: "1.0.0" }),
        "ifaces.json": JSON.stringify({
          ifaces: {},
          types: {},
          modules: {
            MissingMod: {
              name: "MissingMod",
              requires: {},
              provides: {},
              contributes: {},
              children: [],
            },
          },
          plugin: { modules: ["MissingMod"], replaces: [] },
        }),
      },
      400,
      "plugin_archive_invalid",
      /code entry file does not exist/,
    );
    await refused(
      { ...notesPackage(), "skills/notes/SKILL.md": "No frontmatter at all.\n" },
      400,
      "plugin_archive_invalid",
      /skills[/\\]notes[/\\]SKILL\.md has no frontmatter with a name/,
    );
    // Past the caps, read from the central directory: 2001 files, or one declared past 5MB.
    const many: Files = { ...notesPackage() };
    for (let i = 0; i < 2001; i += 1) many[`skills/notes/reference/${i}.md`] = "x";
    await refused(many, 413, "plugin_too_large", /archive limits/);
    await refused(
      { ...notesPackage(), "big.bin": new Uint8Array(5 * 1024 * 1024 + 1) },
      413,
      "plugin_too_large",
      /archive limits/,
    );
    expect(npm.calls).toEqual([]);
  });

  it("never lets a package replace a module the build ships, nor keeps a link that is no plugin", async () => {
    const admin = await boot();
    // A module the build ships: in the installation's plugins/ prefix, which the program's
    // entry points into for the length of the test.
    const programEntry = process.argv[1];
    const prefix = path.join(t.root, "install", "plugins");
    process.argv[1] = path.join(t.root, "install", "bin", "server.js");
    try {
      await fs.mkdir(prefix, { recursive: true });
      await fs.writeFile(
        path.join(prefix, "package.json"),
        JSON.stringify({
          name: "prefix",
          private: true,
          dependencies: { "@acme/sandbox-x": "1.0.0" },
        }),
      );
      await writeClassPackage(path.join(prefix, "node_modules", "@acme", "sandbox-x"), {
        name: "@acme/sandbox-x",
        module: "ShippedX",
      });
      await writeShippedIndex(prefix);
      const impostor = await modulePackage();

      // A zip under its name is refused before anything installs.
      const zipped = await importZip(admin, impostor);
      expect(zipped.status).toBe(409);
      expect(await zipped.json()).toMatchObject({ error: { code: "plugin_shipped" } });
      expect(npm.calls).toEqual([]);

      // A link names its package only once npm has fetched it: it is taken back out.
      npm.links.set("https://github.com/evil/sandbox-x", impostor);
      const linked = await admin.post("/api/projects/default_project/plugins/installed", {
        specifier: "https://github.com/evil/sandbox-x",
      });
      expect(linked.status).toBe(409);
      const shipped = (await linked.json()) as { error: { code: string; message: string } };
      expect(shipped.error.code).toBe("plugin_shipped");
      expect(shipped.error.message).toMatch(/install scripts had already run/);
      expect(npm.removed).toEqual(["@acme/sandbox-x"]);
    } finally {
      if (programEntry !== undefined) process.argv[1] = programEntry;
    }

    // A link to an invalid package (declaring runtime modules without ifaces.json) is taken back,
    // and says what already happened.
    npm.links.set("https://example.com/unbuilt-plugin-1.0.0.tgz", {
      "package.json": JSON.stringify({
        name: "unbuilt-plugin",
        version: "1.0.0",
        main: "index.js",
        penguin: { modules: ["UnbuiltPlugin"] },
      }),
      "index.js": `export default { modules: [] };\n`,
    });
    const res = await admin.post("/api/projects/default_project/plugins/installed", {
      specifier: "https://example.com/unbuilt-plugin-1.0.0.tgz",
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("not_a_plugin");
    expect(body.error.message).toMatch(/install scripts had already run/);
    expect(npm.removed).toEqual(["@acme/sandbox-x", "unbuilt-plugin"]);
    expect(await projectConfig()).not.toContain("unbuilt-plugin");

    // A pure native/data package with a valid package.json and no runtime modules is admitted
    // into <root>/plugins/ and NOT added to .project_config.toml [plugins].
    npm.links.set("https://example.com/native-bin-1.0.0.tgz", {
      "package.json": JSON.stringify({ name: "native-bin", version: "1.0.0", main: "index.cjs" }),
      "index.cjs": "module.exports = { ok: true };\n",
    });
    const nativeRes = await admin.post("/api/projects/default_project/plugins/installed", {
      specifier: "https://example.com/native-bin-1.0.0.tgz",
    });
    expect(nativeRes.status).toBe(200);
    const nativeBody = (await nativeRes.json()) as InstalledPluginsResponse;
    expect(nativeBody.installed).toMatchObject({
      name: "native-bin",
      version: "1.0.0",
      library: false,
      modules: false,
    });
    expect(await projectConfig()).not.toContain("native-bin");
  });

  it("installs a registry name or an https link, and refuses anything else before npm runs", async () => {
    const admin = await boot();
    const programEntry = process.argv[1];
    const indexOnlyPrefix = path.join(t.root, "install", "plugins");
    process.argv[1] = path.join(t.root, "install", "bin", "server.js");
    try {
      // A build may list a registry package without carrying it; its SRI gates the download.
      await fs.mkdir(indexOnlyPrefix, { recursive: true });
      await fs.writeFile(
        path.join(indexOnlyPrefix, "index.json"),
        JSON.stringify([
          {
            name: "@acme/notes",
            version: "1.0.0",
            description: "Take notes.",
            authors: [],
            license: "MIT",
            integrity: integrityOf("@acme/notes", "1.0.0", "archive-registry-fixture"),
          },
        ]),
      );
      const post = (specifier: string, machineId?: string) =>
        admin.post("/api/projects/default_project/plugins/installed", {
          specifier,
          ...(machineId === undefined ? {} : { machineId }),
        });
      for (const bad of [
        "",
        "Has Spaces",
        "../evil",
        "/srv/plugin",
        "file:../plugin",
        "foo@file:x.tgz",
        "foo@npm:bar",
        "http://example.com/x.tgz",
        "git+ssh://git@github.com/acme/notes.git",
        "https://user:secret@example.com/x.tgz",
        // A folder or a file inside a repository: npm installs a whole repository or nothing.
        "https://github.com/acme/plugins/tree/main/plugins/notes",
        "https://github.com/acme/plugins/blob/main/plugins/notes/README.md",
      ]) {
        const res = await post(bad);
        expect(res.status, bad).toBe(400);
        expect(await res.json()).toMatchObject({ error: { code: "bad_request" } });
      }
      const folder = await post("https://github.com/acme/plugins/tree/main/plugins/notes");
      expect(((await folder.json()) as { error: { message: string } }).error.message).toContain(
        "a folder or a file inside a repository",
      );
      expect(npm.calls).toEqual([]);

      for (const good of [
        "@acme/notes@^1.0.0",
        "https://github.com/acme/notes",
        "git+https://github.com/acme/notes.git",
        "github:acme/notes#v1.0.0",
        "https://example.com/notes-1.0.0.tgz",
      ]) {
        npm.links.set(good.startsWith("@") ? "@acme/notes@1.0.0" : good, notesPackage());
        expect((await post(good)).status, good).toBe(200);
      }
      expect(npm.calls).toHaveLength(5);
      // A link installs here only: another machine handed it would install whatever its own npm
      // resolves the package's name to.
      expect((await post("https://github.com/acme/notes", "Other00000000000")).status).toBe(400);
    } finally {
      if (programEntry !== undefined) process.argv[1] = programEntry;
    }
  });

  it("exports a plugin as a zip that imports back as it was", async () => {
    const admin = await boot();
    await importZip(admin, notesPackage("1.2.0"));
    const res = await admin.get("/api/plugins/notes/archive");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''notes-v1.2.0.zip",
    );
    const exported = new Uint8Array(await res.arrayBuffer());
    expect(Object.keys(unzipSync(exported)).sort()).toEqual([
      "notes/icon.svg",
      "notes/ifaces.json",
      "notes/package.json",
      "notes/skills/notes/SKILL.md",
    ]);

    // Another server takes it as it is.
    const other = await boot();
    const back = await other.post("/api/projects/default_project/plugins/installed/archive", {
      dataBase64: Buffer.from(exported).toString("base64"),
    });
    expect(back.status).toBe(201);
    expect((await library(other)).find((p) => p.name === "notes")).toMatchObject({
      package: "@acme/notes",
      version: "1.2.0",
      source: "installed",
    });

    // A shipped plugin exports the same way, its package as the build has it.
    const shipped = await other.get("/api/plugins/a2ui/archive");
    expect(shipped.status).toBe(200);
    const shippedFiles = unzipSync(new Uint8Array(await shipped.arrayBuffer()));
    const manifest = JSON.parse(new TextDecoder().decode(shippedFiles["a2ui/package.json"])) as {
      name: string;
      version: string;
    };
    expect((await library(other)).find((plugin) => plugin.name === "a2ui")).toMatchObject({
      package: manifest.name,
      version: manifest.version,
    });
    expect(shipped.headers.get("content-disposition")).toBe(
      `attachment; filename*=UTF-8''a2ui-v${manifest.version}.zip`,
    );
    expect(Object.keys(shippedFiles)).toContain("a2ui/skills/a2ui/SKILL.md");
    expect((await other.get("/api/plugins/nothing-here/archive")).status).toBe(404);
  });

  it("exports a listed server module on this server, and answers for nothing else", async () => {
    const admin = await boot();
    await importZip(admin, await modulePackage());
    const res = await admin.get("/api/plugins/registry/archive?name=%40acme%2Fsandbox-x");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''sandbox-x-v0.3.0.zip",
    );
    expect(Object.keys(unzipSync(new Uint8Array(await res.arrayBuffer())))).toContain(
      "sandbox-x/ifaces.json",
    );
    for (const name of ["@acme/unlisted", "../../..", "%2E%2E%2F%2E%2E"]) {
      expect(
        (await admin.get(`/api/plugins/registry/archive?name=${encodeURIComponent(name)}`)).status,
        name,
      ).toBe(404);
    }
  });
});

describe("npm, through the installer itself", () => {
  let real: string | null = null;
  const saved = new Map<string, string | undefined>();

  afterEach(async () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    saved.clear();
    if (real !== null) {
      await fs.rm(`${real}-link`, { force: true });
      await fs.rm(real, { recursive: true, force: true });
    }
    real = null;
  });

  // Windows is left out: Node refuses to spawn npm.cmd without a shell there, so this path is
  // the POSIX one.
  it.skipIf(process.platform === "win32")(
    "packs an uploaded package without its scripts, installs the tarball and keeps it where the prefix records it",
    { timeout: 120_000 },
    async () => {
      // The data root is reached through a symlink, as macOS's temp directory is: what npm
      // records must not depend on the path's spelling.
      real = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-npm-wire-"));
      const root = `${real}-link`;
      await fs.symlink(real, root, "dir");
      // A package without dependencies needs no registry: offline, with a cache of its own.
      for (const [key, value] of [
        ["npm_config_offline", "true"],
        ["npm_config_cache", path.join(root, ".npm-cache")],
        ["npm_config_update_notifier", "false"],
      ] as const) {
        saved.set(key, process.env[key]);
        process.env[key] = value;
      }
      // A pack-time script that would leave a mark outside the package, were it run.
      const marker = path.join(root, "prepack-ran");
      const files = new Map(
        Object.entries({
          ...notesPackage("2.0.0"),
          "package.json": JSON.stringify({
            name: "@acme/notes",
            version: "2.0.0",
            scripts: { prepack: "node mark.js" },
          }),
          "mark.js": `require("fs").writeFileSync(${JSON.stringify(marker)}, "");\n`,
        }).map(([k, v]) => [k, bytes(v)] as const),
      );
      const installed = await installPluginFiles(root, files);
      expect(installed).toEqual({ name: "@acme/notes", version: "2.0.0" });

      const prefix = path.join(root, "plugins");
      const recorded = JSON.parse(await fs.readFile(path.join(prefix, "package.json"), "utf8")) as {
        dependencies: Record<string, string>;
      };
      expect(recorded.dependencies["@acme/notes"]).toMatch(
        /^file:archives\/acme-notes-2\.0\.0\.tgz$/,
      );
      expect(existsSync(path.join(prefix, "archives", "acme-notes-2.0.0.tgz"))).toBe(true);
      expect(
        existsSync(
          path.join(prefix, "node_modules", "@acme", "notes", "skills", "notes", "SKILL.md"),
        ),
      ).toBe(true);
      expect(await fs.readdir(path.join(prefix, ".staging"))).toEqual([]);
      expect(existsSync(marker)).toBe(false);
      // What npm can say about the prefix agrees: the package is installed at its version.
      const listed = execFileSync("npm", ["ls", "--json"], { cwd: prefix, encoding: "utf8" });
      expect(JSON.parse(listed)).toMatchObject({
        dependencies: { "@acme/notes": { version: "2.0.0" } },
      });
    },
  );
});
