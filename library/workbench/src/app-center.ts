/**
 * The App Center: a Project's home screen of workbench shortcuts, and the one manifest key behind
 * it. A workbench says how it is shown with `penguin.appCenter` in its own package.json, beside
 * `penguin.version` and `penguin.modules`:
 *
 *   "appCenter": { "show"?: false, "title"?: "…", "titleZh"?: "…", "icon"?: "chart-column",
 *                  "iconHue"?: "green", "colorIcon"?: "ui/icon.svg", "tab"?: "<key>" }
 *
 * Every workbench is shown unless it says `show: false`: one with no `appCenter`, or one without
 * `show`, is shown (SHOWN_UNLESS_SAID), so an app an Agent wrote without the key is found.
 *
 * The files are the truth. The shortcut list is read from the manifests, each folder's last load
 * status (`.build/status.json`) and whether a load of it is under way, never by loading a
 * workbench, so opening the App Center compiles nothing. The settings switch rewrites the one key
 * in the file; the load that follows records the edit as a version like any other.
 *
 * The icon is a Lucide icon id (https://lucide.dev/icons, kebab-case: "chart-column"), drawn on
 * the kit's app tile in `iconHue`, one of AppIconHue (the tile's tints). The server checks the
 * id's shape and the hue's name; whether Lucide has the id is the browser's to know, and a tile
 * whose id it does not have draws the default drawing for the app's id. The earlier form, a path
 * to an image under `ui/`, still holds up: it is checked as before (core's `iconImage`: the format
 * its name claims, by its bytes, at most 256 KB, and an SVG with nothing the deny-list names) and
 * served from its route. A monochrome SVG is drawn as the tile's white mark, as a Lucide icon is;
 * any other image is not, and the tile draws the default drawing.
 *
 * The colour icon is an image the browser fetches from a route of its own, never markup put into
 * the page: a file under `ui/` checked as an image icon is (and re-checked each time it is served),
 * which may not be a monochrome SVG. The App Center's tile and the sidebar's mark draw it filling
 * the kit's app tile, before the Lucide drawing; one that fails to load falls back to that drawing.
 * Hosts that predate it ignore the key.
 *
 * A declaration that does not hold up (a wrong type, an icon outside `ui/`, missing, too large or
 * not a clean image of the format its name says, a tab the manifest does not contribute) is not a
 * load error: the workbench loads as before, has no shortcut, and its load hints name the fix. A
 * colour icon that does not hold up costs only itself: the shortcut stays, drawn with `icon`, and
 * the hint names the fix.
 *
 * The same reader answers an Agent's sidebar list (GET …/workbenches?view=sidebar) with another
 * filter: every workbench with a tab whose installation carries no `.hidden-from-sidebar` marker,
 * declared for the App Center or not. It compiles nothing either.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { iconImage, MAX_ICON_BYTES } from "@prismshadow/penguin-core";
import type { IconImage } from "@prismshadow/penguin-core";
import type {
  AppCenterShortcut,
  AppCenterUnavailable,
  AppGlyph,
  AppIconHue,
  IconRef,
  WorkbenchAppCenter,
} from "./workbench.js";
import { iconRev } from "@prismshadow/penguin-library-http/icon-response";
import { readLoadStatus } from "./compile.js";
import {
  HIDDEN_FROM_SIDEBAR,
  isSafeRelPath,
  isSwitchedOff,
  isWorkbenchId,
  TMP_SUFFIX,
  UI_DIR,
} from "./store.js";

const TITLE_MAX = 60;

/** The tints `iconHue` may name (AppIconHue). */
const APP_ICON_HUES: readonly AppIconHue[] = [
  "red",
  "amber",
  "green",
  "teal",
  "blue",
  "violet",
  "pink",
];
/** A Lucide icon id: lowercase words and digits joined by hyphens, at most 64 characters. */
const LUCIDE_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const LUCIDE_ID_MAX = 64;

