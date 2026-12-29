/**
 * The marks a plugin's row and its detail share, and the reading of a row: its title, icon,
 * version, descriptions and its package's details, library plugins and server modules alike.
 *
 * What a package does not carry stays missing rather than invented: no display name reads as the
 * plugin's name, and a homepage a browser cannot safely open is no link at all. A status is a glyph
 * in its tone with a muted word beside it, and its sentence on hover.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleStopIcon,
  DownloadIcon,
  HandIcon,
  HourglassIcon,
  RotateCwIcon,
  ServerIcon,
  UnplugIcon,
} from "lucide-react";
import {
  Badge,
  Status,
  StatusIcon,
  StatusLabel,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import { S, localizedText } from "@prismshadow/penguin-web/internal";
import type { PluginRow } from "./plugin-groups";
import type {
  AgentModuleMark,
  AgentModuleMarkKind,
  LibraryUsage,
  PluginStatus,
} from "./plugin-status";

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "error";

/** The glyph of each status: done, waiting, a fault, stopped, elsewhere, or not yet there. */
const STATUS_GLYPH: Record<PluginStatus, Glyph> = {
  installed: CircleCheckIcon,
  update: RotateCwIcon,
  awaiting: HandIcon,
  restart: HourglassIcon,
  failed: CircleAlertIcon,
  incompatible: CircleAlertIcon,
  stopped: CircleStopIcon,
  "not-here": ServerIcon,
  available: DownloadIcon,
};

/** What each status means, as a tone: settled well, unfinished, failed — or none, receding. */
const STATUS_TONE: Record<PluginStatus, Tone | undefined> = {
  installed: "success",
  update: "warning",
  awaiting: "warning",
  restart: "warning",
  failed: "error",
  incompatible: "warning",
  stopped: undefined,
  "not-here": undefined,
  available: undefined,
};

