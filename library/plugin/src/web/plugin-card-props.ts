/** What the market gives one plugin's row, and what the row asks of it. */
import type {
  PluginArt,
  PluginHoldersResponse,
  PluginItem,
} from "@prismshadow/penguin-library-plugin/types";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import type { UninstallOutcome } from "./agent-plugin-writes";
import type { BlankAgentSource } from "./blank-agent";
import type { DownloadProgress } from "./install-progress";
import type { RunLogLine } from "./install-run";
import type { InstallTarget } from "./install-target";
import type { PluginRow } from "./plugin-groups";
import type { InstallFailure } from "./plugin-install-flow";
import type { InstalledMap, LibraryUsage, PluginStatus } from "./plugin-status";
import type { UninstallStep } from "./uninstall-run";
import type { ServerCancel, ServerOutcome } from "./use-install-run";

/**
 * A write said by the surface that asked for it rather than by a toast: a failure's words go to
 * `onError`; an uninstall takes `deleteData` (the workbenches' data too) and hands its outcome to
 * `onRemoved`.
 */
export interface QuietWrite {
  quiet: true;
  onError: (why: string) => void;
  deleteData?: boolean;
  onRemoved?: (outcome: UninstallOutcome) => void;
}

export interface PluginCardProps {
  /** `row` (default): a row of its group. `featured`: an upright card. */
  layout?: "row" | "featured";
  /** `none` draws no card, only its dialogs: a detail opened by a link to a hidden card. */
  surface?: "card" | "none";
  currentAgentId?: string;
  /** Whether the detail is open, when the caller keeps it (the market: in the URL). */
  detailOpen?: boolean;
  /** The detail asks to open or close; with `detailOpen`, the caller decides. */
  onDetailOpenChange?: (open: boolean) => void;
  /** The curation's art for the plugin's package: the detail's screenshots. */
  art?: PluginArt | null;
  /**
   * Opens an app (`<agentId>/<workbench>`) of the plugin's installed on an Agent of this server;
   * absent, the detail offers no "Open".
   */
  onOpenApp?: (appId: string) => void;
  /** Opens the plugin's own options; absent for a plugin that has none for this viewer. */
  onOpenOptions?: () => void;
  row: PluginRow;
  status: PluginStatus;
  /** The Agents its Skills and hooks are on; null for a server module alone. */
  usage: LibraryUsage | null;
  categoryTitle: string;
  /** Every Agent a library plugin can go on, in the Agents page's order: the flow's Agent step. */
  targets: readonly InstallTarget[];
  /** The install location's 「新建空白 Agent」 (blank-agent.ts); absent, the location has none. */
  blankAgent?: BlankAgentSource | null;
  installed: InstalledMap;
  /** Targets whose installs are not known yet (not answered, or failed): their rows wait. */
  unknown?: ReadonlySet<string>;
  /** Targets whose installs could not be read, with the failure in words. */
  failed?: ReadonlyMap<string, string>;
  /**
   * This server has not said yet what its own Agents (or, for a module, its tables) hold: the
   * status and "used by" are placeholders rather than a guess that the answer would overturn.
   */
  pending?: boolean;
  /**
   * This server's Agents are still being read (their list, or what one of them holds): the
   * install guide cannot say where the plugin goes yet, and its Install waits for the answer.
   */
  locating?: boolean;
  /** This server's Agents could not be listed, in words: nobody says "no Agent" then. */
  agentsUnread?: string;
  /** Whether there is a current Agent for quick start to open a draft on. */
  canQuickStart: boolean;
  /** Only an admin changes what the server runs. */
  isAdmin: boolean;
  /** The reader owns the Project: the vault is theirs to write, so Set up is too. */
  isOwner: boolean;
  /** The Project the Set up form writes an Agent's vault in; null before one is chosen. */
  projectId: string | null;
  /** This row's module install or removal is running. */
  busy: boolean;
  /** The install under way is a channel download: bytes received so far, the total when known. */
  progress?: DownloadProgress | null;
  /** The step the server install under way has reached, as its stream says (api/endpoints.ts). */
  stage?: InstallStage | null;
  /** Another row's is: one at a time, so this one is held rather than queued. */
  blocked: boolean;
  /** The last server install of this row failed: why, and where it stopped. */
  failure?: InstallFailure | null;
  /** A server install of this row is written for another machine, which fetches it itself. */
  remoteInstall?: boolean;
  /** The server's `log` lines of this row's install under way, for the guide's log. */
  serverLog?: readonly RunLogLine[];
  /** Reads the library this row's plugin lands in again, while the guide waits for it. */
  onRefreshLibrary?: () => void;
  /** The failure's next steps: the Plugin Sources settings, AI config assist, and the zip import. */
  onOpenSources?: () => void;
  onConfigureWithAi?: () => void;
  onImportFile?: () => void;
  /** Batch selection mode on the Plugins page for downloading multiple plugins in one modal. */
  batchMode?: boolean;
  batchSelected?: boolean;
  onToggleBatchSelect?: () => void;
  /**
   * Installs it on the server (an admin), or enables a shipped module: the flow's step 1, which
   * says what it does, so the page asks nothing more.
   */
  onInstallServer?: () => Promise<ServerOutcome> | void;
  /** Whether this row's server install under way can still be cancelled; null until it says. */
  serverRun?: { cancellable: boolean } | null;
  /** Asks the server to cancel this row's install under way (05 「中途取消」). */
  onCancelServer?: () => Promise<ServerCancel>;
  /**
   * Takes the package out of the server's library again (an admin's): a cancelled install's undo
   * of what its server step put there. Null once it is out, else why not.
   */
  onRemoveFromLibrary?: () => Promise<string | null>;
  /** Asks an admin to install it on the server (a member). */
  onAskAdmin?: () => Promise<void>;
  /** Uninstalls it from the server (an admin; the page confirms first, naming who loses it). */
  onServerUninstall?: () => void;
  onQuickStart: (plugin: PluginItem) => void;
  /**
   * Opens a new chat with `target` for a plugin with no app to open: its quick start written into
   * the draft when it has one (never sent). Absent, a plugin without an app has no Open.
   */
  onOpenChat?: (plugin: PluginItem, target: InstallTarget) => void;
  /**
   * `key` names an install target (see {@link InstallTarget}). `report` writes without a toast
   * (see {@link QuietWrite}): the install guide and the uninstall run say it in their step lines.
   */
  onToggleInstall: (
    key: string,
    plugin: PluginItem,
    on: boolean,
    report?: QuietWrite,
  ) => Promise<boolean>;
  /**
   * An admin's per-Agent uninstall may take the plugin out of the library too, when no other
   * Agent holds it: who holds it, and the steps that remove it. Absent, it is not offered.
   */
  libraryRemoval?: {
    holders: () => Promise<PluginHoldersResponse>;
    /** `reloadLater` holds the re-reads until the dialog closes (the card would move under it). */
    steps: (deleteData: boolean, reloadLater: (reload: () => void) => void) => UninstallStep[];
  };
  onUpdateOutdated: (name: string, keys: string[]) => Promise<void>;
  /** Asks to install (true) or remove (false) the server module; the page confirms first. */
  onModuleApply: (install: boolean, updateTo?: string) => void;
  /** Package updates apply to the machine whose registry supplied the card. */
  showPackageUpdates?: boolean;
  /** An Agent's vault changed under the plugin's MCP servers (Set up saved): its servers are read again. */
  onRepair?: (() => void) | null;
  onMcpChanged: (key: string) => void;
}