/** Whether a declared `icon` is the earlier form, a path to an image file, not a Lucide id. */
const isIconPath = (icon: string) => icon.includes("/") || icon.includes(".");
const TABS_KEY = "WebModule.sessionTabs";

/**
 * What a workbench that does not say `show` gets: shown. This also puts every workbench written
 * before the default changed, and so without the key, in the App Center (compat C2 option a,
 * pending the user's choice). `false` restores the earlier rule, where only `show: true` made a
 * shortcut.
 */
const SHOWN_UNLESS_SAID = true;

/** A tab as the manifest writes it, read without the load's checks: what a shortcut's defaults need. */
interface ManifestTab {
  key: string;
  title: string;
  titleZh?: string;
}

/** What a folder's package.json says, as far as the App Center is concerned. */
export interface AppCenterManifest {
  packageName?: string;
  /** The package name, else the folder's id. */
  name: string;
  tabs: ManifestTab[];
  /** The declaration, when there is one and it holds up. */
  appCenter?: WorkbenchAppCenter;
  /**
   * The declared icon's content revision and whether it takes the text colour, when the
   * declaration holds up and names one; never its bytes, which the icon route reads again.
   */
  icon?: { rev: string; tint: boolean };
  /** The Lucide icon the declaration names, with its tint. */
  lucide?: AppGlyph;
  /** The declared colour icon's content revision, when it holds up too. */
  colorIcon?: { rev: string };
  /** Why a declaration that is there is not used (or its colour icon is not), with the fix; null otherwise. */
  hint: string | null;
}

/** The package.json of a folder could not be rewritten: it is not a JSON object to edit. */
export class AppCenterManifestInvalid extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function manifestTabs(penguin: Record<string, unknown>): ManifestTab[] {
  const modules = Array.isArray(penguin["modules"]) ? penguin["modules"] : [];
  const tabs: ManifestTab[] = [];
  for (const manifest of modules) {
    const contributes = isRecord(manifest) ? manifest["contributes"] : undefined;
    const entries = isRecord(contributes) ? contributes[TABS_KEY] : undefined;
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!isRecord(entry)) continue;
      const { key, title, titleZh } = entry;
      if (typeof key !== "string" || typeof title !== "string") continue;
      tabs.push({ key, title, ...(typeof titleZh === "string" ? { titleZh } : {}) });
    }
  }
  return tabs;
}

/** A title field: absent, or a non-empty string of at most 60 characters. */
function titleProblem(name: string, value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.trim() === "" || [...value].length > TITLE_MAX)
    return `"${name}" must be a non-empty string of at most ${TITLE_MAX} characters`;
  return null;
}

/** Reads and checks a declared icon (`key` names the field): the image it is, or what is wrong with it. */
async function readIcon(
  dir: string,
  icon: unknown,
  key: "icon" | "colorIcon",
): Promise<{ icon: IconImage } | { problem: string }> {
  if (typeof icon !== "string" || !isSafeRelPath(icon) || !icon.startsWith(`${UI_DIR}/`))
    return { problem: `"${key}" must name a file under ${UI_DIR}/` };
  const file = path.join(dir, icon);
  const stat = await fs.stat(file).catch(() => null);
  const size = stat?.isFile() === true ? stat.size : null;
  // Measured before it is read: a file of any size can be named.
  if (size !== null && size > MAX_ICON_BYTES) {
    const cap = `${MAX_ICON_BYTES / 1024} KB`;
    return { problem: `"${key}": ${icon} is larger than ${cap} (${size} bytes)` };
  }
  const bytes = size !== null ? await fs.readFile(file).catch(() => null) : null;
  if (bytes === null) return { problem: `"${key}" names ${icon}, which is not a file` };
  const checked = iconImage(bytes, icon);
  return "problem" in checked ? { problem: `"${key}": ${icon} ${checked.problem}` } : checked;
}