/** A glyph, its word and the sentence on hover. */
function GlyphMark({
  glyph,
  tone,
  label,
  hint,
  testId,
}: {
  glyph: Glyph;
  tone: Tone | undefined;
  label: string;
  hint: string;
  testId: string;
}) {
  const mark = (
    <Status status={tone ?? "idle"} data-testid={testId} className="shrink-0">
      <StatusIcon glyph={glyph} />
      <StatusLabel>{label}</StatusLabel>
    </Status>
  );
  return (
    <Tooltip>
      <TooltipTrigger render={mark} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/** A plugin's status as a mark: its glyph in its tone, its word, `hint` on hover. */
export function PluginStatusMark({ status, hint }: { status: PluginStatus; hint: string }) {
  return (
    <GlyphMark
      glyph={STATUS_GLYPH[status]}
      tone={STATUS_TONE[status]}
      label={S.plugins.status[status]}
      hint={hint}
      testId="plugin-status"
    />
  );
}

/** It says how many of the counted Agents were only last seen, on a machine out of reach. */
export function statusHint(
  row: PluginRow,
  status: PluginStatus,
  usage: LibraryUsage | null,
): string {
  const mod = row.module;
  const lastSeen = usage?.lastSeen?.length ?? 0;
  const seen = (hint: string) =>
    lastSeen > 0 ? `${hint}${S.plugins.statusHint.lastSeenOn(lastSeen)}` : hint;
  switch (status) {
    case "update":
      return seen(S.plugins.statusHint.update(usage?.behind.length ?? 0));
    case "installed":
      return mod !== undefined
        ? S.plugins.statusHint.moduleInstalled
        : seen(S.plugins.statusHint.libraryInstalled);
    case "available":
      return mod !== undefined
        ? S.plugins.statusHint.moduleAvailable
        : S.plugins.statusHint.libraryAvailable;
    case "restart":
      return S.plugins.statusHint.restart;
    case "incompatible":
      return S.plugins.stateDisabled;
    case "failed":
      return S.plugins.statusHint.failed(mod?.error ?? "");
    case "not-here":
      // Only a machine's section has it: the sentence names that machine, never this one.
      return S.plugins.statusHint.unsynced(row.origin?.label ?? null);
    case "awaiting":
      return S.plugins.statusHint.awaiting;
    case "stopped":
      return S.plugins.statusHint.stopped;
  }
}

/** Off and stopped recede, a request and a restart are unfinished, a failed load is a fault. */
const MODULE_MARK: Record<AgentModuleMarkKind | "running", { glyph: Glyph; tone?: Tone }> = {
  running: { glyph: CircleCheckIcon, tone: "success" },
  off: { glyph: UnplugIcon },
  awaiting: { glyph: HandIcon, tone: "warning" },
  stopped: { glyph: CircleStopIcon },
  failed: { glyph: CircleAlertIcon, tone: "error" },
  restart: { glyph: HourglassIcon, tone: "warning" },
};

/** What a server module's mark means, on hover: why it does not run, and what that leaves. */
function moduleHint(mark: AgentModuleMark | null, onMachine: boolean): string {
  const hint = S.agentPlugins.module.hint;
  if (mark === null) return hint.running;
  switch (mark.kind) {
    case "off":
      return onMachine && mark.action === null ? hint.offOnMachine : hint.off;
    case "awaiting":
      return hint.awaiting;
    case "stopped":
      return hint.stopped;
    case "failed":
      return hint.failed(mark.reason ?? "");
    case "restart":
      return hint.restart;
  }
}

/**
 * `row` names the module in its words, `fact` gives the state alone; no `mark` is one that runs.
 */
export function ModuleStatusMark({
  mark,
  onMachine,
  words,
}: {
  mark: AgentModuleMark | null;
  onMachine: boolean;
  words: "row" | "fact";
}) {
  const kind = mark?.kind ?? "running";
  const { glyph, tone } = MODULE_MARK[kind];
  return (
    <GlyphMark
      glyph={glyph}
      tone={tone}
      label={
        words === "row" && kind !== "running"
          ? S.agentPlugins.module.mark[kind]
          : S.agentPlugins.module.state[kind]
      }
      hint={moduleHint(mark, onMachine)}
      testId="module-status"
    />
  );
}

/** One tag on a row's tag line: a category, "built in", where it runs. */
function PluginTag({ children, title }: { children: ReactNode; title?: string }) {
  const tag = <Badge variant="secondary">{children}</Badge>;
  if (title === undefined) return tag;
  return (
    <Tooltip>
      <TooltipTrigger render={tag} />
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/** A row's tags, each where it applies and with its sentence on hover. */
export function pluginTags(row: PluginRow, categoryTitle: string): ReactNode[] {
  const tags = [<PluginTag key="category">{categoryTitle}</PluginTag>];
  // A workbench installation is removable even when its package ships with the host.
  if (rowBuiltin(row) && !row.library?.workbenches?.length) {
    tags.push(
      <PluginTag
        key="builtin"
        title={row.library !== undefined ? S.plugins.libraryBuiltinHint : S.plugins.builtinHint}
      >
        {S.plugins.builtin}
      </PluginTag>,
    );
  }
  if (rowInstalledOnServer(row)) {
    tags.push(
      <PluginTag key="installed" title={S.plugins.installedOnServerHint}>
        {S.plugins.installedOnServer}
      </PluginTag>,
    );
  }
  const linked = rowLinked(row);
  if (linked !== null) {
    tags.push(
      <PluginTag key="linked" title={S.plugins.linkedHint(linked.linkPath)}>
        {S.plugins.linkedTag}
      </PluginTag>,
    );
  }
  if (row.module?.shared === true) {
    tags.push(
      <PluginTag key="shared" title={S.plugins.sharedHint}>
        {S.plugins.sharedTag}
      </PluginTag>,
    );
  }
  return tags;
}

/**
 * What this build cannot run of a server module, as a sentence: why it is disabled, or which
 * part of it is not in use; undefined for a row that runs whole.
 */
export function rowNote(row: PluginRow): string | undefined {
  const mod = row.module;
  if (mod?.unsatisfied === undefined) return undefined;
  const why = reasonWords(mod.unsatisfied);
  return mod.state === "disabled" ? S.plugins.reason.disabled(why) : S.plugins.reason.partly(why);
}

const PLATFORMS: Readonly<Record<string, string>> = {
  linux: "Linux",
  darwin: "macOS",
  win32: "Windows",
};

/** That the row's machine is not one the plugin runs on, and which are; undefined when it is. */
export function rowElsewhere(row: PluginRow): string | undefined {
  const on = row.module?.entry?.onlyOn;
  if (on === undefined) return undefined;
  return S.plugins.market.onlyOn(on.map((os) => PLATFORMS[os] ?? os).join(S.todo.listSeparator));
}

/** The loader's own text behind {@link rowNote}, for a disclosure under it; undefined when it runs whole. */
export function rowNoteDetail(row: PluginRow): string | undefined {
  return row.module?.unsatisfied;
}

/** A module or interface name as people read it: the `Module` / `Iface` suffix the code carries dropped. */
const bareName = (name: string): string => name.replace(/(Module|Iface|Interface)$/, "") || name;

/** What this build lacks, in words; another shape reads as a mismatch. */
export function reasonWords(raw: string): string {
  const words = raw.split("; ").map((problem) => {
    const module = /from '([^']+)': no such module/.exec(problem)?.[1];
    if (module !== undefined) return S.plugins.reason.needsModule(bareName(module));
    const iface = /names interface '([^']+)'/.exec(problem)?.[1];
    if (iface !== undefined) return S.plugins.reason.needsInterface(bareName(iface));
    const slot = /contributes to '([^']+)'/.exec(problem)?.[1];
    if (slot !== undefined) return S.plugins.reason.noSlot(slot);
    return S.plugins.reason.other;
  });
  return [...new Set(words)].join(S.plugins.reason.separator);
}

