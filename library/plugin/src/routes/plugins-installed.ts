/**
 * The plugins a PROJECT asks for, and which of them this process is actually running:
 *
 *   GET    /                      this Project's list, joined with what the process runs,
 *                                 plus which plugins the build ships (any member)
 *   POST   / { specifier,         npm-install the package if this server runs it and the build
 *            machineId?, run? }   does not ship it, add it to this Project's shared table — or
 *                                 to that machine's own table — and apply (admin). The specifier
 *                                 is a registry name, or an https link to a git repository or a
 *                                 tarball (plugin/source.ts), which installs here only
 *   POST   /archive               install an uploaded package — a zip, or a .tgz as npm packs
 *          { dataBase64,          it — on this server (admin); 409 plugin_exists when another
 *            overwrite?, run? }   version is installed, unless `overwrite`; the same version
 *                                 is left as it is, unless `overwrite` and neither copy carries
 *                                 server modules
 *   DELETE /runs/:run             cancel the install `run` names (admin; 05 「中途取消」): 202
 *                                 while it can still stop — it is rolled back and its own answer
 *                                 is 409 install_cancelled — 409 install_committing past its
 *                                 commit point, 404 install_not_found when none is under way
 *   PUT    / { plugins }          rewrite this Project's shared table, and apply (admin)
 *   DELETE /?specifier=…          drop it from every table of this Project — or, with
 *          [&machineId=…]         `machineId`, from that machine's own table — and apply (admin);
 *                                 the package leaves the disk once nothing lists it here
 *
 * WHAT A TABLE LISTS is server modules: a package of Skills, hooks or MCP servers alone is the
 * library's (core lists every package of the prefix that carries them), installed into Agents
 * rather than loaded, so installing one writes no table. And a package from a link or a zip is
 * listed in THIS machine's own table, never the shared one: another machine handed its name
 * would fetch whatever the registry has under that name.
 *
 * WHAT IS REFUSED after the fact: the prefix resolves before the shipped plugins, so a package
 * under the name of a module the build ships would replace it for every Project — a zip saying
 * so is refused before it installs, and a link or install that fails vetting (or tries to replace
 * an active module with a non-bootable package) is rolled back. Pure native/data backing packages
 * with a valid `package.json` are admitted to disk without entering `[plugins]`.
 *
 * WHERE THE LIST LIVES. In the Project's own config (the `[plugins]` table of `.project_config.toml`,
 * package name → requirement, Cargo's `[dependencies]` shape, plus a `[plugins.<machineId>]`
 * table for what one machine runs besides — PluginTables in core),
 * beside its models — because machines are lent to Projects, so a Project's list is what
 * says which machines a plugin has to reach (PRFC-0010). The data root's old `plugins.json`
 * is not read any more, deliberately without a migration: a deployment that had one starts
 * with no plugins until each Project asks again.
 *
 * WHAT ACTUALLY RUNS is the CLOSURE — the union over this root's Projects — because loading
 * is per process: there is one module tree. So a plugin any Project asks for is in the tree,
 * and what it contributes is visible to all of them. A row here is therefore "this Project
 * asked for it" joined with "the process has it", which are two different facts.
 *
 * APPLYING. A write asks the App to re-assemble itself (the platform's own `Reassembly`,
 * hmr/platform.ts): the new create() reads the closure and imports what it names — no
 * process restart, ptys and connections delivered across it exactly as a push delivers
 * them, and the Agent state with them (PRFC-0015): the bundle is the same, so its shape is
 * too, and running Tasks, pending approvals and queued follow-ups go on in every Project. What
 * the new App rebuilds is the scheduler and the messaging bridge. The edit itself travels with
 * the re-assembly (ReassemblyChange, services/plugin-tables.ts): written in its queue, so two
 * admins' edits of one file never interleave, and undone when the new tree fails to boot — the
 * previous App is restored on the previous list, and the answer is "did not take".
 *
 * CANCELLING (05 「安装从不卡住 › 中途取消」). An install names its run (`run`, minted by the page
 * or the CLI; the server mints one otherwise), and the stream says it in a `run` event: cancellable
 * at first, not once it passes its commit point. What it does to the prefix — the download, npm
 * and its scripts, the vetting — is a transaction (install-transaction.ts) under the prefix lock,
 * with the run's signal as the cancel of every child process and download it starts
 * (install-cancel.ts); cancelled or failed, the prefix is put back as it was. The listing and the
 * re-assembly come after the commit and are not cancellable. A dropped connection is no cancel.
 *
 * MODULES OF LIBRARY PLUGINS. A library plugin that also ships server modules is listed here by
 * an Agent install too, in this server's own table (services/plugin-modules.ts, PRFC-0031); the
 * view answers how each such module stands for the Project (`modules`).
 */