/** Reads and checks the declared colour icon: as `icon`, and never a monochrome SVG. */
async function readColorIcon(
  dir: string,
  icon: unknown,
): Promise<{ icon: IconImage } | { problem: string }> {
  const read = await readIcon(dir, icon, "colorIcon");
  if ("icon" in read && read.icon.tint)
    return { problem: `"colorIcon": ${String(icon)} is a monochrome SVG, which belongs in "icon"` };
  return read;
}

/**
 * A declaration that holds up, with the icons it names as read for the check (a colour icon that
 * does not hold up is left out, with its problem); or the declaration's problem.
 */
type Checked =
  | {
      appCenter: WorkbenchAppCenter;
      icon: IconImage | null;
      colorIcon: IconImage | null;
      colorProblem: string | null;
    }
  | { problem: string };

/** The Lucide icon a declaration that holds up names, with its tint; none for a path or no icon. */
function lucideOf(appCenter: WorkbenchAppCenter): AppGlyph | undefined {
  const { icon, iconHue } = appCenter;
  if (icon === undefined || isIconPath(icon)) return undefined;
  return { name: icon, ...(iconHue !== undefined ? { hue: iconHue } : {}) };
}

/** Checks `penguin.appCenter`. */
async function checkDeclaration(
  dir: string,
  value: unknown,
  tabs: readonly ManifestTab[],
): Promise<Checked> {
  if (!isRecord(value)) return { problem: 'it must be an object such as { "show": false }' };
  const { show, title, titleZh, icon, iconHue, colorIcon, tab } = value;
  if (show !== undefined && typeof show !== "boolean")
    return { problem: '"show" must be true or false' };
  const titled = titleProblem("title", title) ?? titleProblem("titleZh", titleZh);
  if (titled !== null) return { problem: titled };
  if (
    iconHue !== undefined &&
    (typeof iconHue !== "string" || !APP_ICON_HUES.includes(iconHue as AppIconHue))
  )
    return { problem: `"iconHue" must be one of ${APP_ICON_HUES.join(", ")}` };
  const hue = iconHue as AppIconHue | undefined;
  let file: IconImage | null = null;
  if (typeof icon === "string" && !isIconPath(icon)) {
    if (icon.length > LUCIDE_ID_MAX || !LUCIDE_ID.test(icon))
      return {
        problem: `"icon" must be a Lucide icon id in kebab-case, such as "chart-column" (https://lucide.dev/icons)`,
      };
  } else if (icon !== undefined) {
    const read = await readIcon(dir, icon, "icon");
    if ("problem" in read) return read;
    file = read.icon;
  }
  if (tab !== undefined && (typeof tab !== "string" || !tabs.some((t) => t.key === tab))) {
    return {
      problem: `"tab" must be the key of one of this workbench's tabs (${tabs.map((t) => t.key).join(", ") || "it has none"})`,
    };
  }
  const color = colorIcon === undefined ? null : await readColorIcon(dir, colorIcon);
  const colorFile = color !== null && "icon" in color ? color.icon : null;
  return {
    appCenter: {
      show: show ?? SHOWN_UNLESS_SAID,
      ...(typeof title === "string" ? { title } : {}),
      ...(typeof titleZh === "string" ? { titleZh } : {}),
      ...(typeof icon === "string" ? { icon } : {}),
      ...(hue !== undefined ? { iconHue: hue } : {}),
      ...(colorFile !== null && typeof colorIcon === "string" ? { colorIcon } : {}),
      ...(typeof tab === "string" ? { tab } : {}),
    },
    icon: file,
    colorIcon: colorFile,
    colorProblem: color !== null && "problem" in color ? color.problem : null,
  };
}

/**
 * What a workbench folder's package.json declares for the App Center, and the icon it names as
 * read for the check. A package.json that is missing or does not parse declares nothing: the load
 * reports that on its own.
 */
