/**
 * One plugin's row on the Agent settings Plugins sub-page: the tab's `Item` row (`PartRow`), as
 * a hook package's row on the Hooks sub-page is.
 *
 * - The plugin's tile, then its display name with — right after it — its status on this Agent
 *   where the section does not already say it (Update available, Newer than library, Incomplete,
 *   Not in library: the glyph in the status's tone, the word in muted ink, the meaning on hover —
 *   naming the library's version where the server named it), the marks of its
 *   MCP servers while they wait for vault keys or a sign-in, and the Plugins page card's tags
 *   (`pluginTags`, each with its hover sentence; the category always, since the sub-page groups by
 *   installed and available rather than by category). The marks wrap under the name as a hook
 *   package's hook points do, and never truncate. A plugin that also ships server modules, whose
 *   module does not run on the Agent's server, has one more mark after the status: why it does
 *   not (off, awaiting the administrator, stopped by them, failed to load, waiting for a
 *   restart), said on hover.
 * - Under the name, the plugin's one-line description, read as the card reads it. A plugin gone
 *   from the library has none to read, and no line, as a hook package without one has none.
 * - The npm version, quiet — the Agent's copy's own where its install recorded one, else the
 *   library's, but not beside a copy newer than it (agent-plugin-version.ts) — then the
 *   actions: Install for an available plugin; Update while an installed one is behind the library
 *   or missing a part; Use library version while its copy is newer than the library's (the same
 *   reinstall, which then brings the older version back); Enable server module, or Ask the
 *   administrator, while its module is off (plugin-status.ts `agentModuleMark`); and the owner's
 *   Uninstall in the row's "More" menu.
 *
 * The name is the row's button: it opens the detail, and so does a click anywhere else on the row
 * that is not one of its controls (lib/card-open.ts). A press on an action is the action's alone.
 * A part's puzzle on another sub-page lands here: the plugin's row is marked for a moment.
 */
import type { ReactNode } from "react";
import type { PluginModuleStatus } from "@prismshadow/penguin-library-plugin/types";
import { Button, DropdownMenuItem, Spinner } from "@prismshadow/penguin-kit";
import {
  DownloadIcon,
  HandIcon,
  PuzzleIcon,
  RotateCwIcon,
  ServerIcon,
  Trash2Icon,
} from "lucide-react";
import { cardBodyClick, S } from "@prismshadow/penguin-web/internal";
import {
  McpServerMarks,
  ModuleStatusMark,
  pluginMcpState,
  pluginTags,
  rowColorIcon,
  rowIcon,
  rowShortDescription,
  rowVersion,
  AgentInstalls,
  AgentModuleMark,
  AgentPluginGroup,
  AgentPluginStatus,
  PluginRow,
  SkillTile,
} from "@prismshadow/penguin-web/internal-hub";
import type { AgentPluginActions } from "./agent-plugin-actions";
import type { IconComponent } from "./kit-parts";
import { PartRow, RowMenu, StatusWord, type StatusTone } from "./part-row";
import { aheadVersionChange, rowMetaVersion } from "./agent-plugin-version";

/** Each status's tone; a status without one recedes. */
const STATUS_TONE: Record<AgentPluginStatus, StatusTone | undefined> = {
  installed: "success",
  update: "warning",
  ahead: "warning",
  incomplete: "warning",
  "not-in-library": undefined,
  available: undefined,
};

/**
 * What a plugin's status means on this Agent, in a sentence: for one behind or ahead of the
 * library, naming the library's version when the server named it — and, for a copy ahead of it
 * that recorded its own npm version, the move back (`0.3.0 → 0.2.0`).
 */
export function agentStatusHint(
  entry: Pick<AgentPluginGroup, "status" | "libraryVersion" | "installedVersion">,
): string {
  const { status, libraryVersion } = entry;
  const change = aheadVersionChange(entry);
  if (change !== null) return S.agentPlugins.statusHintAheadOf(change.from, change.to);
  if (libraryVersion !== null && (status === "update" || status === "ahead")) {
    return S.agentPlugins.statusHintVersion[status](libraryVersion);
  }
  return S.agentPlugins.statusHint[status];
}

/**
 * A plugin's status on this Agent: the kit's `Status`, its meaning on hover and, for assistive
 * technology, as the mark's description.
 */
