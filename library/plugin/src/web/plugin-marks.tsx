/**
 * The marks a plugin's card and its detail dialog share: the status glyph with its word, the tag
 * pills (and the card's set of them, which an Agent's plugin row shows too), and the reading of a
 * row — its title, icon, version, descriptions and the package's own details (author, license,
 * links) — library and server-module plugins alike, so the two kinds read as one family.
 *
 * What a package does not carry stays missing rather than invented: no display name reads as the
 * plugin's name, no description as the "no description" placeholder (in muted ink in the dialog),
 * and a homepage or repository a browser cannot safely open is no link at all.
 *
 * Status follows the house rule for status chrome: the glyph carries the tone, the word beside it
 * stays muted ink (never red text), and the hover sentence says what the status means for this
 * plugin — the failure reason, the machines it runs on, how many Agents are behind. A plugin's
 * mark composes the kit's `Status`, `StatusIcon` (with a lucide glyph override), `StatusLabel`,
 * and `Tooltip` for the sentence.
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
  UsersIcon,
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

/**
 * A glyph, its word and the sentence on hover. `wordless` keeps the word for assistive technology
 * alone, and the hover then names the mark before it means it.
 */
function GlyphMark({
  glyph,
  tone,
  label,
  hint,
  wordless = false,
  testId,
}: {
  glyph: Glyph;
  tone: Tone | undefined;
  label: string;
  hint: string | undefined;
  wordless?: boolean;
  testId: string;
}) {
  const tooltip = wordless ? (hint === undefined ? label : `${label} · ${hint}`) : hint;
  const mark = (
    <Status status={tone ?? "idle"} data-testid={testId} className="shrink-0">
      <StatusIcon glyph={glyph} />
      <StatusLabel className={wordless ? "sr-only" : undefined}>{label}</StatusLabel>
    </Status>
  );
  if (tooltip === undefined) return mark;
  return (
    <Tooltip>
      <TooltipTrigger render={mark} />
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A plugin's status as a mark: its glyph in its tone, its word, `hint` on hover. `wordless` is
 * the cover card's: the glyph alone, the word leading the hover sentence and staying the
 * accessible text (the card shares its facts line with its controls).
 */
export function PluginStatusMark({
  status,
  hint,
  wordless = false,
}: {
  status: PluginStatus;
  hint: string;
  wordless?: boolean;
}) {
  return (
    <GlyphMark
      glyph={STATUS_GLYPH[status]}
      tone={STATUS_TONE[status]}
      label={S.plugins.status[status]}
      hint={hint}
      wordless={wordless}
      testId="plugin-status"
    />
  );
}

/**
 * How many Agents of this Project use a plugin, as the cover card draws it: the people glyph and
 * the count, the sentence ("used by 2 agents") on hover and as the accessible text — the count
 * alone does not say what it counts.
 */
export function PluginUsedByMark({ count }: { count: number }) {
  const sentence = S.plugins.usedByAgents(count);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className="inline-flex shrink-0 items-center gap-1 tabular-nums [&>svg]:size-3.5"
            data-testid="plugin-used-by"
          />
        }
      >
        <UsersIcon aria-hidden />
        <span aria-hidden>{count}</span>
        <span className="sr-only">{sentence}</span>
      </TooltipTrigger>
      <TooltipContent>{sentence}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The hover sentence of a row's status. A library status counted with Agents on a machine out of
 * reach says how many it counted as last seen: the status stands while the machine is away, and
 * the sentence is where that is admitted.
 */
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

/**
 * The glyph and tone of each mark a server module gets on an Agent, by what it means: off and
 * stopped recede (settled, nothing running), an ask waiting for the administrator and a listing
 * waiting for a restart are unfinished, a failed load is a fault. Shape tells the two unfinished
 * ones apart — a raised hand for an ask, the hourglass for a restart — and so do their words. Off
 * is the lifted plug, apart from the server glyph that leads the detail's line and the Enable
 * action.
 */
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
 * A server module's state on an Agent's server, as a status mark. `words` picks
 * the wording: `row` names the module in its words (「服务端模块未启用」), for a row where it
 * stands beside the plugin's own status; `fact` gives the state alone, for the detail's line that
 * is already named after the module. `mark` null is a module that runs.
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
export function PluginTag({
  children,
  title,
  id,
}: {
  children: ReactNode;
  title?: string;
  id?: string;
}) {
  const tag = (
    <Badge variant="secondary" {...(id !== undefined ? { id } : {})}>
      {children}
    </Badge>
  );
  if (title === undefined) return tag;
  return (
    <Tooltip>
      <TooltipTrigger render={tag} />
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A row's tags, the one set the Plugins page's card and an Agent's plugin row both show: its
 * category, "built in", "installed on server", "link" and "shared by all machines", each where it
 * applies and with its hover sentence. The category is left out without `categoryTitle` (a card in
 * its category's own section, whose head names it); `sharedTagId` is the shared tag's id, for a
 * control it describes.
 */
export function pluginTags(
  row: PluginRow,
  { categoryTitle, sharedTagId }: { categoryTitle?: string | undefined; sharedTagId?: string } = {},
): ReactNode[] {
  const tags: ReactNode[] = [];
  if (categoryTitle !== undefined) {
    tags.push(<PluginTag key="category">{categoryTitle}</PluginTag>);
  }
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
      <PluginTag key="shared" id={sharedTagId} title={S.plugins.sharedHint}>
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

/**
 * The loader's unsatisfied-requirement text (`<path>: requires.<alias> from '<Module>': no such
 * module`, one per problem, joined by "; ") said in words: which module, interface or slot this
 * build lacks. A problem of another shape reads as a mismatch; the raw text stays one click away.
 */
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

/**
 * Whether an admin installed the row's package on this server — by name, link or zip — rather
 * than the build shipping it: an installed library package, or a server module this server
 * holds that the build does not ship.
 */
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

/**
 * A row's one-line description in the UI language: the short one where there is one, the full
 * one otherwise — in Chinese, either Chinese text before either English one — the placeholder
 * without any; a shipped package no index knows says so.
 */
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

/**
 * A link a browser can open for a URL as a package.json writes it (`homepage`, `repository`):
 * `git+https://…/r.git` loses its `git+` and `.git`, `github:o/r` becomes the repository's page.
 * Anything that is not http(s) after that — `javascript:`, `ssh:`, `file:` — is null: no link.
 */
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