async function readDeclaration(
  dir: string,
  id: string,
): Promise<{ manifest: AppCenterManifest; icon: IconImage | null; colorIcon: IconImage | null }> {
  let pkg: unknown = null;
  try {
    pkg = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8")) as unknown;
  } catch {
    // Nothing to read: no declaration, and the load names what is wrong with the file.
  }
  const identity =
    isRecord(pkg) && typeof pkg["name"] === "string" && pkg["name"].trim()
      ? { name: pkg["name"], packageName: pkg["name"] }
      : { name: id };
  const penguin = isRecord(pkg) && isRecord(pkg["penguin"]) ? pkg["penguin"] : null;
  if (penguin === null)
    return { manifest: { ...identity, tabs: [], hint: null }, icon: null, colorIcon: null };
  const tabs = manifestTabs(penguin);
  // No declaration reads as the default, shown. The manifest reports that effective value, so the
  // row's switch reads what the App Center does.
  if (penguin["appCenter"] === undefined) {
    return {
      manifest: {
        ...identity,
        tabs,
        ...(SHOWN_UNLESS_SAID ? { appCenter: { show: true } } : {}),
        hint: null,
      },
      icon: null,
      colorIcon: null,
    };
  }
  const checked = await checkDeclaration(dir, penguin["appCenter"], tabs);
  if ("problem" in checked) {
    const hint =
      `package.json#penguin.appCenter is ignored: ${checked.problem}. ` +
      `Until it is fixed the workbench has no shortcut in the App Center.`;
    return { manifest: { ...identity, tabs, hint }, icon: null, colorIcon: null };
  }
  const { appCenter, icon, colorIcon, colorProblem } = checked;
  const lucide = lucideOf(appCenter);
  return {
    manifest: {
      ...identity,
      tabs,
      appCenter,
      ...(icon !== null ? { icon: { rev: iconRev(icon), tint: icon.tint } } : {}),
      ...(lucide !== undefined ? { lucide } : {}),
      ...(colorIcon !== null ? { colorIcon: { rev: iconRev(colorIcon) } } : {}),
      hint:
        colorProblem === null
          ? null
          : `package.json#penguin.appCenter.colorIcon is ignored: ${colorProblem}. ` +
            `Until it is fixed the App Center draws the workbench's icon instead.`,
    },
    icon,
    colorIcon,
  };
}

/** What a workbench folder's package.json declares for the App Center. */
export async function readAppCenterManifest(dir: string, id: string): Promise<AppCenterManifest> {
  return (await readDeclaration(dir, id)).manifest;
}

/**
 * The icon a workbench's declaration names, read and checked again: null when the declaration
 * does not hold up or names none.
 */
export async function readAppCenterIcon(dir: string, id: string): Promise<IconImage | null> {
  return (await readDeclaration(dir, id)).icon;
}

/**
 * The colour icon a workbench's declaration names, read and checked again: null when the
 * declaration or the colour icon does not hold up, or names none.
 */
export async function readAppCenterColorIcon(dir: string, id: string): Promise<IconImage | null> {
  return (await readDeclaration(dir, id)).colorIcon;
}

/**
 * Where a folder's build stands: a load under way (or about to start) wins over what the last
 * one recorded, and a folder this process has never loaded is ready unless its status says not.
 */
async function buildOf(
  dir: string,
  building: boolean,
): Promise<Pick<AppCenterShortcut, "build" | "error">> {
  if (building) return { build: "building" };
  const status = await readLoadStatus(dir);
  if (status?.failed !== true) return { build: "ready" };
  return { build: "failed", ...(status.error !== null ? { error: status.error } : {}) };
}

const segment = encodeURIComponent;

/**
 * The declared icon as a listing sends it — on a shortcut and on the workbench's own row alike:
 * the workbench's icon route with the image's revision, and how to draw it.
 */
export function appCenterIconRef(
  projectId: string,
  agentId: string,
  workbenchId: string,
  icon: { rev: string; tint: boolean },
): IconRef {
  return {
    url: `${workbenchBase(projectId, agentId, workbenchId)}/app-center/icon?rev=${icon.rev}`,
    tint: icon.tint,
  };
}

