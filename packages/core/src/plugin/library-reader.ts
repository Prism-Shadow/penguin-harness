/**
 * PenguinHarness plugin library: reads what each plugin package carries for an Agent (part of
 * core — hooks, skills and their loading and installing into Agent State all live in one SDK).
 *
 * A plugin package declares its content as contributions of its module (./library.ts), which its
 * build writes into `ifaces.json`; the library reads that table (./table.ts, ./contributions.ts),
 * the npm fields of its `package.json` (./package-json.ts), and the files the contributions name:
 * each Skill's directory, the hook package's scripts, each Workbench app's sources. Its icon is
 * the image its card names, else `icon.<ext>` at the package root (./icon.ts); its README is
 * `README.md` there.
 * Nothing in a package is installed by convention, and nothing in it is run.
 *
 * The files are the runtime source of truth, so editing a SKILL.md or a hook script takes effect
 * at once; editing a declaration takes the package's build. A package is read again whenever
 * anything the read takes changed since, and only then: each call stamps those files from their
 * metadata (./dir-stamp.ts) and gives the last read back while the stamp matches — a package's
 * skills and workbench sources run to megabytes, and every listing, icon and Agent check would
 * otherwise read all of them again. Stamping the whole library still takes some thousand file
 * calls, so what a page asks for while it opens takes `currentLibraryPlugins`: the same check,
 * a few milliseconds at a time. The shipped plugins are committed content reached through
 * declared dependencies (./library-host.ts), so one that fails to load —
 * or whose package reads with a warning — is a broken install or a broken plugin and throws with
 * the path, never a silently smaller library. Install / uninstall / scan live in core's state
 * layer, which gets the same LibraryPlugin from here whatever the package was declared with.
 *
 * Besides the packages this build ships, the library lists what the operator installed on the
 * server: the packages of the data root's plugin prefix (useInstalledPluginPrefix) whose table
 * contributes Skills, a hook package, MCP servers or Workbench apps. Those are the operator's,
 * not the build's, so they are read leniently: one that will not read is left out with a
 * warning instead of failing the library, a field that will not read is missing with a warning,
 * and a skill without a dated version reads as unversioned.
 *
 * Docs: packages/docs/content/skills.{zh,en}.md (site path /docs/skills) documents the plugin
 * format, the versions and the built-in library.
 */
import fs from "node:fs";
import path from "node:path";
import { formatFrontmatter } from "@prismshadow/skills";
import { collectVaultRefs, resolveMCPServer } from "../environment/mcp/config.js";
import type { HookCommand, QuickStart } from "./library.js";
import { libraryContributions } from "./contributions.js";
import { dirKey, fileStamp } from "./dir-stamp.js";
import { isAbsent, keptReadSteps } from "./kept-read.js";
import type { KeptRead } from "./kept-read.js";
import { SharedRuns, atOnce, inSlices } from "./steps.js";
import { isLibraryPackage, shipsServerModules } from "./kinds.js";
import type { LibraryContributions, PluginMcpServer } from "./contributions.js";
import { readPluginColorIcon, readPluginIcon } from "./icon.js";
import type { IconImage } from "./icon.js";
import { ICON_FILE_NAMES } from "./icon-format.js";
import { libraryRoots, warnOnce } from "./library-host.js";
import type { LibraryRoot } from "./library-host.js";
import { PLUGIN_NAME_PATTERN, PLUGIN_VERSION_PATTERN, readPackageJson } from "./package-json.js";
import type { PenguinCompatibility } from "./compatibility.js";
import { parseSkillFrontmatter } from "./skill-frontmatter.js";
import type { SkillMetadata } from "./skill-frontmatter.js";
import { packageEntry, readPluginTable } from "./table.js";

/** A skill in the library: metadata + full SKILL.md content (including frontmatter, written as-is on install). */
export interface LibrarySkill extends SkillMetadata {
  content: string;
  /** The plugin's icon, stamped onto every skill by the loader — a skill has no icon of its own — and written as `icon.<ext>` beside SKILL.md on install, so the installed copy carries it; absent when the plugin ships none. */
  icon?: IconImage;
  /**
   * Optional auxiliary files the SKILL.md references (e.g. `reference/API.md`), keyed by
   * POSIX-relative path within the skill directory; every entry except the top-level SKILL.md
   * (its own field) and a top-level `icon.<ext>` (reserved: the plugin's icon is what installs
   * there). Written alongside SKILL.md on install (subdirectories preserved). Read as UTF-8
   * text: a file that is not valid UTF-8 (an image) is left out, never installed garbled. The
   * field is omitted when a skill has no extra files.
   */
  files?: Record<string, string>;
}