import { Hono } from "hono";
import fs from "node:fs/promises";
import path from "node:path";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type {
  InstalledPlugin,
  InstalledPluginsResponse,
  PluginInstallOutcome,
} from "@prismshadow/penguin-library-machine/contract";
import type { PluginModuleStatus, UnsatisfiedPlugin } from "../types.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { eventStream } from "@prismshadow/penguin-library-http/event-stream";
import {
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import {
  effectivePluginTable,
  libraryParts,
  PLUGIN_MACHINE_ID,
  type PluginRequirement,
  type PluginTables,
} from "@prismshadow/penguin-core";
import {
  bumpPluginReloadGeneration,
  discoverBuiltinPlugins,
  PACKAGE_NAME,
  loadPlugins,
  PLUGINS_FILE,
  pluginBases,
  readPluginClosure,
  readPluginDeclaration,
  resolvePluginPackage,
} from "../loader.js";
import type { ModuleActor, PluginPackages } from "../mechanisms.js";
import { pluginTableEdits } from "../plugin-tables.js";
import { isSystemAppModule } from "../system-app-modules.js";
import {
  ensurePrefix,
  installedPackageDir,
  linkedPackages,
  PluginInstallError,
  pluginsPrefix,
  readInstalledVersion,
  withPrefixLock,
  type InstalledPackage,
} from "../install.js";
import {
  findDevPluginSourceDir,
  listPluginRevisions,
  restorePluginRevision,
  snapshotPluginPackage,
  stageLocalPluginDirectory,
  type PluginRevision,
} from "../local-revisions.js";
import { type IndexChannel } from "../registry.js";
import { vetPluginDirectory } from "../vet.js";
import { parsePluginSource, type PluginSource } from "../source.js";
import { parsePluginArchive } from "../plugin-archive.js";
import { integrityOf, offlineArchiveFor, type OfflineArchive } from "../offline-archives.js";
import { Access, ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { ReassemblyChange } from "../ports.js";
import { withInstallSignal } from "../install-cancel.js";
import {
  cancelRun,
  commitRun,
  endRun,
  RUN_ID,
  runTaken,
  startRun,
  type InstallRun,
} from "../install-runs.js";
import { beginInstallTransaction } from "../install-transaction.js";
import type { RestoreReport } from "../prefix-snapshot.js";

/** How a server-side download reports bytes received and the total when known. */
export type InstallProgress = (received: number, total: number | null) => void;

/** Where an install is getting the package from, as the install stream's `stage` events say. */
export type InstallSource = "registry" | "link" | "channel" | "offline";

/**
 * A step of an install, as the stream reports it (05 「安装从不卡住」): asking the registry about a
 * name before it installs, a source being tried, the App re-assembling.
 */
export type InstallStage =
  { stage: "checking" } | { stage: "installing"; source: InstallSource } | { stage: "loading" };

/**
 * A failure of `installNamedOrChanneled`: npm's words, then what the fallback said, as one message
 * (what the CLI prints), keeping why npm failed, which registry it named, npm's words alone and the
 * fallback's alone (what the route leads with).
 */
function failureLike(
  err: PluginInstallError,
  fallback: string,
  worthSaying = true,
): PluginInstallError {
  const out = new PluginInstallError(`${err.message}. ${fallback}`);
  if (err.reason !== undefined) out.reason = err.reason;
  if (err.registry !== undefined) out.registry = err.registry;
  out.npmSaid = err.message;
  if (worthSaying) out.fallback = fallback;
  // An install made without npm said it in its own words; what is added keeps them its own.
  if (err.withoutNpm === true) out.withoutNpm = true;
  return out;
}

/**
 * Installs by name or link, npm first. A name is asked about first (`check`, a short `npm view`):
 * a registry that does not answer, or does not have the name, fails that within seconds, and the
 * install itself — whose window is long, since tarballs may legitimately be slow — never starts.
 * Its failure takes the same way on as the install's would; any other answer leaves the install
 * to run and to report in its own words. A name npm cannot serve can still come from two places,
 * in this order:
 *
 * - The OFFLINE ARCHIVE the build carries for it (plugin/offline-archives.ts) — when npm answered
 *   that the package or version is not on the registry ("unavailable"), could not reach the
 *   registry ("unreachable"), or is not on this machine at all ("missing"). Its bytes are checked
 *   against the sha512 recorded beside them before anything installs.
 * - The published index's github release channel for the version asked for — only when npm
 *   answered "unavailable": a channel is not the answer to a registry that refused, a dependency
 *   that will not resolve or a script that died. Its asset is fetched, sha512-verified and
 *   installed (installPluginChannel); a channel listed without an integrity is a refusal with the
 *   reason, and an entry with no channel leaves npm's failure as the answer, naming that the
 *   index had nothing to fall through to either.
 *
 * Everything surfaces as a PluginInstallError that keeps npm's reason, which the route renders as
 * a specific refusal. `onProgress` reports registry or release tarballs the server fetches
 * itself. `onStage` hears each source as it is tried.
 */
export async function installNamedOrChanneled(
  root: string,
  source: PluginSource,
  io: {
    install: PluginPackages["install"];
    channelOf?: (
      name: string,
      version?: string,
    ) => Promise<{ channel: IndexChannel | null; fault: string | null }>;
    installChannel: PluginPackages["installChannel"];
    onProgress?: InstallProgress;
    /** The offline archive an install of the name may come from, or null. */
    offline?: (name: string, version?: string) => OfflineArchive | null;
    installTarball?: (root: string, file: string, name: string) => Promise<InstalledPackage>;
    onStage?: (stage: InstallStage) => void;
    /** Asks the registry about a name before it installs; absent = no pre-check. */
    check?: (root: string, spec: string) => Promise<string | void>;
  },
): Promise<InstalledPackage> {
  try {
    let registry: string | undefined;
    if (source.kind === "name" && io.check !== undefined) {
      io.onStage?.({ stage: "checking" });
      try {
        registry = (await io.check(root, source.spec)) ?? undefined;
      } catch (err) {
        // Not published, not reached or no npm at all: the install could only say the same, and
        // about a registry that does not answer only after its own long window. Any other answer
        // (a refusal, an auth failure) is the install's to report in its own words.
        const other = err instanceof PluginInstallError && (err.reason ?? "other") === "other";
        if (!other) throw err;
      }
    }
    io.onStage?.({ stage: "installing", source: source.kind === "name" ? "registry" : "link" });
    return await io.install(root, source.spec, registry, { onProgress: io.onProgress });
  } catch (err) {
    if (!(err instanceof PluginInstallError) || source.kind !== "name") throw err;
    const archive =
      err.reason === "unavailable" || err.reason === "unreachable" || err.reason === "missing"
        ? (io.offline?.(source.name, source.version) ?? null)
        : null;
    if (archive !== null && io.installTarball !== undefined) {
      io.onStage?.({ stage: "installing", source: "offline" });
      const { file, integrity } = await archive.tarball();
      if ((await integrityOf(file)) !== integrity) {
        throw failureLike(
          err,
          `The offline archive of ${archive.name} ${archive.version} does not match the sha512 recorded with it, so it was not used.`,
        );
      }
      try {
        return await io.installTarball(root, file, archive.name);
      } catch (offlineErr) {
        if (offlineErr instanceof PluginInstallError) {
          throw failureLike(err, `Its offline archive: ${offlineErr.message}`);
        }
        throw offlineErr;
      }
    }
    if (err.reason !== "unavailable") throw err;
    const resolved = (await io.channelOf?.(source.name, source.version)) ?? {
      channel: null,
      fault: null,
    };
    if (resolved.fault !== null) {
      throw failureLike(err, resolved.fault);
    }
    if (resolved.channel === null) {
      throw failureLike(
        err,
        `The published plugin index lists no installable github channel for ${source.name} either.`,
        false,
      );
    }
    io.onStage?.({ stage: "installing", source: "channel" });
    try {
      return await io.installChannel(root, resolved.channel, { onProgress: io.onProgress });
    } catch (channelErr) {
      if (channelErr instanceof PluginInstallError) {
        throw failureLike(err, `Its index channel: ${channelErr.message}`);
      }
      throw channelErr;
    }
  }
}

export interface InstalledPluginsDeps {
  root: string;
  /** This server's own machine id: the `[plugins.<machineId>]` table that is its own. */
  machineId: string;
  /** The current version's assets, where the builtin plugins a push carried live. */
  assetsDir: () => string | null;
  /** What the process's plugin host holds, by specifier, and what it could not load, with why. */
  running: () => {
    loaded: ReadonlySet<string>;
    skipped: ReadonlyMap<string, string>;
    /** Loaded plugins the running build cannot fully run, by specifier. */
    unsatisfied: ReadonlyMap<string, UnsatisfiedPlugin>;
  };
  projectConfig: ProjectConfigStore;
  access: Access;
  /**
   * Writes the change and re-assembles the App on it. Answers whether the running tree is
   * the new one; false when its boot failed (the change is then undone and the previous
   * App restored) or when the runtime cannot re-assemble at all (the change stays written,
   * for the restart that will read it).
   */
  apply: (change: ReassemblyChange) => Promise<boolean>;
  /** How packages reach and leave this server's prefix: npm, unless a test stands in. */
  packages: PluginPackages;
  /**
   * What the published index lists as a name's github release channel for a requested
   * version, consulted only after npm has answered that the name (or its requested version)
   * is not on the registry (indexChannelLookup); absent = no published index is configured,
   * so npm's failure is the whole answer.
   */
  channelOf?: (
    name: string,
    version?: string,
  ) => Promise<{ channel: IndexChannel | null; fault: string | null }>;
  /**
   * How a verified channel's bytes install, with the download's progress on its way in;
   * absent, the packages node installs them (with npm, or without it where there is none).
   */
  installChannel?: (
    root: string,
    channel: IndexChannel,
    opts?: { onProgress?: InstallProgress },
  ) => Promise<InstalledPackage>;
  /**
   * Hands this Project's list to the machines it uses, strict parity. Not awaited: the
   * person editing is not the one who should wait for a set of ssh tunnels — the same rule
   * the model config changes under.
   */
  syncFleet: (projectId: string) => void;
  /**
   * Links a local package directory into the prefix (`penguin plugin link`); absent in tests
   * that stand in `packages` and do not exercise links. npm's own link: `npm install <dir>`
   * records a `file:` dependency and puts the symlink in node_modules, so the link and its
   * record are npm's to keep in step. Whether the name may replace a package the build ships
   * is the route's call — the link itself only sees npm's rules.
   */
  link?: (dir: string, overwrite: boolean) => Promise<InstalledPackage>;
  /**
   * How each library plugin that ships server modules stands on this server for the Project, as
   * the viewer sees it (PRFC-0031); absent in tests that build these routes alone.
   */
  modules?: (projectId: string, viewer: ModuleActor) => Promise<PluginModuleStatus[]>;
  /**
   * The offline archives the build carries (plugin/offline-archives.ts), read per install: a
   * name npm cannot serve installs from one of them; absent = none.
   */
  offline?: () => readonly OfflineArchive[];
  /** The registry npm installs from, for the refusal's words; null = npm's own configuration. */
  registry?: () => string | null;
}

/**
 * A stage of an install as one line of its log (the stream's `log` event): which registry is asked,
 * and which source is tried — the offline archive and the release channel only after npm could not
 * serve the name, which is why they are tried at all.
 */
export function stageLine(
  source: PluginSource,
  stage: InstallStage,
  registry: string | null,
): string {
  const asked = source.spec;
  const where = registry !== null ? ` (${registry})` : "";
  if (stage.stage === "checking") return `Asking the npm registry${where} about ${asked}.`;
  if (stage.stage === "loading") return "Starting it on this server.";
  switch (stage.source) {
    case "registry":
      return `Installing ${asked} from the npm registry${where}.`;
    case "link":
      return `Installing ${asked} from its link.`;
    case "offline":
      return `The registry could not serve ${asked}: installing the offline archive this build carries.`;
    case "channel":
      return `The registry could not serve ${asked}: downloading its release from the published plugin index.`;
  }
}

/**
 * What putting the prefix back undid, as lines of the install's log (05 「中途取消」): the packages
 * the install had added and are gone again, the ones it had replaced and are back, and the rest.
 * A cancel says so even when nothing had reached the prefix yet; a failure says nothing then.
 */
export function undoneLines(report: RestoreReport, cancelled: boolean): string[] {
  const lines: string[] = [];
  if (report.removed.length > 0) {
    lines.push(`Removed ${report.removed.join(", ")} from the plugin library again.`);
  }
  if (report.restored.length > 0) {
    lines.push(`Put ${report.restored.join(", ")} back as it was before the install.`);
  }
  if (report.other > 0) {
    lines.push(
      `Put back ${report.other} other ${report.other === 1 ? "entry" : "entries"} of the plugin library (archives, manifests, staged downloads).`,
    );
  }
  if (lines.length === 0 && cancelled) lines.push("Nothing had reached the plugin library yet.");
  return lines;
}

/** How long an install stream may stay silent before it sends a `ping` (the 40 s idle cut needs two missed). */
const INSTALL_BEAT_MS = 20_000;
/**
 * How long an install's answer waits for the App to re-assemble on what it listed. A module whose
 * start runs longer — a first-run download it awaited, which a module must not do — does not hold
 * the answer: the install says the module is still starting, and the swap finishes on its own.
 */
const LOAD_WAIT_MS = 60_000;

/** A registry address as a refusal names it: its host, or the address itself when it will not parse. */
function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

/**
 * The host a link install fetches from, as a refusal names it: github.com for npm's `github:`
 * shorthand, else the link's own host (a `git+` prefix dropped). parsePluginSource admitted the
 * link, so it parses; the link itself stands in if it ever does not.
 */
function linkHost(link: string): string {
  if (link.startsWith("github:")) return "github.com";
  return hostOf(link.startsWith("git+") ? link.slice("git+".length) : link);
}

export function installedPluginRoutes(deps: InstalledPluginsDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const scope = (c: {
    req: { param(n: string): string | undefined };
    var: AppEnv["Variables"];
  }) => {
    const projectId = requireValidId(c as never, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    return projectId;
  };

  // Reading and editing the Project's tables, shared with the plugin-modules service. A module
  // behind a system app is judged by the build this server runs at the moment of the edit.
  const { tablesOf, edit, list } = pluginTableEdits({
    ...deps,
    isLocked: (pkg) => isSystemAppModule(pkg, pluginBases(deps.root, deps.assetsDir())),
  });

  const view = async (
    projectId: string,
    viewer: ModuleActor,
  ): Promise<InstalledPluginsResponse> => {
    const tables = await tablesOf(projectId);
    const here = effectivePluginTable(tables, deps.machineId);
    // Every name any table lists, shared ones first, then the names linked into the prefix:
    // the page shows where each one runs. A linked name no table lists is the author's row
    // before any Project asked for it — present with its disk truth, not active.
    const names = [
      ...new Set([
        ...Object.keys(tables.all),
        ...Object.values(tables.machines).flatMap((t) => Object.keys(t)),
      ]),
    ];
    // npm link's own records: the prefix manifest's `file:` dependencies naming a directory
    // whose node_modules entry exists (linkedPackages: a `file:` naming a tarball is an
    // uploaded zip's install, not a link; a dangling link stays in the table so its row
    // reports its fault).
    const links = await linkedPackages(pluginsPrefix(deps.root));
    for (const [name] of links) {
      if (!names.includes(name)) names.push(name);
    }
    const linkTable = links;
    const { loaded, skipped, unsatisfied } = deps.running();
    const bases = pluginBases(deps.root, deps.assetsDir());
    // `builtin` on a row is where the package CAME FROM, a tag, not a second way of being
    // asked for. What the package declares is read from its files; whether the process holds
    // it, and why not, is the host's — a load that failed says so, rather than passing as a
    // restart that would not help. A plugin listed only for other machines is not on this
    // one by design, so its missing files are not an error here.
    const plugins: InstalledPlugin[] = [];
    for (const specifier of names) {
      const where = {
        everywhere: specifier in tables.all,
        machines: Object.entries(tables.machines)
          .filter(([, t]) => specifier in t)
          .map(([id]) => id),
        here: specifier in here,
      };
      const declared = await readPluginDeclaration(specifier, bases);
      const link = linkTable.has(specifier)
        ? { linked: true as const, linkPath: linkTable.get(specifier)! }
        : {};
      if ("error" in declared) {
        // A link to a package of content alone (Skills, hooks, MCP servers, workbenches) has no
        // entry to boot: the library reads it from the directory, so a missing entry is no fault.
        const content =
          linkTable.has(specifier) &&
          !where.here &&
          ((kinds) => kinds.library && !kinds.modules)(kindsOf(specifier));
        plugins.push({
          specifier,
          active: false,
          builtin: false,
          modules: [],
          replaces: [],
          ...link,
          // A link's row exists because the link exists, not because a Project asked: the
          // fault IS its disk truth, and the page reads it wherever the row shows.
          ...((where.here || linkTable.has(specifier)) && !content
            ? { error: declared.error }
            : {}),
          ...where,
        });
        continue;
      }
      // Loaded, yet this build cannot fully run it (plugin/unsatisfied.ts): left out of the
      // tree, or in it minus the contributions this build has no slot for.
      const unmet = where.here ? unsatisfied.get(specifier) : undefined;
      const active = where.here && loaded.has(specifier) && unmet?.disabled !== true;
      const failure = where.here ? skipped.get(specifier) : undefined;
      plugins.push({
        specifier,
        active,
        builtin: declared.builtin,
        modules: declared.modules,
        replaces: declared.replaces,
        ...link,
        ...(!active && failure !== undefined ? { error: failure } : {}),
        ...(unmet !== undefined
          ? { unsatisfied: { disabled: unmet.disabled, reason: unmet.reason } }
          : {}),
        ...where,
      });
    }
    return {
      plugins,
      // What the build ships, asked for or not: the catalogue marks these rows "built in",
      // and asking for one is a list edit rather than a download.
      shipped: await discoverBuiltinPlugins(bases),
      file: PLUGINS_FILE,
      machineId: deps.machineId,
      // A plugin this server is asked to run that neither runs nor failed is waiting for a
      // runtime that can re-assemble the App — otherwise applying already loaded it. One
      // this build cannot run is not waiting: a restart boots the same build.
      restartPending: plugins.some(
        (p) => p.here && !p.active && p.error === undefined && p.unsatisfied === undefined,
      ),
      ...(deps.modules !== undefined ? { modules: await deps.modules(projectId, viewer) } : {}),
    };
  };

  /** Who is looking, as the module statuses need it (whether a standing request is theirs). */
  const viewerOf = (c: { var: AppEnv["Variables"] }): ModuleActor => ({
    userId: c.var.user.userId,
    isAdmin: c.var.user.isAdmin,
  });

  app.get("/", async (c) => c.json(await view(scope(c), viewerOf(c))));

  const requireAdmin = (c: { var: AppEnv["Variables"] }) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
    }
  };

  /** A package name, as a table lists it — never a version, a path or a link. */
  const nameOf = (value: unknown): string => {
    const s = typeof value === "string" ? value.trim() : "";
    if (!PACKAGE_NAME.test(s)) {
      throw new HttpError(400, "bad_request", "specifier must be an npm package name.");
    }
    return s;
  };

  /** What POST may install: a registry name, an https link, or a local directory to link. */
  const sourceOf = (value: unknown): PluginSource => {
    try {
      return parsePluginSource(value);
    } catch (err) {
      throw new HttpError(400, "bad_request", err instanceof Error ? err.message : String(err));
    }
  };

  /** A body asking for a directory link: `linkPluginDirectory`'s overwrite, off unless asked. */
  const linkOptions = (
    body: Record<string, unknown>,
  ): { dir: string; overwrite: boolean; force: boolean } => {
    const dir = typeof body.dir === "string" ? body.dir.trim() : "";
    if (dir === "" || !path.isAbsolute(dir)) {
      throw new HttpError(
        400,
        "bad_request",
        "link needs the absolute path of a local package directory.",
      );
    }
    return { dir, overwrite: body.overwrite === true, force: body.force === true };
  };

  /** What the installer said: npm's words as npm's, an install made without npm in its own. */
  const installerSaid = (err: PluginInstallError) =>
    err.withoutNpm === true ? err.message : `npm: ${err.message}`;

  /**
   * npm's failure, as the answer: what it said, never a 500 — and, when npm could not serve the
   * name at all, said plainly first (05 「安装从不卡住」): not published yet (404 / ETARGET), or a
   * registry that did not answer, each with its own code, so the page can offer the next step. A
   * link that could not be fetched names the link's host, never the registry: npm was not asked
   * about a name, it was sent to the address the link gives.
   */
  const viaNpm = async (
    run: () => Promise<InstalledPackage>,
    asked?: PluginSource,
  ): Promise<InstalledPackage> => {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof PluginInstallError)) throw err;
      const registry = err.registry ?? deps.registry?.() ?? null;
      const where = registry !== null ? hostOf(registry) : "the npm registry";
      // The cause first, in one sentence the page can show under the card; npm's own words ride
      // along as a detail, and a fallback's only when it has something to say.
      const then = err.fallback !== undefined ? ` ${err.fallback}` : "";
      const npm = { npm: err.npmSaid ?? err.message };
      if (err.reason === "unavailable" && asked?.kind === "name") {
        const what = asked.version !== undefined ? `${asked.name}@${asked.version}` : asked.name;
        throw new HttpError(
          400,
          "plugin_not_published",
          `${what} is not published on ${where} yet.${then}`,
          undefined,
          npm,
        );
      }
      if (err.reason === "unreachable") {
        throw new HttpError(
          400,
          "plugin_source_unreachable",
          asked?.kind === "link"
            ? `${linkHost(asked.spec)} could not be reached for the link ${asked.spec}.${then}`
            : `${where} did not answer.${then}`,
          undefined,
          npm,
        );
      }
      throw new HttpError(400, "plugin_install_failed", installerSaid(err));
    }
  };

  /**
   * Installs made without npm (the marker their result carried, taken off before the answer
   * shows it): no script of theirs ran, so a refusal of one does not say it did.
   */
  const scriptless = new WeakSet<InstalledPackage>();

  /**
   * The route's install of a specifier: a name's pre-check and npm first, then the offline archive
   * the build carries, then the published index's channel (installNamedOrChanneled). `onStage`
   * hears the pre-check and each source tried.
   */
  const installSpecifier = async (
    source: PluginSource,
    onProgress?: InstallProgress,
    onStage?: (stage: InstallStage) => void,
  ): Promise<InstalledPackage> => {
    const archives = deps.offline?.() ?? [];
    const { withoutNpm, ...installed } = await viaNpm(
      () =>
        installNamedOrChanneled(deps.root, source, {
          check: (root, spec) => deps.packages.check(root, spec),
          install: (root, spec, registry, opts) =>
            deps.packages.install(root, spec, registry, opts),
          channelOf: deps.channelOf,
          installChannel: (root, channel, opts) =>
            deps.installChannel !== undefined
              ? deps.installChannel(root, channel, opts)
              : deps.packages.installChannel(root, channel, opts),
          onProgress,
          offline: (name, version) => offlineArchiveFor(archives, name, version),
          installTarball: (root, file, name) => deps.packages.installTarball(root, file, name),
          ...(onStage !== undefined ? { onStage } : {}),
        }),
      source,
    );
    if (withoutNpm === true) scriptless.add(installed);
    return installed;
  };

  /** What a package in this server's prefix is, by its table (core plugin/kinds.ts): a library plugin (Skills, hooks, MCP servers or workbenches), server modules, or both. */
  const kindsOf = (name: string): { library: boolean; modules: boolean } => {
    const parts = libraryParts(installedPackageDir(pluginsPrefix(deps.root), name));
    return {
      library: parts.skills || parts.hooks || parts.mcp || parts.workbenches,
      modules: parts.modules,
    };
  };

  /** The machine a verb is scoped to — its own table — or null for the shared table. */
  const machineOf = (value: unknown): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || !PLUGIN_MACHINE_ID.test(value)) {
      throw new HttpError(400, "bad_request", "machineId must be a machine's own id.");
    }
    return value;
  };

  /**
   * A name a list REWRITE adds must already be on this machine — shipped with the build or
   * installed under the data root by POST, which is the verb that runs npm. Otherwise PUT
   * would be the way to list a package that is not on disk, exactly the state these routes
   * exist to avoid.
   */
  const requireOnMachine = async (names: readonly string[]) => {
    if (names.length === 0) return;
    const bases = pluginBases(deps.root, deps.assetsDir());
    for (const name of names) {
      const resolved = resolvePluginPackage(name, bases);
      if (resolved === null) {
        throw new HttpError(
          400,
          "plugin_not_installed",
          `'${name}' is not installed on this machine; install it with POST first.`,
        );
      }
      const vetted = vetPluginDirectory(resolved.dir);
      if (!vetted.ok) {
        throw new HttpError(
          400,
          "not_a_plugin",
          `'${name}' is not a valid PenguinHarness plugin: ${vetted.reason}.`,
        );
      }
    }
  };

  /** The names of the server modules this build ships: a package under one of them would shadow it. */
  const shippedNames = () => discoverBuiltinPlugins(pluginBases(deps.root, deps.assetsDir()));

  /**
   * Resolves package names actively referenced by any Project's closure on this machine,
   * including BOTH bare package specifiers AND absolute closure paths under
   * `<prefix>/node_modules/<pkg>`. When `modulesOnly` is true, filters to entries that the
   * loader's own `readPluginDeclaration` recognizes as shipping bootable modules.
   */
  const readActivePackageNames = async (modulesOnly = false): Promise<Set<string>> => {
    const active = new Set<string>();
    const closure = await readPluginClosure(deps.root, deps.machineId);
    const prefixNm = path.resolve(pluginsPrefix(deps.root), "node_modules");
    const prefixNmReal = await fs.realpath(prefixNm).catch(() => prefixNm);
    const bases = modulesOnly ? pluginBases(deps.root, deps.assetsDir()) : [];
    const packageNameFromUnder = (baseDir: string, targetPath: string): string | null => {
      const rel = path.relative(baseDir, targetPath);
      if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return null;
      const parts = rel.split(path.sep).filter(Boolean);
      if (parts.length === 0) return null;
      if (parts[0]!.startsWith("@")) {
        return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
      }
      return parts[0]!;
    };
    for (const entry of closure) {
      if (!path.isAbsolute(entry)) {
        if (modulesOnly) {
          const decl = await readPluginDeclaration(entry, bases);
          if ("error" in decl || decl.modules.length + decl.replaces.length === 0) continue;
        }
        active.add(entry);
        continue;
      }
      if (modulesOnly) {
        const exists = await fs.stat(entry).then(
          (s) => s.isFile(),
          () => false,
        );
        if (!exists) continue;
      }
      const lexicalPkg = packageNameFromUnder(prefixNm, path.resolve(entry));
      if (lexicalPkg !== null) active.add(lexicalPkg);
      const realEntry = await fs.realpath(entry).catch(() => null);
      if (realEntry !== null) {
        const canonicalPkg = packageNameFromUnder(prefixNmReal, realEntry);
        if (canonicalPkg !== null) active.add(canonicalPkg);
      }
    }
    return active;
  };
  const readActiveModulePackageNames = () => readActivePackageNames(true);

  /**
   * Takes back a package an install just put in the prefix and refuses the install: one under
   * the name of a shipped module (409 `plugin_shipped`), one downgrading an active module
   * (409 `plugin_in_use`), or one that is no plugin (400 `not_a_plugin`).
   */
  const refuseInstalled = async (
    installed: InstalledPackage,
    status: 400 | 409,
    code: string,
    why: string,
  ): Promise<never> => {
    const ran = !scriptless.has(installed);
    let undone = ran
      ? `It was removed again, but its install scripts had already run on the server.`
      : `It was removed again.`;
    try {
      await deps.packages.remove(deps.root, installed.name);
    } catch (err) {
      const failed = `removing it failed (${err instanceof Error ? err.message : String(err)}): remove it from ${pluginsPrefix(deps.root)} by hand.`;
      undone = ran
        ? `Its install scripts had already run on the server, and ${failed}`
        : `It is in the prefix, and ${failed}`;
    }
    throw new HttpError(status, code, `${why} ${undone}`);
  };

  /** What an install put in the prefix, checked before anything lists it (see the header). */
  const vetInstalled = async (
    installed: InstalledPackage,
    activeBefore: ReadonlySet<string> = new Set(),
  ) => {
    if ((await shippedNames()).includes(installed.name)) {
      return refuseInstalled(
        installed,
        409,
        "plugin_shipped",
        `${installed.name} ships with this server: a package under its name would replace it for every Project.`,
      );
    }
    const vetted = vetPluginDirectory(
      installedPackageDir(pluginsPrefix(deps.root), installed.name),
    );
    if (!vetted.ok) {
      return refuseInstalled(
        installed,
        400,
        "not_a_plugin",
        `${installed.name} is not a valid PenguinHarness plugin: ${vetted.reason}.`,
      );
    }
    if (!vetted.modules && activeBefore.has(installed.name)) {
      return refuseInstalled(
        installed,
        409,
        "plugin_in_use",
        `Plugin ${installed.name} is active in [plugins] and cannot be replaced by a package without bootable server modules.`,
      );
    }
    return { library: vetted.library, modules: vetted.modules };
  };

  /** The answer to an install: the Project's list, and what landed on this server. */
  const answer = async (
    projectId: string,
    viewer: ModuleActor,
    installed: InstalledPackage | null,
    extra: Partial<PluginInstallOutcome> = {},
  ): Promise<InstalledPluginsResponse> => ({
    ...(await view(projectId, viewer)),
    ...(installed !== null
      ? { installed: { ...installed, ...kindsOf(installed.name), ...extra } }
      : {}),
  });

  /** The run a request names, checked; undefined when it names none (the server mints one). */
  const runIdOf = (value: unknown): string | undefined => {
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value !== "string" || !RUN_ID.test(value)) {
      throw new HttpError(400, "bad_request", "run must be 8 to 64 letters, digits, '-' or '_'.");
    }
    if (runTaken(value)) {
      throw new HttpError(
        409,
        "install_run_taken",
        `An install named ${value} is already under way.`,
      );
    }
    return value;
  };

  /**
   * The part of an install that changes the prefix, as a transaction (install-transaction.ts):
   * under the prefix lock, from a snapshot to the commit, with the run's signal as the cancel of
   * everything `work` starts. Cancelled or failed before the commit, the prefix is put back as it
   * was and the log says what that undid; a cancel then answers 409 install_cancelled.
   * `onCommit` hears the commit point, after which the run no longer stops.
   */
  const transact = async <T>(
    run: InstallRun,
    log: (line: string) => void,
    work: () => Promise<T>,
    onCommit?: () => void,
  ): Promise<T> =>
    withPrefixLock(pluginsPrefix(deps.root), async () => {
      const tx = await beginInstallTransaction(deps.root, run.id);
      try {
        const value = await withInstallSignal(run.signal, work);
        commitRun(run);
        onCommit?.();
        await tx.commit();
        return value;
      } catch (err) {
        const cancelled = run.signal.aborted;
        if (cancelled) log("Cancelled: stopped the install and every process it had started.");
        let report: RestoreReport;
        try {
          report = await tx.rollback();
        } catch (rollbackErr) {
          const why = rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
          log(`Putting the plugin library back failed: ${why}`);
          console.warn(`[plugins] ${run.id}: putting the plugin prefix back failed: ${why}`);
          if (cancelled) {
            throw new HttpError(
              500,
              "install_rollback_failed",
              `The install was cancelled, but putting the plugin library back failed: ${why}`,
            );
          }
          throw err;
        }
        for (const line of undoneLines(report, cancelled)) log(line);
        if (cancelled) {
          throw new HttpError(
            409,
            "install_cancelled",
            "The install was cancelled; the plugin library is as it was before it.",
          );
        }
        throw err;
      }
    });

  /**
   * The install itself, answer and all — the verb both transports of POST run. Everything
   * that can refuse (the session, the body, npm, the vetting) refuses here, so a stream
   * answer carries exactly the errors the JSON one would have.
   */
  const performInstall = async (
    projectId: string,
    viewer: ModuleActor,
    source: PluginSource,
    machineId: string | null,
    run: InstallRun,
    report: {
      onProgress?: InstallProgress;
      onStage?: (stage: InstallStage) => void;
      /** One line of what the install is doing, in the server's words, for the page's log. */
      onLog?: (line: string) => void;
      /** Whether the run can still be cancelled: said at its start, and again at its commit. */
      onRun?: (cancellable: boolean) => void;
    } = {},
  ): Promise<InstalledPluginsResponse> => {
    const runsHere = machineId === null || machineId === deps.machineId;
    const log = (line: string) => report.onLog?.(line);
    /** The commit point: from here on the run finishes whatever is asked. */
    const committed = () => report.onRun?.(false);
    // Where the package came from: the last source the chain tried is the one that served it.
    let from: InstallSource | undefined;
    const onStage = (stage: InstallStage) => {
      if (stage.stage === "installing") from = stage.source;
      report.onStage?.(stage);
      if (report.onLog !== undefined) log(stageLine(source, stage, deps.registry?.() ?? null));
    };
    /** Says what landed in the library and what it carries. */
    const landed = (installed: InstalledPackage, kinds: { library: boolean; modules: boolean }) => {
      log(
        `Installed ${installed.name}${installed.version !== null ? ` ${installed.version}` : ""} into this server's plugin library.`,
      );
      log(
        kinds.library && kinds.modules
          ? "It carries content for Agents and server modules."
          : kinds.modules
            ? "It carries server modules only."
            : "It carries content for Agents; no server module to start.",
      );
    };
    /** The listing's re-assembly outlasted LOAD_WAIT_MS: the answer says the module is still starting. */
    let loading = false;
    /** Lists `name` — re-assembling the App when the tree changes, which the stream says first. */
    const listing = async (name: string, requirement: PluginRequirement, table: string | null) => {
      report.onStage?.({ stage: "loading" });
      log(
        table !== null && table !== deps.machineId
          ? `Listing ${name} for machine ${table}: that machine downloads it from its own sources when the list reaches it.`
          : `Listing ${name} for this Project and re-assembling the App to start its server modules.`,
      );
      const listed = list(projectId, name, requirement, table).then(() => "listed" as const);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const slow = new Promise<"slow">((resolve) => {
        timer = setTimeout(() => resolve("slow"), LOAD_WAIT_MS);
      });
      try {
        if ((await Promise.race([listed, slow])) === "slow") {
          loading = true;
          log(
            `The App is still re-assembling after ${Math.round(LOAD_WAIT_MS / 1000)} s; it carries on in the background.`,
          );
          // It finishes, or is undone, on its own; nobody is left to tell but the log.
          listed.catch((err: unknown) =>
            console.warn(
              `[plugins] ${name}: the re-assembly after its install failed: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
        } else log("The App re-assembled with it.");
      } finally {
        clearTimeout(timer);
      }
      deps.syncFleet(projectId);
    };
    const outcome = (): Partial<PluginInstallOutcome> => (from !== undefined ? { from } : {});
    const answered = async (installed: InstalledPackage | null) => ({
      ...(await answer(projectId, viewer, installed, outcome())),
      ...(loading ? { loading: true as const } : {}),
    });
    if (source.kind === "link") {
      // A link names no package another machine could fetch by name: it installs here, and is
      // listed for this machine alone.
      if (!runsHere) {
        throw new HttpError(
          400,
          "bad_request",
          "A link installs on this server only; install it on that machine from its own Plugins page.",
        );
      }
      report.onRun?.(true);
      const { installed, kinds: linked } = await transact(
        run,
        log,
        async () => {
          const activeBefore = await readActiveModulePackageNames();
          const installed = await installSpecifier(source, report.onProgress, onStage);
          return { installed, kinds: await vetInstalled(installed, activeBefore) };
        },
        committed,
      );
      landed(installed, linked);
      if (linked.modules) {
        await listing(installed.name, {}, deps.machineId);
      }
      return answered(installed);
    }
    // A plugin the build ships is already on the machine: asking for it is consent, not a
    // download. Everything else goes through npm — the package first, the list second, since
    // a listed plugin that is not on disk is exactly the state this route exists to avoid,
    // and npm failing must leave the deployment unchanged. A plugin asked of another machine
    // only is downloaded THERE, by that machine, when the list reaches it.
    const shipped = await shippedNames();
    const shouldInstall = runsHere && !shipped.includes(source.name);
    // Nothing to download (a shipped module, a machine that fetches it itself): the listing is
    // the whole install, and it is past the commit point from the start.
    report.onRun?.(shouldInstall);
    let installed: InstalledPackage | null = null;
    // A package of Skills, hooks or MCP servers alone is the library's from here on: no table
    // loads it.
    let kinds: { library: boolean; modules: boolean } | null = null;
    if (shouldInstall) {
      ({ installed, kinds } = await transact(
        run,
        log,
        async () => {
          const activeBefore = await readActiveModulePackageNames();
          const got = await installSpecifier(source, report.onProgress, onStage);
          return { installed: got, kinds: await vetInstalled(got, activeBefore) };
        },
        committed,
      ));
    } else {
      commitRun(run);
    }
    if (installed !== null && kinds !== null) landed(installed, kinds);
    else if (runsHere) log(`${source.name} ships with this build: nothing to download.`);
    if (kinds === null || kinds.modules) {
      // `pkg@1.2.3` installs that version, and the table records it as what this Project asks
      // of the package; the key is the bare name, which is what the loader resolves.
      await listing(
        source.name,
        source.version === undefined ? {} : { version: source.version },
        machineId,
      );
    }
    return answered(installed);
  };

  app.post("/", async (c) => {
    requireAdmin(c);
    const projectId = scope(c);
    const body = await readJson(c);
    const source = sourceOf(body.specifier);
    const machineId = machineOf(body.machineId);
    const runId = runIdOf(body.run);
    if (!(c.req.header("accept") ?? "").includes("text/event-stream")) {
      const run = startRun(projectId, runId);
      try {
        return c.json(await performInstall(projectId, viewerOf(c), source, machineId, run));
      } finally {
        endRun(run);
      }
    }
    // The same install, read as it arrives (05 「安装从不卡住」): `npm` at once, `stage` while a
    // name's registry is asked, as each source is tried and before the App re-assembles,
    // `download` while the server itself fetches a tarball (npm owns its own transfers),
    // `result` the finished list. A `ping` every INSTALL_BEAT_MS keeps a long install's stream
    // from reading as dead: the event-stream socket is cut after 40 s of silence (app.ts), and
    // the page would be told the install failed while it carried on. A failure that the JSON
    // answer would have carried as a status rides as an `error` event with that status, so the
    // page raises the same error either way.
    return eventStream(c, async (sink) => {
      sink.beat(INSTALL_BEAT_MS);
      const event = (name: string, data: unknown) =>
        void sink.send(name, null, JSON.stringify(data)).catch(() => undefined);
      // Registered before the first byte: a cancel that follows the `run` event always finds it.
      const run = startRun(projectId, runId);
      try {
        await sink.send("npm", null, "{}");
        const next = await performInstall(projectId, viewerOf(c), source, machineId, run, {
          onProgress: (received, total) => event("download", { received, total }),
          onStage: (stage) => event("stage", stage),
          onLog: (line) => event("log", { line }),
          // A page older than cancelling skips the event (05 「中途取消」 兼容).
          onRun: (cancellable) => event("run", { id: run.id, cancellable }),
        });
        await sink.send("result", null, JSON.stringify(next));
      } catch (err) {
        const [status, code, message] =
          err instanceof HttpError
            ? [err.status, err.code, err.message]
            : [500, "internal_error", err instanceof Error ? err.message : String(err)];
        await sink
          .send("error", null, JSON.stringify({ status, code, message }))
          .catch(() => undefined);
      } finally {
        endRun(run);
      }
    });
  });

  app.delete("/runs/:run", (c) => {
    requireAdmin(c);
    const projectId = scope(c);
    const id = c.req.param("run");
    const outcome = RUN_ID.test(id) ? cancelRun(projectId, id) : "missing";
    if (outcome === "missing") {
      throw new HttpError(
        404,
        "install_not_found",
        `No install ${id} is under way in this Project.`,
      );
    }
    if (outcome === "committing") {
      throw new HttpError(
        409,
        "install_committing",
        "The install is past the point where it can stop; it is finishing.",
      );
    }
    return c.json({ state: "cancelling" as const }, 202);
  });

  /**
   * Links a local package directory into the prefix (`penguin plugin link`, admin). The
   * directory is vetted exactly as an install vets what it put in the prefix — a shipped
   * name, or a package that is no plugin, refuses and takes the link back out. The linked
   * package is this server's own: not listed by any Project's table, it loads only when a
   * Project asks for the name, and a Project listing it after a link resolves the author's
   * directory on this machine alone (a link names no bytes another machine could fetch).
   */
  app.post("/link", async (c) => {
    requireAdmin(c);
    const projectId = scope(c);
    const body = await readJson(c);
    const { dir, overwrite, force } = linkOptions(body);
    const linkFn = deps.link;
    if (linkFn === undefined) {
      throw new HttpError(400, "bad_request", "linking is not available on this server.");
    }
    // Resolve and pre-vet the link target BEFORE touching the prefix so a rejected package
    // never destroys a working installation or probes outside the prefix.
    let resolvedDir: string;
    try {
      resolvedDir = await fs.realpath(dir);
    } catch {
      throw new HttpError(400, "not_a_plugin", "Link target directory does not exist.");
    }
    const preVetted = vetPluginDirectory(resolvedDir);
    if (!preVetted.ok) {
      throw new HttpError(
        400,
        "not_a_plugin",
        `Link target is not a valid PenguinHarness plugin: ${preVetted.reason}.`,
      );
    }
    const targetManifest = JSON.parse(
      await fs.readFile(path.join(resolvedDir, "package.json"), "utf8"),
    ) as { name?: unknown };
    // Validate the raw name without trimming so route validation matches `install.ts`'s raw read.
    const targetName = typeof targetManifest.name === "string" ? targetManifest.name : "";
    if (!PACKAGE_NAME.test(targetName)) {
      throw new HttpError(
        400,
        "not_a_plugin",
        `Link target package.json has an invalid npm package name: ${JSON.stringify(targetManifest.name)}.`,
      );
    }
    const activeBefore = await readActiveModulePackageNames();
    if ((await shippedNames()).includes(targetName) && force !== true) {
      throw new HttpError(
        409,
        "plugin_shipped",
        `${targetName} ships with this server: a package under its name would replace it for every Project. Pass force (penguin plugin link --force) to replace it anyway — the build's own copy returns when this link is removed.`,
      );
    }
    if (!preVetted.modules && activeBefore.has(targetName)) {
      throw new HttpError(
        409,
        "plugin_in_use",
        `Plugin ${targetName} is active in [plugins] and cannot be replaced by a package without bootable server modules.`,
      );
    }
    let linked: InstalledPackage;
    try {
      linked = await linkFn(resolvedDir, overwrite);
    } catch (err) {
      if (err instanceof PluginInstallError) {
        throw new HttpError(400, "plugin_link_refused", err.message);
      }
      throw err;
    }
    if (linked.name !== targetName) {
      await deps.packages.remove(deps.root, linked.name).catch(() => undefined);
      throw new HttpError(
        400,
        "not_a_plugin",
        `Link target changed identity during linking (${targetName} vs ${linked.name}).`,
      );
    }
    return c.json(await answer(projectId, viewerOf(c), { name: linked.name, version: null }), 201);
  });

  app.post("/archive", async (c) => {
    requireAdmin(c);
    const projectId = scope(c);
    const body = await readJson(c);
    const dataBase64 = requireString(body, "dataBase64", { minLen: 1, maxLen: 20 * 1024 * 1024 });
    const run = startRun(projectId, runIdOf(body.run));
    try {
      const [answered, status] = await importArchive(projectId, viewerOf(c), body, dataBase64, run);
      return c.json(answered, status);
    } finally {
      endRun(run);
    }
  });

  /** The zip route's install, under its run (05 「中途取消」): the answer and its status. */
  const importArchive = async (
    projectId: string,
    viewer: ModuleActor,
    body: Record<string, unknown>,
    dataBase64: string,
    run: InstallRun,
  ): Promise<[InstalledPluginsResponse, 200 | 201]> => {
    const archive = await parsePluginArchive(new Uint8Array(Buffer.from(dataBase64, "base64")));
    // The prefix resolves first: a zip under a shipped module's name would replace it.
    if ((await shippedNames()).includes(archive.name)) {
      throw new HttpError(
        409,
        "plugin_shipped",
        `${archive.name} ships with this server: a package under its name would replace it for every Project.`,
      );
    }
    const prefix = pluginsPrefix(deps.root);
    const current = await readInstalledVersion(prefix, archive.name);
    const occupiedOnDisk = await fs.lstat(installedPackageDir(prefix, archive.name)).then(
      () => true,
      () => false,
    );
    // The same version again is left as it is, unless the admin asks to overwrite a package of
    // content alone: an author editing a workbench re-uploads it without inventing a version.
    // Nothing loads such a package, so its files are simply replaced; a package with server
    // modules keeps the version as its identity and needs a new one.
    const sameAgain =
      current === archive.version &&
      body.overwrite === true &&
      !archive.modules &&
      !kindsOf(archive.name).modules;
    if (current === archive.version && !sameAgain) {
      return [
        await answer(
          projectId,
          viewer,
          { name: archive.name, version: current },
          { unchanged: true },
        ),
        200,
      ];
    }
    // Another copy is on this server (even if its version is unreadable): replacing it is the
    // admin's to confirm. The message tail is pinned by the route test.
    if ((current !== null || occupiedOnDisk) && body.overwrite !== true) {
      throw new HttpError(
        409,
        "plugin_exists",
        `Plugin ${archive.name} is installed at ${current ?? "unknown"}; the zip holds ${archive.version}.`,
      );
    }
    const activeBefore = await readActiveModulePackageNames();
    // Check active use independently of whether the existing package's version was readable.
    if (!archive.modules && activeBefore.has(archive.name)) {
      throw new HttpError(
        409,
        "plugin_in_use",
        `Plugin ${archive.name} is active in [plugins] and cannot be replaced by a package without bootable server modules.`,
      );
    }
    const { installed, kinds } = await transact(
      run,
      () => undefined,
      async () => {
        const got = await viaNpm(() =>
          deps.packages.installFiles(deps.root, Object.fromEntries(archive.files)),
        );
        return { installed: got, kinds: await vetInstalled(got, activeBefore) };
      },
    );
    // Uploaded, so this server's alone (see the header): listed for this machine only.
    if (archive.modules && kinds.modules) {
      await list(projectId, installed.name, {}, deps.machineId);
      deps.syncFleet(projectId);
    }
    return [await answer(projectId, viewer, installed), 201];
  };

  app.delete("/", async (c) => {
    requireAdmin(c);
    const projectId = scope(c);
    const specifier = nameOf(c.req.query("specifier"));
    const machineId = machineOf(c.req.query("machineId"));
    if ((await linkedPackages(pluginsPrefix(deps.root))).has(specifier)) {
      if (!(await readActivePackageNames()).has(specifier)) {
        await deps.packages.remove(deps.root, specifier);
      }
      deps.syncFleet(projectId);
      return c.json(await view(projectId, viewerOf(c)));
    }
    const without = (table: PluginTables["all"] | undefined) => {
      const kept = { ...table };
      delete kept[specifier];
      return kept;
    };
    await edit(projectId, (tables) =>
      machineId === null
        ? {
            all: without(tables.all),
            machines: Object.fromEntries(
              Object.entries(tables.machines).map(([id, t]) => [id, without(t)]),
            ),
          }
        : {
            ...tables,
            machines: { ...tables.machines, [machineId]: without(tables.machines[machineId]) },
          },
    );
    // The package goes too — but only once no Project asks THIS server for it (including
    // absolute closure paths pointing into `<prefix>/node_modules/<specifier>`).
    if (!(await readActivePackageNames()).has(specifier)) {
      try {
        await deps.packages.remove(deps.root, specifier);
      } catch (err) {
        if (err instanceof PluginInstallError) {
          throw new HttpError(500, "plugin_remove_failed", installerSaid(err));
        }
        throw err;
      }
    }
    deps.syncFleet(projectId);
    return c.json(await view(projectId, viewerOf(c)));
  });

  app.put("/", async (c) => {
    requireAdmin(c);
    const projectId = scope(c);
    const body = await readJson(c);
    const list = body.plugins;
    if (!Array.isArray(list)) {
      throw new HttpError(400, "bad_request", "plugins must be an array of package specifiers.");
    }
    // Names only, over the wire — a version is asked with POST, which installs it. A name
    // the shared table already carries was consented to when it was written and keeps what
    // the file asked of it; a NEW one must be on the machine. Machine tables are not touched:
    // this is the verb the fleet sync speaks, and what it hands over is the shared list.
    const names = list.map((value) => {
      const s = typeof value === "string" ? value.trim() : "";
      if (!PACKAGE_NAME.test(s)) {
        throw new HttpError(400, "bad_request", "plugins must be an array of package names.");
      }
      return s;
    });
    const already = await deps.projectConfig
      .getPluginTables(projectId)
      .then((t) => t.all)
      .catch(() => ({}));
    await requireOnMachine(names.filter((s) => !Object.hasOwn(already, s)));
    await edit(projectId, (tables) => ({
      ...tables,
      all: Object.fromEntries(
        names.map((s) => [s, Object.hasOwn(tables.all, s) ? tables.all[s]! : {}]),
      ),
    }));
    deps.syncFleet(projectId);
    return c.json(await view(projectId, viewerOf(c)));
  });

  /**
   * Resolves the currently active on-disk directory for `specifier` across all configured
   * plugin bases (`<root>/plugins/node_modules/<pkg>`, pushed assets, dev-staged
   * `packages/server/plugins/node_modules/<pkg>`). Optionally falls back to the prefix path
   * when staging a brand-new local directory.
   */
  const resolveActivePluginDir = async (
    specifier: string,
    allowCreateInPrefix: boolean,
  ): Promise<{ dir: string; exists: boolean } | null> => {
    const resolved = resolvePluginPackage(specifier, pluginBases(deps.root, deps.assetsDir()));
    if (resolved !== null) {
      return { dir: resolved.dir, exists: true };
    }
    if (!allowCreateInPrefix) return null;
    const prefix = await ensurePrefix(deps.root);
    const dir = installedPackageDir(prefix, specifier);
    const exists = await fs.lstat(dir).then(
      () => true,
      () => false,
    );
    return { dir, exists };
  };

  /**
   * Lists local snapshot revisions for `specifier`, newest first (admin).
   *   GET /revisions?specifier=<pkg>
   */
  app.get("/revisions", async (c) => {
    requireAdmin(c);
    scope(c);
    const specifier = nameOf(c.req.query("specifier"));
    const revisions = await listPluginRevisions(deps.root, specifier);
    return c.json({ specifier, revisions });
  });

  /**
   * Snapshots the currently active healthy plugin, optionally stages built artifacts from a
   * local `sourceDir` (or matching `PENGUIN_DEV_PLUGINS` entry — zero Git required), busts
   * Node's ESM module cache for the specifier, and triggers in-process reassembly.
   * Restores the pre-reload snapshot automatically if reassembly or import fails.
   *   POST /local-reload { specifier, sourceDir?, note? }
   */
  app.post("/local-reload", async (c) => {
    requireAdmin(c);
    scope(c);
    const body = await readJson(c);
    const specifier = nameOf(body.specifier);

    let note: string | undefined;
    if (body.note !== undefined && body.note !== null) {
      if (typeof body.note !== "string") {
        throw new HttpError(400, "bad_request", "note must be a string.");
      }
      const trimmed = body.note.trim();
      if (trimmed.length > 500) {
        throw new HttpError(400, "bad_request", "note must be at most 500 characters.");
      }
      if (trimmed !== "") note = trimmed;
    }

    let explicitSourceDir: string | null = null;
    if (body.sourceDir !== undefined && body.sourceDir !== null && body.sourceDir !== "") {
      if (typeof body.sourceDir !== "string") {
        throw new HttpError(400, "bad_request", "sourceDir must be a directory path.");
      }
      const rawDir = body.sourceDir.trim();
      let realSource: string;
      try {
        realSource = await fs.realpath(rawDir);
      } catch {
        throw new HttpError(400, "bad_request", `sourceDir does not exist: ${rawDir}`);
      }
      const st = await fs.stat(realSource).catch(() => null);
      if (st === null || !st.isDirectory()) {
        throw new HttpError(400, "bad_request", `sourceDir is not a directory: ${rawDir}`);
      }
      let manifestName: unknown;
      try {
        manifestName = (
          JSON.parse(await fs.readFile(path.join(realSource, "package.json"), "utf8")) as {
            name?: unknown;
          }
        ).name;
      } catch {
        throw new HttpError(400, "not_a_plugin", `sourceDir has no readable package.json.`);
      }
      if (manifestName !== specifier) {
        throw new HttpError(
          400,
          "bad_request",
          `sourceDir package.json declares ${JSON.stringify(manifestName)}, expected ${JSON.stringify(specifier)}.`,
        );
      }
      const vetted = vetPluginDirectory(realSource);
      if (!vetted.ok) {
        throw new HttpError(
          400,
          "not_a_plugin",
          `sourceDir is not a valid PenguinHarness plugin: ${vetted.reason}.`,
        );
      }
      explicitSourceDir = realSource;
    }

    const target = await resolveActivePluginDir(specifier, explicitSourceDir !== null);
    if (target === null) {
      throw new HttpError(
        404,
        "plugin_not_installed",
        `'${specifier}' is not installed or staged on this machine.`,
      );
    }

    let copySource = explicitSourceDir;
    if (copySource === null && target.exists) {
      const targetStat = await fs.lstat(target.dir).catch(() => null);
      if (targetStat !== null && !targetStat.isSymbolicLink()) {
        const devDir = findDevPluginSourceDir(specifier);
        if (devDir !== null) {
          const [realDev, realTarget] = await Promise.all([
            fs.realpath(devDir).catch(() => devDir),
            fs.realpath(target.dir).catch(() => target.dir),
          ]);
          if (
            path.resolve(realDev) !== path.resolve(realTarget) &&
            vetPluginDirectory(realDev).ok
          ) {
            copySource = realDev;
          }
        }
      }
    }

    const result = await withPrefixLock(pluginsPrefix(deps.root), async () => {
      let snapshot: PluginRevision | null = null;
      if (target.exists) {
        const hasManifest = await fs.access(path.join(target.dir, "package.json")).then(
          () => true,
          () => false,
        );
        if (hasManifest) {
          snapshot = await snapshotPluginPackage(
            deps.root,
            specifier,
            target.dir,
            note ?? "pre-local-reload",
          );
        }
      }

      if (copySource !== null) {
        await stageLocalPluginDirectory(copySource, target.dir);
      }

      bumpPluginReloadGeneration(specifier);

      let restored = false;
      const restorePreSnapshot = async () => {
        if (restored || snapshot === null) return;
        restored = true;
        await restorePluginRevision(deps.root, specifier, snapshot.id, target.dir);
        bumpPluginReloadGeneration(specifier);
      };

      const ok = await deps.apply({
        write: async () => {},
        undo: restorePreSnapshot,
      });

      const skipReason = deps.running().skipped.get(specifier);
      if (!ok || skipReason !== undefined) {
        if (!restored && snapshot !== null) {
          await restorePreSnapshot();
          if (ok) {
            await deps.apply({ write: async () => {}, undo: async () => {} }).catch(() => false);
          }
        }
        const reason =
          skipReason ??
          "the App failed to boot after reloading the plugin; the previous snapshot was restored.";
        throw new HttpError(
          skipReason !== undefined ? 422 : 500,
          "plugin_reload_failed",
          `Local reload of ${specifier} failed: ${reason}`,
          undefined,
          {
            specifier,
            reason,
            ...(snapshot !== null ? { restoredSnapshotId: snapshot.id } : {}),
          },
        );
      }

      return {
        ok: true as const,
        specifier,
        snapshotId: snapshot?.id ?? null,
        reloadedAt: new Date().toISOString(),
        pid: process.pid,
      };
    });

    return c.json(result);
  });

  /**
   * Restores a previous local snapshot `.tgz` (by `revisionId`, or the newest snapshot when
   * omitted) into the active plugin directory and reassembles in-process.
   *   POST /rollback { specifier, revisionId? }
   */
  app.post("/rollback", async (c) => {
    requireAdmin(c);
    scope(c);
    const body = await readJson(c);
    const specifier = nameOf(body.specifier);

    let requestedId: string | null = null;
    if (body.revisionId !== undefined && body.revisionId !== null && body.revisionId !== "") {
      if (typeof body.revisionId !== "string") {
        throw new HttpError(400, "bad_request", "revisionId must be a string.");
      }
      requestedId = body.revisionId.trim();
    }

    const revisions = await listPluginRevisions(deps.root, specifier);
    const chosen =
      requestedId !== null ? revisions.find((r) => r.id === requestedId) : revisions[0];
    if (chosen === undefined) {
      throw new HttpError(
        404,
        "plugin_revision_not_found",
        requestedId !== null
          ? `Revision '${requestedId}' was not found for '${specifier}'.`
          : `No local revision snapshots exist for '${specifier}'.`,
      );
    }

    const target = (await resolveActivePluginDir(specifier, true))!;

    const result = await withPrefixLock(pluginsPrefix(deps.root), async () => {
      const restoredRevision = await restorePluginRevision(
        deps.root,
        specifier,
        chosen.id,
        target.dir,
      );
      bumpPluginReloadGeneration(specifier);

      const ok = await deps.apply({
        write: async () => {},
        undo: async () => {},
      });

      const skipReason = deps.running().skipped.get(specifier);
      if (!ok || skipReason !== undefined) {
        const reason = skipReason ?? "the App failed to boot after restoring the plugin snapshot.";
        throw new HttpError(
          500,
          "plugin_rollback_failed",
          `Rollback of ${specifier} to ${chosen.id} failed: ${reason}`,
          undefined,
          { specifier, revisionId: chosen.id, reason },
        );
      }

      return {
        ok: true as const,
        specifier,
        restoredRevision,
        pid: process.pid,
      };
    });

    return c.json(result);
  });

  return app;
}