/** The declared colour icon as a listing sends it: its own route, never tinted. */
export function appCenterColorIconRef(
  projectId: string,
  agentId: string,
  workbenchId: string,
  icon: { rev: string },
): IconRef {
  return {
    url: `${workbenchBase(projectId, agentId, workbenchId)}/app-center/color-icon?rev=${icon.rev}`,
    tint: false,
  };
}

function workbenchBase(projectId: string, agentId: string, workbenchId: string): string {
  return `/api/projects/${segment(projectId)}/agents/${segment(agentId)}/workbenches/${segment(workbenchId)}`;
}

/**
 * The shortcut a workbench makes: its titles, icon URL, the page it opens, its build. What the
 * declaration leaves out (or all of it, for a workbench the sidebar lists without one) comes
 * from its first tab, then its package name.
 */
function shortcutOf(
  projectId: string,
  agent: { agentId: string; agentName: string },
  workbenchId: string,
  manifest: AppCenterManifest,
  build: Pick<AppCenterShortcut, "build" | "error">,
  showInSidebar: boolean,
  pageId?: string,
): AppCenterShortcut {
  const { appCenter, tabs } = manifest;
  const first = tabs[0];
  const titleZh = appCenter?.titleZh ?? first?.titleZh;
  const tab = appCenter?.tab ?? first?.key;
  const page = `/app/${segment(projectId)}/${segment(agent.agentId)}/${segment(workbenchId)}`;
  return {
    agentId: agent.agentId,
    agentName: agent.agentName,
    workbenchId,
    ...(manifest.packageName ? { packageName: manifest.packageName } : {}),
    title: appCenter?.title ?? first?.title ?? manifest.name,
    ...(titleZh !== undefined ? { titleZh } : {}),
    ...(manifest.icon !== undefined
      ? { icon: appCenterIconRef(projectId, agent.agentId, workbenchId, manifest.icon) }
      : {}),
    ...(manifest.lucide !== undefined ? { lucide: manifest.lucide } : {}),
    ...(manifest.colorIcon !== undefined
      ? {
          colorIcon: appCenterColorIconRef(
            projectId,
            agent.agentId,
            workbenchId,
            manifest.colorIcon,
          ),
        }
      : {}),
    path: appCenter?.tab !== undefined ? `${page}/${segment(appCenter.tab)}` : page,
    ...(tab !== undefined ? { tab } : {}),
    ...(pageId !== undefined ? { pageId } : {}),
    ...build,
    showInSidebar,
  };
}

/**
 * Which of an Agent's workbenches a listing keeps: the App Center's tiles, or the rows of the
 * Agent's sidebar list (GET …/workbenches?view=sidebar).
 */
export type ShortcutView = "appCenter" | "hidden" | "sidebar";

/**
 * Whether a workbench whose own switch is on belongs in `view`. The App Center keeps a
 * declaration that holds up and is shown. The sidebar keeps one with at least one tab whose
 * installation carries no `.hidden-from-sidebar` marker, declared for the App Center or not.
 */
async function inView(view: ShortcutView, dir: string, manifest: AppCenterManifest) {
  if (view === "sidebar")
    return manifest.tabs.length > 0 && !(await isSwitchedOff(dir, HIDDEN_FROM_SIDEBAR));
  return manifest.appCenter?.show === (view !== "hidden");
}

/**
 * A workbench's manifest as its newest App Center switch leaves it, without waiting for the write.
 * A write that ended during the read may have been missed by it, so the file is read once more.
 */
async function manifestAsAsked(
  dir: string,
  id: string,
  switching: (workbenchId: string) => boolean | undefined,
): Promise<AppCenterManifest> {
  const before = switching(id);
  let manifest = await readAppCenterManifest(dir, id);
  if (before !== undefined && switching(id) === undefined) {
    manifest = await readAppCenterManifest(dir, id);
  }
  const show = switching(id);
  return show === undefined
    ? manifest
    : { ...manifest, appCenter: { ...manifest.appCenter, show } };
}