export function AgentStatusMark({
  entry,
}: {
  entry: Pick<AgentPluginGroup, "status" | "libraryVersion" | "installedVersion">;
}) {
  const hint = agentStatusHint(entry);
  return (
    <span className="inline-flex" aria-description={hint}>
      <StatusWord
        tone={STATUS_TONE[entry.status]}
        label={S.agentPlugins.status[entry.status]}
        hint={hint}
      />
    </span>
  );
}

/** The reinstall a row offers, in words: Update, or Use library version for a copy ahead of it. */
const reinstallLabel = (entry: AgentPluginGroup): string =>
  entry.status === "ahead" ? S.agentPlugins.useLibraryVersion : S.skills.updateAction;

/** A plugin's server module on the Agent's server: how it stands, and its mark while it does not run. */
export interface AgentModule {
  status: PluginModuleStatus;
  /** Null while the module runs there. */
  mark: AgentModuleMark | null;
  /** The Agent lives on a machine. */
  onMachine: boolean;
}

/** The statuses a row's section already names: Installed and Available say nothing more there. */
const SAID_BY_SECTION: ReadonlySet<AgentPluginStatus> = new Set(["installed", "available"]);

/**
 * The status mark, where it says more than the section the row sits in, and right after it the
 * marks of the plugin's MCP servers on this Agent while they wait for vault keys (who sets them,
 * said on hover) or a sign-in. Nothing when there is neither.
 */
export function StatusWithMcp({
  entry,
  installs,
  isOwner,
  module,
}: {
  entry: AgentPluginGroup;
  installs: AgentInstalls | undefined;
  isOwner: boolean;
  /** The plugin's server module, when it ships one. */
  module?: AgentModule | undefined;
}) {
  const mcp = entry.plugin === null ? null : pluginMcpState(entry.plugin, installs);
  const waiting = mcp !== null && (mcp.missingKeys.length > 0 || mcp.signIn);
  const status = !SAID_BY_SECTION.has(entry.status);
  const moduleMark = module?.mark ?? null;
  if (!status && !waiting && moduleMark === null) return null;
  return (
    // The status word reads as a quiet fact beside the name, as it does on a facts line.
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      {status && <AgentStatusMark entry={entry} />}
      {module !== undefined && moduleMark !== null && (
        <ModuleStatusMark mark={moduleMark} onMachine={module.onMachine} words="row" />
      )}
      {mcp !== null && waiting && (
        <McpServerMarks
          keys={mcp.missingKeys}
          where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
          signIn={mcp.signIn}
        />
      )}
    </span>
  );
}

/**
 * The action a plugin's server module offers, in words: Enable server module, or Ask the
 * administrator; nothing when the module runs or the viewer can do nothing about it. `variant`
 * is the caller's: a row's main action, or a quiet one on the detail's line.
 */
export function ModuleActionButton({
  entry,
  title,
  module,
  actions,
  variant = "secondary",
}: {
  entry: AgentPluginGroup;
  title: string;
  module: AgentModule | undefined;
  actions: AgentPluginActions;
  variant?: "secondary" | "ghost";
}) {
  const action = module?.mark?.action ?? null;
  if (module === undefined || action === null) return null;
  const label = action === "enable" ? S.agentPlugins.module.enable : S.agentPlugins.module.request;
  const Icon = action === "enable" ? ServerIcon : HandIcon;
  return (
    <Button
      size="sm"
      variant={variant === "secondary" ? "outline" : "ghost"}
      disabled={actions.running !== null}
      aria-label={`${label} ${title}`}
      onClick={() => actions.askModule(entry, module.status)}
    >
      {actions.running === entry.name ? <Spinner /> : <Icon aria-hidden />}
      {label}
    </Button>
  );
}

/** A plugin's actions in its detail's footer, each with its word. */
export function agentPluginActions(
  entry: AgentPluginGroup,
  title: string,
  isOwner: boolean,
  actions: AgentPluginActions,
): ReactNode[] {
  const out: ReactNode[] = [];
  const busy = actions.running === entry.name;
  const disabled = actions.running !== null;
  const action = (
    key: string,
    Icon: IconComponent,
    label: string,
    run: () => void,
    variant: "default" | "outline" | "destructive",
  ) => (
    <Button
      key={key}
      variant={variant}
      disabled={disabled}
      aria-label={`${label} ${title}`}
      onClick={run}
    >
      {busy ? <Spinner /> : <Icon aria-hidden />}
      {label}
    </Button>
  );
  if (entry.status === "available") {
    out.push(
      action("install", DownloadIcon, S.skills.install, () => actions.install(entry), "default"),
    );
    return out;
  }
  const release = actions.releaseFor(entry);
  if (
    release ||
    entry.status === "update" ||
    entry.status === "ahead" ||
    entry.status === "incomplete"
  ) {
    const label = release ? S.plugins.updatePackageTo(release.to) : reinstallLabel(entry);
    out.push(action("update", RotateCwIcon, label, () => actions.update(entry), "outline"));
  }
  if (isOwner) {
    out.push(
      action(
        "uninstall",
        Trash2Icon,
        S.skills.uninstall,
        () => actions.uninstall(entry),
        "destructive",
      ),
    );
  }
  return out;
}

