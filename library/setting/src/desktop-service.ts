/**
 * The desktop shell's side of this server: whatever the shell can do that neither the page nor
 * the server can — client updates, the tray icon, the Workspace picker's macOS folder access,
 * the Privacy & Security pane, a second window, the host commands of the command palette — and
 * the graceful stop the shell asks for.
 *
 * There is no desktop mode. The server is the same whoever started it — the desktop app,
 * `penguin server|web`, a launchd or cron job — and the shell is an ordinary client of it: it
 * signs in with a session it mints into the data root (`via = desktop`) and opens the desktop
 * link, a WebSocket (desktop-link.ts) carrying the same frames the utilityProcess port used
 * to. This service holds what the link carries: the shell's last pushes, read by the page at
 * GET /api/desktop/update and /api/desktop/tray, and the senders its commands go out through.
 * While no shell is linked every request answers false (the routes say 503
 * `shell_unreachable`) and every push the last shell made is forgotten, so a page never acts
 * on the state of a shell that has gone.
 *
 * The window itself stays a plain browser — every capability flows through this HTTP surface,
 * never a renderer IPC bridge.
 */
import type {
  DesktopFolderAccessResult,
  DesktopPrivacyPane,
  DesktopTrayPatch,
  DesktopTrayStatus,
  DesktopUpdateStatus,
  DesktopUpdaterCommandMessage,
  HostCommand,
  HostCommandOffer,
} from "./types.js";
import { LEGACY_HOST_COMMANDS } from "./types.js";

/** What the page may ask the shell's updater to do (the relayed command's `action`). */
export type UpdaterCommand = DesktopUpdaterCommandMessage["action"];

export class DesktopService {
  private shutdownHandler: (() => void) | null = null;
  private linkedShell = false;

  /** Whether a desktop shell is linked right now (desktop-link.ts reports it). */
  isLinked(): boolean {
    return this.linkedShell;
  }

  /**
   * desktop-link.ts reports a shell arriving or leaving. Leaving forgets everything the shell
   * pushed: the next shell pushes its own state when it links, and until then the page reads
   * "nothing known" rather than a departed shell's updater or tray.
   */
  setLinked(linked: boolean): void {
    this.linkedShell = linked;
    if (!linked) {
      this.updateStatus = null;
      this.trayStatus = null;
      this.offers = [];
    }
  }

  /** index.ts registers the actual graceful-shutdown trigger after assembly. */
  onShutdownRequest(handler: () => void): void {
    this.shutdownHandler = handler;
  }

  /** Invoked by the shutdown route; false when no handler is registered (tests). */
  requestShutdown(): boolean {
    if (!this.shutdownHandler) return false;
    this.shutdownHandler();
    return true;
  }

  // --- client-update relay ---------------------------------------------------

  private updateStatus: DesktopUpdateStatus | null = null;
  private updateCommandSender: ((action: UpdaterCommand) => void) | null = null;

  /** Latest shell snapshot; null until the shell's first push lands. */
  getUpdateStatus(): DesktopUpdateStatus | null {
    return this.updateStatus;
  }

  /** index.ts stores each shell push here (already validated at the message port). */
  setUpdateStatus(status: DesktopUpdateStatus): void {
    this.updateStatus = status;
  }

  /** index.ts registers the message-port sender; wired once, at startup, to the desktop link. */
  onUpdateCommand(sender: (action: UpdaterCommand) => void): void {
    this.updateCommandSender = sender;
  }

  /** Invoked by the update routes; false while no shell is linked. */
  requestUpdateCommand(action: UpdaterCommand): boolean {
    if (!this.linkedShell || !this.updateCommandSender) return false;
    this.updateCommandSender(action);
    return true;
  }

  private autoCheckSender: ((enabled: boolean) => void) | null = null;

  /** index.ts registers the message-port sender; wired once, at startup, to the desktop link. */
  onUpdateAutoCheck(sender: (enabled: boolean) => void): void {
    this.autoCheckSender = sender;
  }

  /** Invoked by the auto-check route; false while no shell is linked. */
  requestUpdateAutoCheck(enabled: boolean): boolean {
    if (!this.linkedShell || !this.autoCheckSender) return false;
    this.autoCheckSender(enabled);
    return true;
  }

  // --- tray-icon relay -------------------------------------------------------