/**
 * The manifest an installed hook package carries (`agent_state/hooks/<plugin>/hooks.json`),
 * generated by the installer from the plugin's `hooks` contribution: identity and display fields
 * plus one script list per hook point (`stop`, `pre_tool_use`, `user_prompt`). Whether a
 * Session runs hooks at all is an Agent-level decision (`hooks.enabled` in system_config.yaml),
 * not a per-package one. The plugin's icon is not part of it: the installer writes `icon.<ext>`
 * beside the manifest instead. Unknown keys are ignored rather than rejected.
 */
export interface HookManifest {
  name: string;
  description: string;
  description_zh?: string;
  /** The package's own version, `YYYY.MM.DD.N` — a library plugin's hooks contribution `version` (an installed copy may carry the legacy `YYYY-MM-DD.N`, a hand-written one anything). */
  version: string;
  /** The npm version of the plugin the package came with: display only, the dated `version` is what update checks read. Absent on a copy installed before the field and on one written by hand. */
  plugin_version?: string;
  /** Stop commands, consulted after every Task of a run. */
  stop: HookCommand[];
  /** Pre-tool-use commands, consulted before each tool call's approval. */
  pre_tool_use: HookCommand[];
  /** User-prompt expansion commands: run on every Prompt the user submits, or — `trigger: "host"` — only when the host starts the flow the package owns (goal mode's start). */
  user_prompt: HookCommand[];
}

/** A plugin's hook package as read from the library: the manifest to install and its directory's files (relative path → text). */
export interface LibraryHooks {
  manifest: HookManifest;
  files: Record<string, string>;
}

/** A workbench package copied into an Agent; its dated version lives in its own package.json penguin.version. */
export interface LibraryWorkbench {
  name: string;
  version: string;
  /** Text sources, also shown in the plugin file viewer. */
  files: Record<string, string>;
  /** Binary UI assets. Never send their bytes to the text file viewer. */
  assets?: Record<string, Uint8Array>;
}

/** A plugin in the library: its npm fields, its card, and the content it ships. */
export interface LibraryPlugin {
  /** Plugin name: its package name without the scope (`a2ui` for `@penguinharness/a2ui`). */
  name: string;
  /** The npm package the plugin is, e.g. `@penguinharness/a2ui`. */
  packageName: string;
  /** `installed` for a package the operator installed on the server (see useInstalledPluginPrefix); absent for one this build ships. */
  source?: "installed";
  /** Display name (the card's `title`, optional); the UI shows the plugin name without it. */
  title?: string;
  titleZh?: string;
  /** English one-line description (package.json `description`); "" when the package carries none — every shipped plugin does. */
  description: string;
  /** Chinese description (the card's `descriptionZh`, optional). */
  descriptionZh?: string;
  /** UI short descriptions (the card's `shortDescription(Zh)`, optional). */
  shortDescription?: string;
  shortDescriptionZh?: string;
  /**
   * The plugin's npm version: `package.json`'s `version` (it follows the release). What an
   * installed copy is compared against is not this but the dated version of each part — every
   * skill's, and the hook package's (see pluginContentVersion).
   */
  version: string;
  /** Category id (the card's `category`, see PLUGIN_CATEGORIES); absent or unknown → the "other" group. */
  category?: string;
  /** Whether default_agent gets this plugin at creation (the card's `preinstall`, default true; always false for an installed package — the operator chose it for the server, not for every new Project). */
  preinstall: boolean;
  /** Whether every new Agent gets this plugin (the card's `defaultInstall`, default false; always false for an installed package, as `preinstall` is). */
  defaultInstall: boolean;
  /** The package's npm `author`, `homepage`, `repository` URL and `license`, for the detail dialog (each optional). */
  author?: string;
  homepage?: string;
  repository?: string;
  license?: string;
  /** Host compatibility ranges from `package.json#penguin.compatible` (display filter only). */
  compatible?: PenguinCompatibility;
  /** The plugin's icon (see readPluginIcon) — every built-in plugin ships one. It is the icon of everything the plugin ships: stamped onto each skill and written beside an installed hook package. */
  icon?: IconImage;
  /** The card's full-colour icon (see readPluginColorIcon): the market's cover and tiles draw it; nothing an install writes carries it. */
  colorIcon?: IconImage;
  skills: LibrarySkill[];
  workbenches?: LibraryWorkbench[];
  hooks?: LibraryHooks;
  /** The card's `composerMode`, kept only when the hook package has a `trigger: "host"` `user_prompt` command. */
  composerMode?: true;
  composerCommand?: string;
  /** The MCP servers the plugin contributes, each with its full list of setup keys; [] when none. */
  mcpServers: PluginMcpServer[];
  /** The demo the Plugins page's quick start pre-fills (the card's `quickStart`, optional). */
  quickStart?: QuickStart;
  /** The workbench the Plugins page opens after installing on an Agent (the card's `onboarding`, optional). */
  onboarding?: string;
  /**
   * Whether the package also ships server modules (./kinds.ts): a hybrid plugin, whose install on
   * an Agent also asks for its modules to run on the Agent's server (PRFC-0031).
   */
  modules: boolean;
  /**
   * Absolute path to the package's pre-generated Markdown reference docs directory
   * (`PluginLibraryModule.docs`), when declared and present on disk.
   */
  docsDir?: string;
}