/**
 * A plugin's actions on its row: Install, Update or the server module's in words, the row's main
 * action, and the owner's Uninstall in the row's menu.
 */
function rowActions(
  entry: AgentPluginGroup,
  title: string,
  isOwner: boolean,
  actions: AgentPluginActions,
  module: AgentModule | undefined,
): ReactNode {
  const busy = actions.running === entry.name;
  const disabled = actions.running !== null;
  const release = actions.releaseFor(entry);
  const worded = (Icon: IconComponent, label: string, run: () => void) => (
    <Button
      size="sm"
      variant="outline"
      disabled={disabled}
      aria-label={`${label} ${title}`}
      onClick={run}
    >
      {busy ? <Spinner /> : <Icon aria-hidden />}
      {label}
    </Button>
  );
  return (
    <>
      {entry.status === "available" &&
        worded(DownloadIcon, S.skills.install, () => actions.install(entry))}
      {(release ||
        entry.status === "update" ||
        entry.status === "ahead" ||
        entry.status === "incomplete") &&
        worded(
          RotateCwIcon,
          release ? S.plugins.updatePackageTo(release.to) : reinstallLabel(entry),
          () => actions.update(entry),
        )}
      <ModuleActionButton entry={entry} title={title} module={module} actions={actions} />
      {isOwner && entry.status !== "available" && (
        <RowMenu name={title} disabled={disabled}>
          <DropdownMenuItem variant="destructive" onClick={() => actions.uninstall(entry)}>
            <Trash2Icon aria-hidden />
            <span>{S.skills.uninstall}</span>
          </DropdownMenuItem>
        </RowMenu>
      )}
    </>
  );
}

/** The width of Update + the More menu in the longer locale (en), so the versions line up. */
const TRAILING_SLOT = "min-w-30";

export function AgentPluginRow({
  entry,
  row,
  title,
  categoryTitle,
  locale,
  installs,
  isOwner,
  actions,
  module,
  marked,
  onOpen,
}: {
  entry: AgentPluginGroup;
  /** The library's row of the plugin; undefined once it left the library. */
  row: PluginRow | undefined;
  title: string;
  /** The title of the library category the plugin is listed under, as the Plugins page names it. */
  categoryTitle: string | undefined;
  locale: "zh" | "en";
  installs: AgentInstalls | undefined;
  isOwner: boolean;
  actions: AgentPluginActions | undefined;
  /** The plugin's server module on the Agent's server, for a plugin the Agent carries that ships one. */
  module?: AgentModule | undefined;
  /** A part's puzzle just pointed here. */
  marked: boolean;
  onOpen: () => void;
}) {
  const version = rowMetaVersion(entry, row === undefined ? undefined : rowVersion(row));
  return (
    <PartRow
      leading={
        <SkillTile
          icon={row === undefined ? undefined : rowIcon(row)}
          colorIcon={row === undefined ? undefined : rowColorIcon(row)}
          name={entry.name}
          fallback={PuzzleIcon}
        />
      }
      title={title}
      titleTrail={
        <>
          <StatusWithMcp entry={entry} installs={installs} isOwner={isOwner} module={module} />
          {row !== undefined && pluginTags(row, { categoryTitle })}
        </>
      }
      description={row === undefined ? undefined : rowShortDescription(row, locale)}
      meta={version === undefined ? undefined : `v${version}`}
      trailing={actions && rowActions(entry, title, isOwner, actions, module)}
      // Installed, outdated and installable rows carry different actions ([Update][…], […],
      // [Install]); a slot as wide as Update + More keeps every version on one right edge.
      trailingSlot={actions && TRAILING_SLOT}
      onClick={onOpen}
      onBodyClick={cardBodyClick(onOpen)}
      marked={marked}
    />
  );
}