  private trayStatus: DesktopTrayStatus | null = null;
  private trayCommandSender: ((patch: DesktopTrayPatch) => void) | null = null;

  /** Latest shell push; null until the shell's first one lands (the page then reads it as on). */
  getTrayStatus(): DesktopTrayStatus | null {
    return this.trayStatus;
  }

  /** index.ts stores each shell push here (already validated at the message port). */
  setTrayStatus(status: DesktopTrayStatus): void {
    this.trayStatus = status;
  }

  /** index.ts registers the message-port sender; wired once, at startup, to the desktop link. */
  onTrayCommand(sender: (patch: DesktopTrayPatch) => void): void {
    this.trayCommandSender = sender;
  }

  /** Invoked by the tray route; false while no shell is linked. */
  requestTrayCommand(patch: DesktopTrayPatch): boolean {
    if (!this.linkedShell || !this.trayCommandSender) return false;
    this.trayCommandSender(patch);
    return true;
  }

  // --- macOS folder-access relay ----------------------------------------------

  private folderAccessSender: FolderAccessSender | null = null;
  private privacySettingsSender: ((pane: DesktopPrivacyPane) => void) | null = null;

  /** index.ts registers the message-port request; wired once, at startup, to the desktop link. */
  onFolderAccessRequest(sender: FolderAccessSender): void {
    this.folderAccessSender = sender;
  }

  /**
   * Invoked by the dirs access route: has the shell read `path` in the app's own name. Null
   * while no shell is linked; the promise resolves null when the shell
   * does not answer in time.
   */
  requestFolderAccess(path: string): Promise<DesktopFolderAccessResult | null> | null {
    if (!this.linkedShell) return null;
    return this.folderAccessSender?.(path) ?? null;
  }

  /** index.ts registers the message-port sender; wired once, at startup, to the desktop link. */
  onPrivacySettingsCommand(sender: (pane: DesktopPrivacyPane) => void): void {
    this.privacySettingsSender = sender;
  }

  /** Invoked by the privacy-settings route; false while no shell is linked. */
  requestPrivacySettings(pane: DesktopPrivacyPane): boolean {
    if (!this.linkedShell || !this.privacySettingsSender) return false;
    this.privacySettingsSender(pane);
    return true;
  }

  // --- host commands offered to the page -------------------------------------
  //
  // The host's list, as the host wrote it: ids this server does not interpret, each with the
  // words to show. Judging them against a list of its own would put this server between a
  // shell and a page that both understand a command it does not.
  private offers: HostCommandOffer[] = [];
  private commandSender: ((command: string) => void) | null = null;

  /** Everything the host offers, in the host's words. */
  getCommandOffers(): HostCommandOffer[] {
    return this.offers;
  }

  /**
   * The offered ids the legacy page knows — the pinned `LEGACY_HOST_COMMANDS`, not this
   * build's own vocabulary: a page older than `offers` looks every id up in a table of its
   * own and throws on a miss, so a new id rides in `offers` alone until that page is gone.
   */
  getCommands(): HostCommand[] {
    return this.offers
      .map((offer) => offer.command)
      .filter((command): command is HostCommand =>
        (LEGACY_HOST_COMMANDS as readonly string[]).includes(command),
      );
  }

  setCommands(offers: HostCommandOffer[]): void {
    this.offers = offers;
  }

  onCommand(sender: (command: string) => void): void {
    this.commandSender = sender;
  }

  /** True once handed to the host. Whether the id is one to run is the caller's check: it is the host's word (`getCommandOffers`), not this service's. */
  requestCommand(command: string): boolean {
    if (!this.linkedShell || !this.commandSender) return false;
    this.commandSender(command);
    return true;
  }

  // --- window relay ------------------------------------------------------------

  private openWindowSender: (() => void) | null = null;

  /** index.ts registers the message-port sender; wired once, at startup, to the desktop link. */
  onOpenWindowCommand(sender: () => void): void {
    this.openWindowSender = sender;
  }

  /** Invoked by the window route; false while no shell is linked. */
  requestOpenWindow(): boolean {
    if (!this.linkedShell || !this.openWindowSender) return false;
    this.openWindowSender();
    return true;
  }
}

/** Asks the shell to read one folder; resolves with its answer, or null when none came in time. */
export type FolderAccessSender = (path: string) => Promise<DesktopFolderAccessResult | null>;
