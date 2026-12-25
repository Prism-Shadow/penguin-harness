/**
 * `penguin plugin` — the plugins installed on the server: what the Plugins page's admin does,
 * for an Agent in a conversation or a script.
 *
 *   penguin plugin build [directory]
 *   penguin plugin list [--project-id <id>] [--json] [--server <url>]
 *   penguin plugin install <specifier> [--overwrite] [--project-id <id>] [--json] [--server <url>]
 *     (Ctrl-C cancels the install on the server, which rolls it back: plugin-install-cancel.ts)
 *   penguin plugin link <directory> [--overwrite] [--project-id <id>] [--json] [--server <url>]
 *   penguin plugin remove <name> [--project-id <id>] [--json] [--server <url>]
 *
 * `<specifier>` is an npm package name (`@scope/name`, `name@1.2.3`), an https link to a git
 * repository or a tarball (`https://github.com/o/r`, `github:o/r#tag`) — the server checks it and
 * installs it into its data root with npm — a local package directory: a directory holding a
 * package.json (it wins over a name of the same spelling) — or a local package tarball, a `.tgz`
 * or `.tar.gz` as `npm pack` writes it. A tarball is unpacked into a scratch directory with the
 * installer's own reader — a path leaving the package, a link or a device is never written, and it
 * stops at the upload caps — and then installs as that directory would. A directory is read here first with the
 * plugin library's own reader (a package that was never built — it has no ifaces.json — or that
 * the library would refuse is reported and nothing is sent), zipped without `node_modules`, `.git`, `.npmrc` or symlinks under one top-level
 * directory, and uploaded through the zip route the Plugins page's upload uses; another version of
 * the package on the server is replaced only with `--overwrite`, which also replaces the same
 * version of a package without server modules (an author re-uploading an edit). This is how an
 * Agent installs a package it built — a foreign plugin ported by the `plugin-porting` skill — since the server
 * never reads a path of its own disk.
 *
 * Installing and removing are an admin's: the CLI calls with the server's local API token, which
 * is the admin's — the authority an Agent's other `penguin` commands carry. A package of Skills,
 * hooks or MCP servers joins the plugin library (it is installed on Agents from there); a package
 * of server modules is also listed in the Project's plugins and loaded, which stops the agent runs
 * in progress on that server. After a directory install, each MCP server the package carries is
 * printed with its transport and its target — a URL the server connects to, or a command it runs.
 *
 * `link` is the other way a local directory reaches the server: instead of being zipped and
 * copied, the directory is linked into the server's plugin prefix and loaded in place — the
 * author edits the directory and the next load reads the edit. The Plugins page shows a linked
 * plugin with its link mark and its on-disk state, exactly as it shows an installed one. Any kind
 * of plugin links; a package of Skills, hooks, MCP servers or workbenches joins the library from
 * the directory, and adding it to an Agent again (`penguin agent plugin add`) copies the edit.
 *
 * `build` writes a package directory's `ifaces.json` — the table every reader reads — with this
 * harness's own generator, `penguin-kit build`: the bundle beside the CLI's in the desktop app,
 * else the bin of the @prismshadow/penguin-core the CLI runs with. Nothing is installed and
 * nothing is fetched, so it works offline and with no npm; the generator compiles with the
 * package's own `typescript` when it has one, else with the one beside the generator. The result
 * is then read as the library will read it, and what the package carries is printed. A harness
 * that carries no generator (a CLI pushed to a machine as one file) says so and names the
 * package's own build.
 *
 * `list` shows both: the server modules the Project lists, with their state on this server, and
 * the packages of Skills, hooks or MCP servers installed on the server.
 * Docs: /docs/cli § "penguin plugin".
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Command } from "commander";
import {
  IFACES_FILE,
  libraryParts,
  readLibraryPackage,
  readPackageJson,
  readPluginTable,
  resolveMCPServer,
} from "@prismshadow/penguin-core";
import type { PluginMcpServer } from "@prismshadow/penguin-core";
import type {
  InstalledPlugin,
  InstalledPluginsResponse,
  PluginLibraryResponse,
} from "@prismshadow/penguin-server/api";
import { ApiError, resolveConnection, resolveProjectId, ServerClient } from "../client.js";
import {
  extractTarballToDirectory,
  TarballError,
  zipFolder,
} from "@prismshadow/penguin-server/cli";
import { renderTable } from "../table.js";
import type { Messages } from "../i18n.js";
import { cliContext } from "../context.js";
import { discoverCliCommands, keyMatches, type InvalidReason } from "../contributions.js";
import { cancellableInstall, newRunId } from "./plugin-install-cancel.js";

const installedPath = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/plugins/installed`;

/** The server's caps on an uploaded package (its services/plugin-archive.ts), checked before anything is sent. */
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_BYTES = 14 * 1024 * 1024;