/** The icon a row is drawn with, when it has one: the library plugin's, else the index entry's. */
export function rowIcon(row: PluginRow): IconRef | undefined {
  return row.library?.icon ?? row.module?.entry?.icon;
}

/** The full-colour icon a row's tile and cover draw before its icon: the card's or the registry's. */
export function rowColorIcon(row: PluginRow): IconRef | undefined {
  return row.library?.colorIcon ?? row.module?.entry?.colorIcon;
}

/** The version a row shows: the plugin's npm version (the library's), else the index entry's. */
export function rowVersion(row: PluginRow): string | undefined {
  return row.library?.version ?? row.module?.entry?.version;
}

/** Whether the build ships the row's package (a library plugin always; a module when shipped). */
export function rowBuiltin(row: PluginRow): boolean {
  return row.library?.source === "builtin" || row.module?.shipped === true;
}

/** By name, link or file, rather than shipped with the build. */
export function rowInstalledOnServer(row: PluginRow): boolean {
  if (row.library?.source === "installed") return true;
  const part = row.module;
  return (
    part !== undefined &&
    !part.shipped &&
    (part.state === "active" ||
      part.state === "pending" ||
      part.state === "failed" ||
      part.state === "disabled")
  );
}

/** Whether the row's package is a local directory linked in (`penguin plugin link`), and where it points. */
export function rowLinked(row: PluginRow): { linkPath: string } | null {
  const part = row.module;
  return part?.linked === true ? { linkPath: part.linkPath ?? "" } : null;
}

/**
 * What a row is called: the package's display name in the UI language, from the library or
 * the module's registry entry, falling back to its name.
 */
export function rowTitle(row: PluginRow, locale: "zh" | "en"): string {
  const plugin = row.library ?? row.module?.entry;
  return plugin === undefined
    ? row.name
    : localizedText(locale, plugin.title || row.name, plugin.titleZh);
}

/** A description as shown: the package's own text, or the placeholder when it carries none. */
const orPlaceholder = (text: string): string =>
  text.trim() === "" ? S.plugins.noDescription : text;

/** In Chinese, either Chinese text before either English one. */
export function rowShortDescription(row: PluginRow, locale: "zh" | "en"): string {
  const texts = row.library ?? row.module?.entry;
  if (texts === undefined) return S.plugins.shippedNoEntry;
  return orPlaceholder(
    locale === "zh"
      ? texts.shortDescriptionZh ||
          texts.descriptionZh ||
          texts.shortDescription ||
          texts.description
      : texts.shortDescription || texts.description,
  );
}

/** A row's full description in the UI language as the package carries it; null when no index knows the package. */
function ownDescription(row: PluginRow, locale: "zh" | "en"): string | null {
  if (row.library !== undefined) {
    return localizedText(locale, row.library.description, row.library.descriptionZh);
  }
  const entry = row.module?.entry;
  return entry === undefined ? null : localizedText(locale, entry.description, entry.descriptionZh);
}

/** Whether {@link rowDescription} shows text of the row's own rather than the placeholder. */
export function rowHasDescription(row: PluginRow, locale: "zh" | "en"): boolean {
  return ownDescription(row, locale)?.trim() !== "";
}

/** A row's full description in the UI language, the placeholder when the package carries none. */
export function rowDescription(row: PluginRow, locale: "zh" | "en"): string {
  const text = ownDescription(row, locale);
  return text === null ? S.plugins.shippedNoEntry : orPlaceholder(text);
}

/** npm's `github:<owner>/<repo>` shorthand for a repository, optionally `#<ref>`. */
const GITHUB_SHORTHAND = /^github:([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)(?:#\S*)?$/;

/** `git+https://…/r.git` and `github:o/r` become pages; anything not http(s) is null. */
export function webLink(url: string | undefined): string | null {
  if (url === undefined) return null;
  const value = url.trim();
  const shorthand = GITHUB_SHORTHAND.exec(value);
  let parsed: URL;
  try {
    parsed = new URL(
      shorthand !== null ? `https://github.com/${shorthand[1]}` : value.replace(/^git\+/, ""),
    );
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  parsed.pathname = parsed.pathname.replace(/\.git$/, "");
  return parsed.href;
}

/** What the detail dialog says of a row's package besides its name: who wrote it, its license, where it lives. */
export interface PluginDetails {
  author?: string;
  license?: string;
  /** A link a browser can open (see {@link webLink}). */
  homepage?: string;
  repository?: string;
}

/**
 * A row's package details: the library plugin's own (its package.json), else its index entry's
 * (the first of its authors), field by field; a link only where {@link webLink} makes one.
 */
export function rowDetails(row: PluginRow): PluginDetails {
  const plugin = row.library;
  const entry = row.module?.entry;
  return {
    author: plugin?.author || entry?.authors[0] || undefined,
    license: plugin?.license || entry?.license || undefined,
    homepage: webLink(plugin?.homepage) ?? webLink(entry?.homepage) ?? undefined,
    repository: webLink(plugin?.repository) ?? webLink(entry?.repository) ?? undefined,
  };
}
