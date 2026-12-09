/**
 * `penguin plugin` — the plugins installed on the server: what the Plugins page's admin does,
 * for an Agent in a conversation or a script.
 *
 *   penguin plugin list [--project-id <id>] [--json] [--server <url>]
 *   penguin plugin install <specifier> [--overwrite] [--project-id <id>] [--json] [--server <url>]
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
 * the package on the server is replaced only with `--overwrite`. This is how an Agent installs a
 * package it built — a foreign plugin ported by the `plugin-porting` skill — since the server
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
 * plugin with its link mark and its on-disk state, exactly as it shows an installed one.
 *
 * `list` shows both: the server modules the Project lists, with their state on this server, and
 * the packages of Skills, hooks or MCP servers installed on the server.
 * Docs: /docs/cli § "penguin plugin".
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Command } from "commander";
import type { PluginMcpServer } from "@prismshadow/penguin-core";
import {
  libraryParts,
  readLibraryPackage,
  readPackageJson,
  readPluginTable,
  resolveMCPServer,
} from "@prismshadow/penguin-core";

import type {
  InstalledPlugin,
  InstalledPluginsResponse,
  PluginLibraryResponse,
  Messages,
} from "@prismshadow/penguin-server/cli";
import {
  ApiError,
  extractTarballToDirectory,
  resolveConnection,
  resolveProjectId,
  ServerClient,
  renderTable,
  TarballError,
  zipFolder,
} from "@prismshadow/penguin-server/cli";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";

const installedPath = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/plugins/installed`;

/**
 * The server's caps on an uploaded package (its services/plugin-archive.ts), checked before
 * anything is sent; never part of one: what an install resolves, a checkout's history, npm's own
 * configuration (the server refuses a zip carrying one).
 */
const PACKAGE_CAPS = {
  files: 2000,
  fileBytes: 5 * 1024 * 1024,
  totalBytes: 50 * 1024 * 1024,
  zipBytes: 14 * 1024 * 1024,
  leftOut: new Set(["node_modules", ".git", ".npmrc"]),
};

/** One listed server module's state on this server, in words. */
function moduleState(t: Messages, row: InstalledPlugin): string {
  if (row.here === false) return t.plugin.elsewhere();
  if (row.active) return t.plugin.active();
  if (row.error !== undefined) return t.plugin.failed(row.error);
  return t.plugin.pending();
}

/**
 * The local package directory `arg` names, or null when it names none (it is then a specifier for
 * the server): an existing directory holding a package.json — given as an absolute path, `./x`,
 * `../x`, `~/x`, or a bare name that happens to be such a directory here.
 */

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;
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

export function registerPluginCommand(plugin: Command, t: Messages): void {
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
      const installed = library.groups
        .flatMap((g) => g.plugins)
        .filter((p) => p.source === "installed");
      if (opts.json === true) {
        process.stdout.write(
          `${JSON.stringify({ modules: listed.plugins, library: installed })}\n`,
        );
        return;
      }
      const rows = [
        ...listed.plugins.map((row) => [
          row.specifier,
          row.linked === true ? t.plugin.kindLink() : t.plugin.kindModules(),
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
      const { res, mcpServers } =
        dir !== null
          ? await uploadDirectory(client, t, projectId, dir, overwrite)
          : tarball !== null
            ? await withUnpackedTarball(t, tarball, (unpacked) =>
                uploadDirectory(client, t, projectId, unpacked, overwrite, tarball),
              )
            : {
                res: await client.request<InstalledPluginsResponse>(
                  "POST",
                  installedPath(projectId),
                  { specifier },
                ),
                mcpServers: [],
              };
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
      if (!libraryParts(dir).modules) {
        throw new Error(t.plugin.dirNotPlugin(dir));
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
      const row = res.plugins.find((p) => p.linked === true);
      process.stdout.write(
        row === undefined ? t.plugin.linked(dir) : t.plugin.linked(row.linkPath ?? dir),
      );
      process.stdout.write("\n");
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

/** `penguin plugin`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.plugin",
        key: "plugin",
        summary: {
          en: "Manage the plugins installed on the server (admin)",
          zh: "管理服务端安装的插件（管理员）",
        },
      },
    ],
  },
})
export class PluginCommand {
  @Bind("cli.plugin") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerPluginCommand(node(command), ctx.messages);
      },
    };
  }
}