/** What each root last read to (./kept-read.ts), keyed by everything the read takes from the root. */
const kept = new Map<string, KeptRead<LibraryPlugin | null>>();

const keyOf = (name: string, root: LibraryRoot): string =>
  `${name}\0${root.packageName}\0${root.installed ? "installed" : "shipped"}\0${root.dir}`;

/**
 * The package's top-level directories a read takes files from: those its contributions, its
 * icons and its code entry lie in, and the three an undeclared entry of is warned about.
 * `package.json` and `ifaces.json`, which name them, are top-level files, so a declaration that
 * moves changes the stamp whatever was entered. All of them when the table will not read.
 */
function enteredDirs(dir: string): ReadonlySet<string> | undefined {
  let declared: LibraryContributions;
  try {
    const table = readPluginTable(dir);
    if (table === null) return undefined;
    declared = libraryContributions(table, []);
  } catch {
    return undefined;
  }
  const entry = packageEntry(dir);
  const paths = [
    "skills/",
    "workbenches/",
    "hooks/",
    ...declared.skills.map((skill) => `${skill.path}/`),
    ...declared.workbenches.map((workbench) => `${workbench.path}/`),
    declared.hooks === undefined ? "" : `${declared.hooks.path}/`,
    declared.card?.icon ?? "",
    declared.card?.colorIcon ?? "",
    declared.docs ?? "",
    entry === null ? "" : path.relative(dir, entry).split(path.sep).join("/"),
  ];
  const dirs = new Set<string>();
  for (const at of paths) {
    const parts = path.posix.normalize(at.replace(/\\/g, "/")).split("/");
    if (parts.length > 1) dirs.add(dirKey(parts[0]!));
  }
  return dirs;
}

/**
 * Reads one root: a shipped plugin that will not read throws; an installed one is left out (null)
 * with a warning. A root whose files have not changed since its last read gives that read again.
 */
const readRootSteps = (name: string, root: LibraryRoot): Generator<void, LibraryPlugin | null> =>
  keptReadSteps(
    kept,
    keyOf(name, root),
    root.dir,
    () => enteredDirs(root.dir),
    (unsure) => readRootFresh(name, root, unsure),
  );

const readRoot = (name: string, root: LibraryRoot): LibraryPlugin | null =>
  atOnce(readRootSteps(name, root));