/** Names in the order a reader counts them: "Report 2" before "Report 10". */
const byName = new Intl.Collator(undefined, { numeric: true });

/**
 * One Agent's shortcuts, by title: every folder under `base` with a package.json whose
 * declaration holds up and is shown (not `show: false`), and whose own switch is on (one turned off serves
 * nothing, so it has no tile; the caller leaves out an Agent whose Agent-wide switch is off). `building` says whether a load of a folder is under
 * way or queued in this process; the caller keeps that, this module keeps no state.
 */
export async function agentShortcuts(
  projectId: string,
  agent: { agentId: string; agentName: string },
  base: string,
  building: (workbenchId: string) => boolean,
  /** Which filter: the App Center's, or the sidebar's ({@link inView}); the reading is the same. */
  view: ShortcutView = "appCenter",
  unavailable?: AppCenterUnavailable,
  livePageId?: (workbenchId: string) => string | undefined,
  /** What a switch still being written will leave (`show`); undefined when none is. */
  switching: (workbenchId: string) => boolean | undefined = () => undefined,
): Promise<AppCenterShortcut[]> {
  const entries = await fs
    .readdir(base, { withFileTypes: true })
    .catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") unavailable?.agents.push(agent.agentId);
      return [];
    });
  const out: AppCenterShortcut[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isWorkbenchId(entry.name)) continue;
    const dir = path.join(base, entry.name);
    const manifest = await manifestAsAsked(dir, entry.name, switching);
    if (!(await inView(view, dir, manifest)) || (view !== "hidden" && (await isSwitchedOff(dir)))) {
      if (view === "appCenter" && manifest.appCenter?.show !== false) {
        unavailable?.apps.push(`${agent.agentId}/${entry.name}`);
      }
      continue;
    }
    const build = await buildOf(dir, building(entry.name));
    // The sidebar lists only what is shown there; a tile carries the setting for its menu.
    const showInSidebar = view === "sidebar" || !(await isSwitchedOff(dir, HIDDEN_FROM_SIDEBAR));
    out.push(
      shortcutOf(
        projectId,
        agent,
        entry.name,
        manifest,
        build,
        showInSidebar,
        livePageId?.(entry.name),
      ),
    );
  }
  return out.sort(
    (a, b) => byName.compare(a.title, b.title) || byName.compare(a.workbenchId, b.workbenchId),
  );
}

/**
 * Sets `penguin.appCenter.show` in the folder's package.json and changes nothing else: the other
 * keys keep their values and order, an `appCenter` object keeps its other fields, and a missing
 * or malformed one becomes `{ "show": … }`. Written as 2-space JSON with a final newline, through
 * a staged file the watcher does not read as an edit, so the rename is the one change it sees.
 */
export async function writeAppCenterShow(dir: string, show: boolean): Promise<void> {
  const file = path.join(dir, "package.json");
  let pkg: unknown;
  try {
    pkg = JSON.parse(await fs.readFile(file, "utf8")) as unknown;
  } catch {
    throw new AppCenterManifestInvalid("package.json is not valid JSON");
  }
  if (!isRecord(pkg)) throw new AppCenterManifestInvalid("package.json is not a JSON object");
  const penguin = pkg["penguin"] ?? {};
  if (!isRecord(penguin))
    throw new AppCenterManifestInvalid("package.json#penguin is not a JSON object");
  const current = penguin["appCenter"];
  penguin["appCenter"] = isRecord(current) ? { ...current, show } : { show };
  pkg["penguin"] = penguin;
  const staged = `${file}${TMP_SUFFIX}app-center`;
  try {
    await fs.writeFile(staged, `${JSON.stringify(pkg, null, 2)}\n`);
    await fs.rename(staged, file);
  } catch (err) {
    await fs.rm(staged, { force: true }).catch(() => undefined);
    throw err;
  }
}