/** Never part of an uploaded package: what an install resolves, a checkout's history, npm's own configuration (the server refuses a zip carrying one). */
const LEFT_OUT = new Set(["node_modules", ".git", ".npmrc"]);

/** One listed server module's state on this server, in words. */
function moduleState(t: Messages, row: InstalledPlugin): string {
  // A link to a package of content alone: the library reads it, nothing loads it.
  if (row.linked === true && row.modules.length === 0 && !row.active && row.error === undefined)
    return t.plugin.inLibrary();
  if (row.here === false) return t.plugin.elsewhere();
  if (row.active) return t.plugin.active();
  if (row.error !== undefined) return t.plugin.failed(row.error);
  return t.plugin.pending();
}

/**
 * This harness's own plugin generator (`penguin-kit`), or null when it carries none: the bundle a
 * bundled CLI has beside it (the desktop app's build emits it there), else the bin of the
 * @prismshadow/penguin-core that Node would resolve from here.
 */
export function penguinKitScript(from: string = fileURLToPath(import.meta.url)): string | null {
  const here = path.dirname(from);
  for (const name of ["penguin-kit.js", "penguin-kit.mjs"]) {
    if (fs.existsSync(path.join(here, name))) return path.join(here, name);
  }
  for (let dir = here; ;) {
    const bin = path.join(
      dir,
      "node_modules",
      "@prismshadow",
      "penguin-core",
      "bin",
      "penguin-kit.mjs",
    );
    if (fs.existsSync(bin)) return bin;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Runs `penguin-kit build` over the package at `dir`, its stdout and stderr on this process's
 * stderr. Under the desktop app this process is Electron's, which runs a script only as Node.
 */
function runPenguinKitBuild(script: string, dir: string): boolean {
  const result = spawnSync(
    process.execPath,
    [
      script,
      "build",
      "--project",
      path.join(dir, "tsconfig.json"),
      "--out",
      path.join(dir, IFACES_FILE),
    ],
    {
      cwd: dir,
      stdio: ["ignore", 2, 2],
      env: process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
    },
  );
  return result.status === 0;
}

/** What a built package carries, one item per part, in the CLI's words. */
function carriedItems(t: Messages, dir: string): string[] {
  const parts = libraryParts(dir);
  const items: string[] = [];
  if (parts.skills || parts.hooks || parts.mcp || parts.workbenches) {
    const plugin = readLibraryPackage(dir);
    for (const w of plugin.workbenches ?? [])
      items.push(t.plugin.builtWorkbench(w.name, w.version));
    for (const s of plugin.skills) items.push(t.plugin.builtSkill(s.name, s.version));
    if (plugin.hooks) items.push(t.plugin.builtHooks(plugin.hooks.manifest.version));
    for (const m of plugin.mcpServers) items.push(t.plugin.builtMcp(m.name));
  }
  if (parts.modules) items.push(t.plugin.builtModules());
  return items;
}

/**
 * The local package directory `arg` names, or null when it names none (it is then a specifier for
 * the server): an existing directory holding a package.json — given as an absolute path, `./x`,
 * `../x`, `~/x`, or a bare name that happens to be such a directory here.
 */
export function packageDirectory(arg: string): string | null {
  const expanded =
    arg === "~" ? os.homedir() : arg.startsWith("~/") ? path.join(os.homedir(), arg.slice(2)) : arg;
  const dir = path.resolve(expanded);
  try {
    return fs.statSync(dir).isDirectory() && fs.existsSync(path.join(dir, "package.json"))
      ? dir
      : null;
  } catch {
    return null;
  }
}

/**
 * The local package tarball `arg` names, or null when it names none: an existing file whose name
 * ends in `.tgz` or `.tar.gz`, given by any path a directory may be.
 */
export function packageTarball(arg: string): string | null {
  if (!/\.(tgz|tar\.gz)$/i.test(arg)) return null;
  const expanded = arg.startsWith("~/") ? path.join(os.homedir(), arg.slice(2)) : arg;
  const file = path.resolve(expanded);
  try {
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/**
 * Unpacks a package tarball into a fresh scratch directory and hands that directory to `use`; the
 * scratch directory is removed after, whatever `use` did. The tarball's one top-level directory
 * (`package/`, as npm packs it) is dropped. Throws (nothing sent) for a tarball the reader refuses
 * — a path leaving the package, two paths one file system would take for one, a corrupt archive —
 * one past the caps, or one without package.json at its top.
 */
async function withUnpackedTarball<T>(
  t: Messages,
  file: string,
  use: (dir: string) => Promise<T>,
): Promise<T> {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-plugin-tgz-"));
  try {
    const dir = path.join(scratch, "package");
    let manifest: string | null;
    try {
      ({ manifestText: manifest } = await extractTarballToDirectory(file, dir, {
        maxUnpackedBytes: PACKAGE_CAPS.totalBytes,
        maxFiles: PACKAGE_CAPS.files,
      }));
    } catch (err) {
      if (err instanceof TarballError) throw new Error(t.plugin.tarballRefused(file, err.message));
      throw err;
    }
    if (manifest === null) throw new Error(t.plugin.tarballNoManifest(file));
    return await use(dir);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/** An MCP server's line after an install: its name, its transport and what it reaches — a URL, or the command it runs. */
function mcpServerLine(t: Messages, server: PluginMcpServer): string {
  // The library's reader resolved every server it lists, so this does not throw.
  const transport = resolveMCPServer({ name: server.name, config: server.config }).transport;
  const target =
    transport.kind === "stdio" ? [transport.command, ...transport.args].join(" ") : transport.url;
  return t.plugin.mcpServerLine(server.name, transport.kind, target);
}

/**
 * Checks a local package directory the way the server's library will read it and uploads it as a
 * zip. Throws (nothing sent) for a package the library would refuse, one that is no plugin at all,
 * or one past the caps; a 409 `plugin_exists` comes back with the way to replace it. Answers the
 * server's response and the MCP servers the package carries, as the library read them.
 */
async function uploadDirectory(
  client: ServerClient,
  t: Messages,
  projectId: string,
  dir: string,
  overwrite: boolean,
  /** The install's run, which Ctrl-C cancels (plugin-install-cancel.ts). */
  run: string,
  /** What a refusal names: the directory, or the tarball it was unpacked from. */
  shown: string = dir,
): Promise<{ res: InstalledPluginsResponse; mcpServers: PluginMcpServer[] }> {
  let name: string;
  let pluginName: string;
  let version: string;
  let mcpServers: PluginMcpServer[] = [];
  let built: boolean;
  try {
    ({ name, pluginName, version } = readPackageJson(dir).manifest);
    built = readPluginTable(dir) !== null;
  } catch (err) {
    throw new Error(t.plugin.dirRefused(shown, err instanceof Error ? err.message : String(err)));
  }
  if (!built) throw new Error(t.plugin.dirNotBuilt(shown));
  const parts = libraryParts(dir);
  const library = parts.skills || parts.hooks || parts.mcp || parts.workbenches;
  if (!library && !parts.modules) throw new Error(t.plugin.dirNotPlugin(shown));
  try {
    if (library) mcpServers = readLibraryPackage(dir).mcpServers;
  } catch (err) {
    throw new Error(t.plugin.dirRefused(shown, err instanceof Error ? err.message : String(err)));
  }
  const packed = zipFolder(dir, pluginName, PACKAGE_CAPS);
  if (packed === null) throw new Error(t.plugin.dirTooLarge(shown));
  process.stderr.write(`${t.plugin.uploading(name, version, packed.files)}\n`);
  try {
    const res = await client.request<InstalledPluginsResponse>(
      "POST",
      `${installedPath(projectId)}/archive`,
      {
        dataBase64: Buffer.from(packed.zip).toString("base64"),
        ...(overwrite ? { overwrite: true } : {}),
        run,
      },
    );
    return { res, mcpServers };
  } catch (err) {
    if (err instanceof ApiError && err.code === "plugin_exists") {
      throw new Error(`${err.message}\n${t.plugin.overwriteHint()}`);
    }
    throw err;
  }
}

export function registerPluginCommand(
  program: Command,
  t: Messages,
  opts: { language: "en" | "zh" } = { language: "en" },
): void {
  const plugin = program.command("plugin").description(t.plugin.desc);
  registerPluginCheck(plugin, t, opts);

  plugin
    .command("build [directory]")
    .description(t.plugin.buildDesc)
    .action((directory: string | undefined) => {
      const dir = path.resolve(directory ?? ".");
      if (!fs.existsSync(path.join(dir, "tsconfig.json"))) {
        throw new Error(t.plugin.buildNoTsconfig(dir));
      }
      const script = penguinKitScript();
      if (script === null) throw new Error(t.plugin.buildNoGenerator());
      if (!runPenguinKitBuild(script, dir)) throw new Error(t.plugin.buildFailed(dir));
      // Read back as every reader will: a table that will not read, or a library package the
      // library would refuse, fails here rather than at the upload.
      let items: string[];
      try {
        readPackageJson(dir);
        readPluginTable(dir);
        items = carriedItems(t, dir);
      } catch (err) {
        throw new Error(
          t.plugin.buildRefused(dir, err instanceof Error ? err.message : String(err)),
        );
      }
      if (items.length === 0) throw new Error(t.plugin.buildCarriesNothing(dir));
      process.stdout.write(
        `${t.plugin.built(path.join(dir, IFACES_FILE))}\n${t.plugin.builtCarries(items)}\n`,
      );
    });

  plugin
    .command("list")
    .alias("ls")
    .description(t.plugin.listDesc)
    .option("--project-id <id>", t.common.projectId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (opts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const [listed, library] = await Promise.all([
        client.request<InstalledPluginsResponse>("GET", installedPath(projectId)),
        client.request<PluginLibraryResponse>("GET", "/api/plugins"),
      ]);
      // A linked package of content is listed once, as its link.
      const linkedNames = new Set(listed.plugins.filter((p) => p.linked).map((p) => p.specifier));
      const installed = library.groups
        .flatMap((g) => g.plugins)
        .filter((p) => p.source === "installed" && !linkedNames.has(p.package));
      if (opts.json === true) {
        process.stdout.write(
          `${JSON.stringify({ modules: listed.plugins, library: installed })}\n`,
        );
        return;
      }
      const rows = [
        ...listed.plugins.map((row) => [
          row.specifier,
          t.plugin.kindModules(),
          moduleState(t, row),
        ]),
        ...installed.map((p) => [p.package, t.plugin.kindLibrary(), `v${p.version}`]),
      ];
      if (rows.length === 0) {
        process.stdout.write(`${t.plugin.none()}\n`);
        return;
      }
      process.stdout.write(
        renderTable([t.plugin.colName(), t.plugin.colKind(), t.plugin.colState()], rows),
      );
    });

  plugin
    .command("install <specifier>")
    .description(t.plugin.installDesc)
    .option("--overwrite", t.plugin.overwriteOpt)
    .option("--project-id <id>", t.common.projectId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (specifier: string, opts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const dir = packageDirectory(specifier);
      const tarball = dir === null ? packageTarball(specifier) : null;
      const overwrite = opts.overwrite === true;
      // Ctrl-C cancels the install on the server and waits for its rollback (05 「中途取消」).
      const run = newRunId();
      const outcome = await cancellableInstall(client, t, projectId, run, async () =>
        dir !== null
          ? await uploadDirectory(client, t, projectId, dir, overwrite, run)
          : tarball !== null
            ? await withUnpackedTarball(t, tarball, (unpacked) =>
                uploadDirectory(client, t, projectId, unpacked, overwrite, run, tarball),
              )
            : {
                res: await client.request<InstalledPluginsResponse>(
                  "POST",
                  installedPath(projectId),
                  { specifier, run },
                ),
                mcpServers: [] as PluginMcpServer[],
              },
      );
      if (outcome === null) return;
      const { res, mcpServers } = outcome;
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      const done = res.installed;
      // A plugin the build ships installs without npm: the list is all that changed.
      if (done === undefined) {
        process.stdout.write(`${t.plugin.listedOnly(specifier, projectId)}\n`);
        return;
      }
      const lines = [
        done.unchanged === true
          ? t.plugin.unchanged(done.name, done.version)
          : t.plugin.installed(done.name, done.version),
      ];
      if (done.library) lines.push(t.plugin.libraryNext(done.name));
      for (const server of mcpServers) lines.push(mcpServerLine(t, server));
      if (done.modules && done.unchanged !== true) {
        lines.push(res.restartPending ? t.plugin.restartNext() : t.plugin.modulesLoaded(projectId));
      }
      process.stdout.write(`${lines.join("\n")}\n`);
    });

  plugin
    .command("link <directory>")
    .description(t.plugin.linkDesc)
    .option("--overwrite", t.plugin.linkOverwriteOpt)
    .option("--force", t.plugin.linkForceOpt)
    .option("--project-id <id>", t.common.projectId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (directory: string, opts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      // The directory is read here first, with the plugin library's own reader — the same
      // gate a directory install passes before anything is sent: a package that was never
      // built, or one the library would refuse, is reported and nothing is sent.
      const dir = path.resolve(directory);
      let built = false;
      try {
        built = readPluginTable(dir) !== null;
      } catch (err) {
        throw new Error(t.plugin.dirRefused(dir, err instanceof Error ? err.message : String(err)));
      }
      if (!built) throw new Error(t.plugin.dirNotBuilt(dir));
      // Any kind of plugin links: server modules, and a package of Skills, hooks, MCP servers or
      // workbenches alike, which joins the library from the directory as it is on disk.
      const parts = libraryParts(dir);
      const library = parts.skills || parts.hooks || parts.mcp || parts.workbenches;
      if (!library && !parts.modules) throw new Error(t.plugin.dirNotPlugin(dir));
      if (library) {
        try {
          readLibraryPackage(dir);
        } catch (err) {
          throw new Error(
            t.plugin.dirRefused(dir, err instanceof Error ? err.message : String(err)),
          );
        }
      }
      const res = await client.request<InstalledPluginsResponse>(
        "POST",
        `${installedPath(projectId)}/link`,
        {
          dir,
          ...(opts.overwrite === true ? { overwrite: true } : {}),
          ...(opts.force === true ? { force: true } : {}),
        },
      );
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      // The row of this link, by the name the server read: other links may be listed too.
      const name = res.installed?.name;
      const row = res.plugins.find((p) => p.linked === true && p.specifier === name);
      const lines = [t.plugin.linked(row?.linkPath ?? dir)];
      if (library) lines.push(t.plugin.libraryNext(name ?? readPackageJson(dir).manifest.name));
      process.stdout.write(`${lines.join("\n")}\n`);
    });

  plugin
    .command("remove <name>")
    .description(t.plugin.removeDesc)
    .option("--project-id <id>", t.common.projectId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (name: string, opts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const res = await client.request<InstalledPluginsResponse>(
        "DELETE",
        `${installedPath(projectId)}?specifier=${encodeURIComponent(name)}`,
      );
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      process.stdout.write(`${t.plugin.removed(name)}\n`);
    });
}

/** One reason an invalid registration was refused, rendered in the report's language. */
function reasonText(reason: InvalidReason, t: Messages): string {
  switch (reason.kind) {
    case "reserved":
      return t.pluginCheck.reasonReserved(reason.root);
    case "foreign-subtree":
      return t.pluginCheck.reasonForeign(reason.prefix, reason.owner);
    case "duplicate":
      return t.pluginCheck.reasonDuplicate();
    case "malformed":
      return t.pluginCheck.reasonMalformed(reason.detail);
  }
}

/** Every `SKILL.md` under `<dir>/skills`, recursively; absent directories read as none. */
function skillFiles(dir: string): string[] {
  const root = path.join(dir, "skills");
  const out: string[] = [];
  const walk = (current: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return; // absent or unreadable: no skills to scan here
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name === "SKILL.md") out.push(full);
    }
  };
  walk(root);
  return out.sort();
}

/** The command words a line hands `penguin`, or none when it names none. */
function commandWords(line: string): string[] {
  const words: string[] = [];
  let inCommand = false;
  for (const token of line.split(/\s+/)) {
    // Backticks, quotes and trailing punctuation ride next to the words in prose; strip
    // the leading/trailing run of them so `penguin a b` and (penguin a b) both read.
    const word = token.replace(/^[`('"]+|[`'").,;:!?]+$/g, "");
    if (word === "penguin") {
      words.length = 0; // start over at the invocation
      inCommand = true;
      continue;
    }
    if (!inCommand) continue; // before any `penguin`: not a command call
    if (word.startsWith("-")) continue; // an option: not a command word
    if (!/^[a-z][a-z0-9-]*$/.test(word)) break; // prose: the command words are over
    words.push(word);
  }
  return words;
}

/** One hit: the skill file (relative to its package) and the line number. */
export interface SkillHit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/**
 * Scans one skill file's lines for calls of the ambiguous keys. Pure over its inputs, so a
 * test drives it with text, a display path and the discovery's ambiguous list.
 */
export function scanSkillText(
  text: string,
  file: string,
  ambiguous: readonly string[],
): SkillHit[] {
  const hits: SkillHit[] = [];
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const words = commandWords(lines[index]!);
    if (words.length === 0 || words[0] === "exec" || words[0] === "help") continue;
    if (ambiguous.some((key) => keyMatches(key, words))) {
      hits.push({ file, line: index + 1, text: lines[index]!.trim() });
    }
  }
  return hits;
}

/** Adds contribution diagnostics to the existing plugin management command. */
function registerPluginCheck(plugin: Command, t: Messages, opts: { language: "en" | "zh" }): void {
  plugin
    .command("check")
    .description(t.pluginCheck.checkDesc)
    .action(async () => {
      const ctx = cliContext({ language: opts.language });
      const discovery = await discoverCliCommands({ root: ctx.root });
      let problems = 0;
      const section = (title: string): void => {
        if (problems === 0) process.stdout.write("\n");
        process.stdout.write(`${title}\n`);
        problems++;
      };

      if (discovery.ambiguous.length > 0) {
        section(t.pluginCheck.ambiguousSection);
        for (const key of discovery.ambiguous) {
          const pkgs: string[] = [];
          for (const cmd of discovery.commands) {
            if (cmd.entry.key === key && !pkgs.includes(cmd.pkg)) pkgs.push(cmd.pkg);
          }
          process.stdout.write(`${t.pluginCheck.ambiguousLine(key, pkgs)}\n`);
        }
      }

      if (discovery.invalid.length > 0) {
        section(t.pluginCheck.invalidSection);
        for (const reg of discovery.invalid) {
          process.stdout.write(
            `${t.pluginCheck.invalidLine(reg.pkg, reg.id, reg.key, reasonText(reg.reason, t))}\n`,
          );
        }
      }

      const skillHits: SkillHit[] = [];
      if (discovery.ambiguous.length > 0) {
        const scanned = new Set<string>();
        for (const { dir } of discovery.pluginPackages.values()) {
          if (scanned.has(dir)) continue; // two specifiers may resolve to one package
          scanned.add(dir);
          for (const file of skillFiles(dir)) {
            let text: string;
            try {
              text = fs.readFileSync(file, "utf8");
            } catch {
              continue; // unreadable: the review reads what it can
            }
            skillHits.push(...scanSkillText(text, path.relative(dir, file), discovery.ambiguous));
          }
        }
      }
      if (skillHits.length > 0) {
        section(t.pluginCheck.skillsSection);
        for (const hit of skillHits) {
          process.stdout.write(`${t.pluginCheck.skillLine(hit.file, hit.line)}\n`);
        }
      }

      if (discovery.faults.length > 0) {
        section(t.pluginCheck.faultsSection);
        for (const fault of discovery.faults) {
          process.stdout.write(`  ${fault}\n`);
        }
      }

      if (problems === 0) {
        process.stdout.write(`${t.pluginCheck.clean()}\n`);
        return;
      }
      process.exitCode = 1;
    });
}