function readRootFresh(name: string, root: LibraryRoot, unsure: () => void): LibraryPlugin | null {
  let plugin: LibraryPlugin;
  try {
    plugin = readPluginDir(name, root);
  } catch (err) {
    if (!root.installed) throw err;
    // A file call that failed, not what the package's files say: it may go through the next time.
    if ((err as NodeJS.ErrnoException).syscall !== undefined && !isAbsent(err)) unsure();
    warnOnce(
      `[plugins] ${root.packageName} is installed but not listed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
  // Hosts also ship standalone server modules. Only Agent contributions belong in this library.
  return plugin.skills.length ||
    plugin.hooks ||
    plugin.mcpServers.length ||
    plugin.workbenches?.length
    ? plugin
    : null;
}

/**
 * Decodes bytes as UTF-8, or null when they are not valid UTF-8 (an image, an archive). A
 * byte-order mark stays in the text (`ignoreBOM`), so a text file installs byte for byte.
 */
const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function utf8Text(bytes: Uint8Array): string | null {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Recursively collects a directory's files as text keyed by POSIX-relative path, skipping the
 * names in `except` at the top level. Ignore symlinks and other non-regular entries.
 * Workbenches also collect binary UI assets. Other binary files go to `skipped`
 * rather than being decoded as text.
 * Returns undefined when the directory has no such files.
 */
function readDirFiles(
  dir: string,
  except: readonly string[],
  skipped: string[],
  assets?: Record<string, Uint8Array>,
): Record<string, string> | undefined {
  const files: Record<string, string> = {};
  const walk = (abs: string, rel: string): void => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(abs, entry.name), childRel);
      } else if (entry.isFile()) {
        if (rel === "" && except.includes(entry.name)) continue;
        const bytes = fs.readFileSync(path.join(abs, entry.name));
        const ui = assets && childRel.startsWith("ui/");
        const text = ui && bytes.includes(0) ? null : utf8Text(bytes);
        if (text !== null) files[childRel] = text;
        else if (ui) assets[childRel] = bytes;
        else skipped.push(childRel);
      }
    }
  };
  walk(dir, "");
  return Object.keys(files).length > 0 ? files : undefined;
}

/** Whether `dir` is a directory (not a symlink to one). */
function isDirectory(dir: string): boolean {
  try {
    return fs.lstatSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Reads one skill directory: name from the contribution (overriding frontmatter), SKILL.md
 * verbatim, and every other file as auxiliary content. The icon is not read here: a skill has
 * none of its own, and stampSkill gives it the plugin's. A shipped skill must carry its own dated
 * `version` in the current spelling — it is what an installed copy is compared against; an
 * installed package's skill without one reads as unversioned (""), older than any real version
 * and never flagged behind.
 */
function readSkillDir(
  dir: string,
  rel: string,
  name: string,
  strict: boolean,
  skipped: string[],
): LibrarySkill {
  const file = path.join(dir, "SKILL.md");
  const content = fs.readFileSync(file, "utf8");
  const meta = parseSkillFrontmatter(content);
  if (!meta) throw new Error(`Library skill ${file} has no frontmatter with a name`);
  if (strict && !PLUGIN_VERSION_PATTERN.test(meta.version)) {
    throw new Error(`Library skill ${file}: version must be YYYY.MM.DD.N`);
  }
  const auxiliary: string[] = [];
  const files = readDirFiles(dir, ["SKILL.md", ...ICON_FILE_NAMES], auxiliary);
  skipped.push(...auxiliary.map((file) => `${rel}/${file}`));
  return { ...meta, name, content, ...(files !== undefined ? { files } : {}) };
}

/**
 * Resolves a library skill against its plugin: the plugin's UI short descriptions are the
 * skill's, its icon becomes the skill's, and the installable `content` gets the full frontmatter
 * regenerated in canonical field order, carrying the skill's own `version` (none for an
 * unversioned one) and the plugin's npm version as `plugin_version` — the installed copy is
 * self-describing (update checks read its `version`, the UI its short descriptions, icon and
 * the plugin version it came from) the same way an installed hook package's hooks.json is
 * generated.
 */
function stampSkill(
  skill: LibrarySkill,
  plugin: {
    shortDescription?: string;
    shortDescriptionZh?: string;
    icon?: IconImage;
    /** The plugin's npm version; "" for none. */
    version: string;
  },
): LibrarySkill {
  const { shortDescription, shortDescriptionZh } = plugin;
  const pluginVersion = plugin.version !== "" ? plugin.version : undefined;
  const front = formatFrontmatter([
    ["name", skill.name],
    ["description", skill.description],
    ["short_description", shortDescription],
    ["short_description_zh", shortDescriptionZh],
    ["version", skill.version !== "" ? skill.version : undefined],
    ["plugin_version", pluginVersion],
  ]);
  const body = skill.content.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---/, "");
  return {
    ...skill,
    ...(shortDescription !== undefined ? { shortDescription } : {}),
    ...(shortDescriptionZh !== undefined ? { shortDescriptionZh } : {}),
    ...(plugin.icon !== undefined ? { icon: plugin.icon } : {}),
    ...(pluginVersion !== undefined ? { pluginVersion } : {}),
    content: `${front}${body}`,
  };
}

/** The directories directly under `<dir>/<parent>/` (none when it is not there). */
function subdirectories(dir: string, parent: string): string[] {
  const at = path.join(dir, parent);
  if (!isDirectory(at)) return [];
  return fs
    .readdirSync(at, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${parent}/${entry.name}`);
}

/** The declared skills, read from the directories they name; a directory under `skills/` that no entry names is said and left out. */
function readSkills(
  dir: string,
  declared: LibraryContributions["skills"],
  strict: boolean,
  warnings: string[],
  skipped: string[],
): LibrarySkill[] {
  const skills: LibrarySkill[] = [];
  for (const { name, path: rel } of declared) {
    const skillDir = path.join(dir, ...rel.split("/"));
    if (!fs.existsSync(path.join(skillDir, "SKILL.md"))) {
      warnings.push(`the skill "${name}" names ${rel}, which holds no SKILL.md; it is not listed`);
      continue;
    }
    skills.push(readSkillDir(skillDir, rel, name, strict, skipped));
  }
  for (const rel of subdirectories(dir, "skills")) {
    if (!declared.some((skill) => skill.path === rel)) {
      warnings.push(`${rel} is not declared by a skills contribution; it is not installed`);
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

/** The declared Workbench apps: each one's source files, its own package.json carrying its dated version and modules. */
function readWorkbenches(
  dir: string,
  declared: LibraryContributions["workbenches"],
  warnings: string[],
  skipped: string[],
): LibraryWorkbench[] {
  const workbenches: LibraryWorkbench[] = [];
  for (const { name, path: rel } of declared) {
    try {
      const appDir = path.join(dir, ...rel.split("/"));
      if (!isDirectory(appDir)) throw new Error("the directory does not exist");
      const assets: Record<string, Uint8Array> = {};
      const files = readDirFiles(appDir, [], skipped, assets) ?? {};
      if (
        [...Object.keys(files), ...Object.keys(assets)].some(
          (file) =>
            file === "state.json" ||
            file.split("/").some((part) => part.startsWith(".") || part === "node_modules"),
        )
      )
        throw new Error("ship source files only, without state.json, dot files or node_modules");
      const pkg = JSON.parse(files["package.json"] ?? "{}");
      const version = pkg.penguin?.version;
      if (typeof version !== "string" || !PLUGIN_VERSION_PATTERN.test(version))
        throw new Error("package.json penguin.version must be YYYY.MM.DD.N");
      if (!Array.isArray(pkg.penguin?.modules) || pkg.penguin.modules.length === 0)
        throw new Error("package.json must declare penguin.modules");
      workbenches.push({ name, version, files, ...(Object.keys(assets).length ? { assets } : {}) });
    } catch (error) {
      warnings.push(`${rel}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const rel of subdirectories(dir, "workbenches")) {
    if (!declared.some((workbench) => workbench.path === rel)) {
      warnings.push(`${rel} is not declared by a workbenches contribution; it is not installed`);
    }
  }
  return workbenches;
}

/**
 * Reads one plugin package: its npm fields, its table's contributions, and the files they name.
 * What the field readers warn about, the loader adds to: a package with no table (never built), a
 * declared directory that is not there, a directory under `skills/` or `workbenches/` nothing
 * declares, a `hooks/` directory without a hooks contribution, a quick start naming skills the
 * package does not ship (those names are dropped), an icon that will not do, a file left out of a
 * skill for not being text, an MCP server whose config the server resolver refuses (left out; its
 * references are checked as written, so one in the server's address is a fault), a setup key its
 * server's config never references (dropped). A shipped plugin must read clean, so for one of
 * those any warning throws; an installed package lists with the field missing, and the warning
 * goes to the log.
 */
function readPluginDir(name: string, root: LibraryRoot): LibraryPlugin {
  const { dir } = root;
  const strict = !root.installed;
  const { manifest, warnings } = readPackageJson(dir);
  const table = readPluginTable(dir);
  if (table === null) {
    throw new Error(
      `${dir} has no ifaces.json: build the package (its build runs penguin-kit build)`,
    );
  }
  const contributions = libraryContributions(table, warnings);
  const card = contributions.card ?? {};
  const skipped: string[] = [];
  const skills = readSkills(dir, contributions.skills, strict, warnings, skipped);
  const workbenches = readWorkbenches(dir, contributions.workbenches, warnings, skipped);
  const { icon, warnings: iconWarnings } = readPluginIcon(dir, card.icon);
  warnings.push(...iconWarnings);
  const { icon: colorIcon, warnings: colorIconWarnings } = readPluginColorIcon(dir, card.colorIcon);
  warnings.push(...colorIconWarnings);
  let hooks: LibraryHooks | undefined;
  const declaredHooks = contributions.hooks;
  if (declaredHooks !== undefined) {
    const hooksDir = path.join(dir, ...declaredHooks.path.split("/"));
    const files = isDirectory(hooksDir) ? readDirFiles(hooksDir, [], skipped) : undefined;
    if (files === undefined) {
      warnings.push(
        `the hook package names ${declaredHooks.path}, which holds no files; the hook package is not listed`,
      );
    } else {
      hooks = {
        manifest: {
          name,
          description: manifest.description,
          ...(card.descriptionZh !== undefined ? { description_zh: card.descriptionZh } : {}),
          // The package's own dated version: what an installed hooks.json is compared against.
          version: declaredHooks.version,
          // The plugin's npm version, so the installed copy names the release it came from.
          ...(manifest.version !== "" ? { plugin_version: manifest.version } : {}),
          stop: declaredHooks.stop,
          pre_tool_use: declaredHooks.pre_tool_use,
          user_prompt: declaredHooks.user_prompt,
        },
        files,
      };
    }
  } else if (isDirectory(path.join(dir, "hooks"))) {
    warnings.push("hooks/ is not declared by a hooks contribution; it is not installed");
  }
  for (const rel of skipped) warnings.push(`${rel} is not a text file; it is not installed`);
  const mcpServers = readMcpServerEntries(contributions.mcpServers, warnings);
  // The composer switch runs the hook package's host-triggered user_prompt command, so a card
  // without one would offer a switch that adds nothing.
  const composerMode =
    card.composerMode === true &&
    (hooks?.manifest.user_prompt ?? []).some((command) => command.trigger === "host");
  if (card.composerMode === true && !composerMode) {
    warnings.push(
      'the card\'s composerMode needs a hook package with a trigger: "host" user_prompt command; ignored',
    );
  }
  let quickStart = card.quickStart;
  if (quickStart?.skills !== undefined) {
    const unknown = quickStart.skills.filter((n) => !skills.some((s) => s.name === n));
    if (unknown.length > 0) {
      warnings.push(
        `the card's quickStart.skills names skills the package does not ship (${unknown.join(", ")}); ignored`,
      );
      const { skills: _named, ...rest } = quickStart;
      const known = quickStart.skills.filter((n) => !unknown.includes(n));
      quickStart = known.length > 0 ? { ...rest, skills: known } : rest;
    }
  }
  let onboarding = card.onboarding;
  if (onboarding !== undefined && !workbenches.some((w) => w.name === onboarding)) {
    warnings.push(
      `the card's onboarding names a workbench the package does not ship (${onboarding}); ignored`,
    );
    onboarding = undefined;
  }
  if (warnings.length > 0) {
    if (strict) throw new Error(`${dir}: ${warnings.join("; ")}`);
    for (const warning of warnings) warnOnce(`[plugins] ${root.packageName}: ${warning}`);
  }
  const { shortDescription, shortDescriptionZh, descriptionZh } = card;
  return {
    name,
    packageName: root.packageName,
    ...(root.installed ? { source: "installed" as const } : {}),
    ...(card.title !== undefined ? { title: card.title } : {}),
    ...(card.titleZh !== undefined ? { titleZh: card.titleZh } : {}),
    description: manifest.description,
    ...(descriptionZh !== undefined ? { descriptionZh } : {}),
    ...(shortDescription !== undefined ? { shortDescription } : {}),
    ...(shortDescriptionZh !== undefined ? { shortDescriptionZh } : {}),
    version: manifest.version,
    ...(card.category !== undefined ? { category: card.category } : {}),
    preinstall: !root.installed && card.preinstall !== false,
    defaultInstall: !root.installed && card.defaultInstall === true,
    ...(manifest.author !== undefined ? { author: manifest.author } : {}),
    ...(manifest.homepage !== undefined ? { homepage: manifest.homepage } : {}),
    ...(manifest.repository !== undefined ? { repository: manifest.repository } : {}),
    ...(manifest.license !== undefined ? { license: manifest.license } : {}),
    ...(manifest.compatible !== undefined ? { compatible: manifest.compatible } : {}),
    ...(icon !== undefined ? { icon } : {}),
    ...(colorIcon !== undefined ? { colorIcon } : {}),
    skills: skills.map((skill) =>
      stampSkill(skill, {
        ...(shortDescription !== undefined ? { shortDescription } : {}),
        ...(shortDescriptionZh !== undefined ? { shortDescriptionZh } : {}),
        ...(icon !== undefined ? { icon } : {}),
        version: manifest.version,
      }),
    ),
    ...(hooks !== undefined ? { hooks } : {}),
    ...(composerMode ? { composerMode: true as const } : {}),
    ...(composerMode && card.composerCommand ? { composerCommand: card.composerCommand } : {}),
    ...(workbenches.length > 0 ? { workbenches } : {}),
    mcpServers,
    ...(quickStart !== undefined ? { quickStart } : {}),
    ...(onboarding !== undefined ? { onboarding } : {}),
    // From the table already read and the entry's existence: no extra read of any Skill.
    modules: shipsServerModules(dir, table),
    ...((): { docsDir?: string } => {
      if (contributions.docs === undefined) return {};
      const candidate = path.join(dir, ...contributions.docs.split("/"));
      if (!isDirectory(candidate)) return {};
      try {
        const realRoot = fs.realpathSync(dir);
        const realCandidate = fs.realpathSync(candidate);
        const rel = path.relative(realRoot, realCandidate);
        if (
          !rel ||
          rel === "." ||
          rel === ".." ||
          rel.startsWith(`..${path.sep}`) ||
          path.isAbsolute(rel)
        )
          return {};
        return { docsDir: realCandidate };
      } catch {
        return {};
      }
    })(),
  };
}

/**
 * A package's MCP servers as the library lists them: each one the server resolver accepts with
 * its references as written, its setup keys completed with every `${KEY}` its config references
 * (declared ones first, in their order), a declared key nothing references dropped.
 */
function readMcpServerEntries(declared: PluginMcpServer[], warnings: string[]): PluginMcpServer[] {
  const servers: PluginMcpServer[] = [];
  for (const server of declared) {
    try {
      resolveMCPServer({ name: server.name, config: server.config });
    } catch (err) {
      warnings.push(
        `the MCP server "${server.name}": ${err instanceof Error ? err.message : String(err)}; it is not listed`,
      );
      continue;
    }
    const refs = collectVaultRefs(server.config);
    const setup = server.setup.filter((item) => {
      if (refs.includes(item.key)) return true;
      warnings.push(
        `the MCP server "${server.name}" lists setup key ${item.key}, which its config never references; ignored`,
      );
      return false;
    });
    for (const key of refs) if (!setup.some((item) => item.key === key)) setup.push({ key });
    servers.push({ ...server, setup });
  }
  return servers;
}

/** Reads every plugin in the library (one per plugin package: the shipped ones, see ./library-host.ts, and the installed ones, see useInstalledPluginPrefix), sorted by name. */
export function loadLibraryPlugins(): LibraryPlugin[] {
  return atOnce(librarySteps([...libraryRoots()]));
}

function* librarySteps(roots: Array<[string, LibraryRoot]>): Generator<void, LibraryPlugin[]> {
  // A root the library no longer lists keeps nothing.
  const listed = new Set(roots.map(([name, root]) => keyOf(name, root)));
  for (const key of kept.keys()) if (!listed.has(key)) kept.delete(key);
  const plugins: LibraryPlugin[] = [];
  for (const [name, root] of roots) {
    const plugin = yield* readRootSteps(name, root);
    if (plugin !== null) plugins.push(plugin);
  }
  return plugins.sort((a, b) => a.name.localeCompare(b.name));
}

/** How old a check may be for a caller that a recent one will do. */
const RECENT_MS = 2_000;

let checked: { at: number; packages: string; plugins: Promise<LibraryPlugin[]> } | null = null;

/** Which packages the library has, and whether one was replaced: its directory's and its package.json's stamps. */
const packagesOf = (roots: Array<[string, LibraryRoot]>): string =>
  roots
    .map(([name, root]) =>
      [
        keyOf(name, root),
        fileStamp(root.dir)?.stamp,
        fileStamp(path.join(root.dir, "package.json"))?.stamp,
      ].join("\0"),
    )
    .join("\n");

const checks = new SharedRuns<LibraryPlugin[]>();

/**
 * The library as `loadLibraryPlugins` reads it, for a request made while a page opens: the check
 * runs a few milliseconds at a time, and everyone who asks while one runs shares the next. With
 * `recent`, a check of the last `RECENT_MS` will do, finished or not, unless a package was added,
 * removed or replaced since. That is exact for a caller that reads only what a package.json
 * declares; an edit deeper in a package it may miss.
 */
export function currentLibraryPlugins({ recent = false }: { recent?: boolean } = {}): Promise<
  LibraryPlugin[]
> {
  // Not the wall clock, which can be set back and would keep one check for good.
  if (
    recent &&
    checked !== null &&
    performance.now() - checked.at < RECENT_MS &&
    checked.packages === packagesOf([...libraryRoots()])
  ) {
    return checked.plugins;
  }
  return checks.ask("", check);
}

function check(): Promise<LibraryPlugin[]> {
  const roots = [...libraryRoots()];
  const begun = {
    at: performance.now(),
    packages: packagesOf(roots),
    plugins: inSlices(librarySteps(roots)),
  };
  checked = begun;
  // A library that would not read is not remembered as broken.
  begun.plugins.catch(() => {
    if (checked === begun) checked = null;
  });
  return begun.plugins;
}

/** Library plugins left out of default_agent's preinstalled set (see {@link usePreinstallExclusions}). */
let preinstallExclusions: ReadonlySet<string> = new Set();

/**
 * Leaves the named library plugins out of what default_agent installs at initialization
 * (loadPreinstalledPlugins), whatever their cards say. An empty list, the default, follows the
 * cards. It is for an embedder that ships a package without seeding it on every new Project.
 */
export function usePreinstallExclusions(names: readonly string[]): void {
  preinstallExclusions = new Set(names);
}

/** The plugins default_agent installs at initialization: every library plugin except those whose card sets `preinstall: false` and those an embedder excluded. */
export function loadPreinstalledPlugins(): LibraryPlugin[] {
  return loadLibraryPlugins().filter(
    (plugin) => plugin.preinstall && !preinstallExclusions.has(plugin.name),
  );
}

/** The plugins every new Agent gets at creation: those whose card sets `defaultInstall: true`. */
export function loadDefaultInstallPlugins(): LibraryPlugin[] {
  return loadLibraryPlugins().filter((plugin) => plugin.defaultInstall);
}

/** Reads a single library plugin by name; undefined when the library has no such plugin (names are looked up, never joined into a path). */
export function libraryPlugin(name: string): LibraryPlugin | undefined {
  const root = libraryRoots().get(name);
  return root !== undefined ? (readRoot(name, root) ?? undefined) : undefined;
}

/**
 * Where a library plugin's package is on this machine, with its npm name and version — what an
 * export zips. Undefined when the library has no such plugin.
 */
export function libraryPluginPackage(
  name: string,
): { dir: string; packageName: string; version: string } | undefined {
  const root = libraryRoots().get(name);
  if (root === undefined || !isLibraryPackage(root.dir)) return undefined;
  const { version } = readPackageJson(root.dir).manifest;
  return { dir: root.dir, packageName: root.packageName, version };
}

/**
 * Reads a package directory as the library would read it once installed — the check an
 * uploaded or a local package passes before anything is installed. Throws, naming the file, on
 * what the library would refuse: a package.json without a valid npm name or a release version
 * (PluginManifestError), a name whose unscoped part is not a plugin name, a package with no
 * `ifaces.json` (never built) or one that will not read, a skill without a SKILL.md frontmatter
 * naming it. Whatever reads with a warning instead (see readPluginDir) is logged, and the package
 * reads with that field missing.
 */
export function readLibraryPackage(dir: string): LibraryPlugin {
  const { manifest } = readPackageJson(dir);
  return readPluginDir(manifest.pluginName, {
    dir,
    packageName: manifest.name,
    installed: true,
  });
}

/**
 * The README.md at a library plugin's package root, as npm ships it: undefined when the
 * library has no such plugin, null when the package has no readme. Read on request rather than
 * with the listing — a readme is long and wanted only for the plugin someone opened.
 */
export function libraryPluginReadme(name: string): string | null | undefined {
  const root = libraryRoots().get(name);
  if (root === undefined || !isLibraryPackage(root.dir)) return undefined;
  try {
    return fs.readFileSync(path.join(root.dir, "README.md"), "utf8");
  } catch {
    return null;
  }
}

/** Finds a library skill by its own name (across every plugin), with the plugin that ships it. */
export function librarySkill(
  name: string,
): { plugin: LibraryPlugin; skill: LibrarySkill } | undefined {
  for (const plugin of loadLibraryPlugins()) {
    const skill = plugin.skills.find((s) => s.name === name);
    if (skill) return { plugin, skill };
  }
  return undefined;
}

/**
 * What a package on this machine says about itself for a card — the display fields of its card
 * contribution and its icon — for a package the library does not list (a server module). A
 * package without a table, or one whose table will not read, has no card fields; its icon is still
 * `icon.<ext>` at its root when that reads clean, as for every package. A field that will not
 * read is missing.
 */
export function readPackageCard(dir: string): {
  card: NonNullable<LibraryContributions["card"]>;
  icon?: IconImage;
  colorIcon?: IconImage;
} {
  let table: ReturnType<typeof readPluginTable>;
  try {
    table = readPluginTable(dir);
  } catch {
    table = null;
  }
  const card = (table === null ? undefined : libraryContributions(table, []).card) ?? {};
  const { icon } = readPluginIcon(dir, card.icon);
  const { icon: colorIcon } = readPluginColorIcon(dir, card.colorIcon);
  return {
    card,
    ...(icon !== undefined ? { icon } : {}),
    ...(colorIcon !== undefined ? { colorIcon } : {}),
  };
}
