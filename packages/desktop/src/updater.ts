/**
 * Auto-update.
 *
 * electron-updater against the GitHub Releases feed the build publishes
 * (`latest*.yml` + `.blockmap` ship as Release assets). Updates surface in two places:
 * the native app-menu item with its dialogs, and the update button beside the account in
 * the shell's own window — fed over the utilityProcess port to the embedded server (main.ts pushes each
 * status fold, GET /api/desktop/update serves it). The window itself stays a plain
 * browser: the relay adds server HTTP surface, never a renderer IPC bridge.
 *
 * A check only looks: it ends in `available`, and nothing is fetched until the user says
 * so — from the Web App's update dialogs (the relayed `download` command) or from the native
 * dialog a menu-driven check ends in. Automatic checks are quiet: they run on a timer and
 * surface an offer only as the page's update button. A manual check reports every outcome (already
 * up to date / a release offered / failed), the same rule the Web App's update entry
 * follows — a manual action that answers with silence reads as broken. A web-initiated
 * check or download is manual too, but its outcomes render in the modal that asked, not
 * in dialogs: the native restart prompt follows only a download the native dialog started.
 *
 * With the automatic check off (update-prefs.ts) the timers still run and do nothing: no
 * connection opens until the user asks for a check. No request carries an id of this
 * installation (update-identity.ts).
 *
 * Release builds use Developer ID signing on macOS and Authenticode signing on Windows;
 * unsigned dry-run artifacts can still find updates, but platform trust and release
 * gates only apply to signed release builds. Linux AppImage continues without
 * code-signing for now.
 */
import { app, dialog, net, shell } from "electron";
import type { BrowserWindow } from "electron";
import electronUpdater from "electron-updater";
import type {
  DesktopUpdateStatus,
  DesktopUpdaterCommandMessage,
} from "@prismshadow/penguin-library-setting/types";
import { resolveProfile } from "./app-identity.js";
import { logLine } from "./desktop-log.js";
import { feedUrlOverride, updateSourceConfig, updateSupport } from "./update-support.js";
import {
  feedLabel,
  ossFeedUrl,
  resolveOssLatestTag,
  selectAutoUpdateFeed,
} from "./update-source.js";
import type { FetchFn } from "./update-source.js";
import { shareInstallId } from "./update-identity.js";
import { readAutoCheck, writeAutoCheck } from "./update-prefs.js";
import { initialUpdateStatus, nextUpdateStatus } from "./updater-status.js";
import type { UpdaterEvent } from "./updater-status.js";
import { WindowsUpdater, WindowsUpdateVerificationError } from "./windows-updater.js";

const autoUpdater =
  process.platform === "win32" ? new WindowsUpdater() : electronUpdater.autoUpdater;

/** First check, its choice of feed included, runs this long after the main window is shown: what the window shows comes first. */
const FIRST_CHECK_DELAY_MS = 20_000;
/** Subsequent automatic checks. */
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

const RELEASES_URL = "https://github.com/Prism-Shadow/penguin-harness/releases";
const GITHUB_FEED = {
  provider: "github" as const,
  owner: "Prism-Shadow",
  repo: "penguin-harness",
};

function log(line: string): void {
  logLine(`[updater] ${line}`);
}

// Pure over argv and isPackaged, so resolving it here again costs nothing and keeps the
// menu's enabled state (read before initUpdater) in step with the running instance.
const profile = resolveProfile({ argv: process.argv, isPackaged: app.isPackaged });
let manualCheckInFlight = false;
let downloadedVersion: string | null = null;
let downloadInFlight = false;
/** The running download was started from the native dialog: its outcomes get native dialogs too. */
let nativeDownload = false;
let nativeInstall = false;

type FeedState =
  { phase: "pending" } | { phase: "unavailable" } | { phase: "ready"; fallbackUrl: string | null };
let feedState: FeedState = { phase: "pending" };
type FeedRefreshMode = "static" | "github" | "oss" | "auto-probe";
let feedRefreshMode: FeedRefreshMode = "github";
let feedRefreshInFlight: Promise<void> | null = null;
/** The generic URL electron-updater currently points at (null = default GitHub feed). */
let activeGenericUrl: string | null = null;
/** The other pinned feed: retrying switches to it, and the pair swaps roles. */
let otherGenericUrl: string | null = null;

/** fetch for update-source.ts: Electron's proxy-aware network stack, same as updater downloads. */
const fetchForUpdateSource: FetchFn = (url, init) =>
  net.fetch(url, { headers: init.headers, signal: init.signal });

function setGenericFeed(url: string, fallbackUrl: string | null): void {
  activeGenericUrl = url;
  otherGenericUrl = fallbackUrl;
  feedState = { phase: "ready", fallbackUrl };
  autoUpdater.setFeedURL({ provider: "generic", url });
}

function setGitHubFeed(): void {
  activeGenericUrl = null;
  otherGenericUrl = null;
  feedState = { phase: "ready", fallbackUrl: null };
  autoUpdater.setFeedURL(GITHUB_FEED);
}

function switchToFallbackFeed(reason: string): boolean {
  if (downloadedVersion !== null || feedState.phase !== "ready" || feedState.fallbackUrl === null) {
    return false;
  }
  const previous = activeGenericUrl;
  const next = feedState.fallbackUrl;
  activeGenericUrl = next;
  otherGenericUrl = previous;
  feedState = { phase: "ready", fallbackUrl: null };
  autoUpdater.setFeedURL({ provider: "generic", url: next });
  log(`${feedLabel(previous ?? next)} update ${reason}; retrying ${feedLabel(next)}`);
  return true;
}

function refreshUpdateFeed(): Promise<void> {
  if (feedRefreshInFlight !== null) return feedRefreshInFlight;
  feedRefreshInFlight = refreshUpdateFeedOnce().finally(() => {
    feedRefreshInFlight = null;
  });
  return feedRefreshInFlight;
}

async function refreshUpdateFeedOnce(): Promise<void> {
  if (feedRefreshMode === "static") return;
  if (feedRefreshMode === "github") {
    setGitHubFeed();
    return;
  }

  feedState = { phase: "pending" };
  if (feedRefreshMode === "oss") {
    try {
      const tag = await resolveOssLatestTag(fetchForUpdateSource);
      if (tag === null) {
        feedState = { phase: "unavailable" };
        log(
          "PENGUIN_UPDATE_SOURCE=oss but the OSS mirror latest.json is unavailable or invalid; updates are disabled for this check.",
        );
        return;
      }
      setGenericFeed(ossFeedUrl(tag), null);
      log(`selected OSS update feed (${tag})`);
    } catch {
      feedState = { phase: "unavailable" };
      log("OSS update source selection failed; updates are disabled for this check.");
    }
    return;
  }

  try {
    const decision = await selectAutoUpdateFeed({
      fetchFn: fetchForUpdateSource,
      platform: process.platform,
      arch: process.arch,
      log,
    });
    if (decision.kind === "pinned") {
      setGenericFeed(decision.primaryUrl, decision.fallbackUrl);
      log(`selected ${feedLabel(decision.primaryUrl)} update feed`);
    } else {
      setGitHubFeed();
      log("selected GitHub update feed");
    }
  } catch (err) {
    setGitHubFeed();
    log(`update source selection failed: ${(err as Error).message}; keeping GitHub update feed.`);
  }
}

function scheduleChecks(): void {
  setTimeout(checkOnSchedule, FIRST_CHECK_DELAY_MS).unref();
  setInterval(checkOnSchedule, CHECK_INTERVAL_MS).unref();
}

function checkOnSchedule(): void {
  if (status.autoCheck === "on") void check();
}

/** The Settings switch. Turning it on looks at once rather than up to one interval later. */
export function setAutoCheck(enabled: boolean): void {
  const before = status.autoCheck;
  // Absent: this install has no updater to switch. `off-by-env`: the switch does not reach it.
  if (before !== "on" && before !== "off") return;
  try {
    writeAutoCheck(app.getPath("userData"), enabled);
  } catch (err) {
    log(`the automatic-check switch could not be saved: ${String(err)}`);
  }
  status = { ...status, autoCheck: enabled ? "on" : "off" };
  reannounceStatus();
  if (before === "off" && enabled) void check();
}

/**
 * The automatic schedule waits for the main window: the update feed is chosen over the network
 * (the OSS mirror, GitHub), and nothing of that may run while the app is launching. An app
 * started straight into the tray shows no window, so the schedule starts anyway once this
 * long has passed since the updater was wired. Whichever comes first starts it, once. A
 * "Check for Updates…" the person asks for runs whenever it is asked.
 */
const START_WITHOUT_WINDOW_MS = 10 * 60 * 1000;

let scheduleReleased = false;
let startAfterRelease: (() => void) | null = null;
let releaseFallback: ReturnType<typeof setTimeout> | null = null;

function whenWindowShown(start: () => void): void {
  if (scheduleReleased) start();
  else startAfterRelease = start;
}

/** Lets the automatic schedule start: the window was shown, or the wait for it ran out. Only the first call counts. */
function releaseSchedule(): void {
  if (scheduleReleased) return;
  scheduleReleased = true;
  if (releaseFallback !== null) clearTimeout(releaseFallback);
  releaseFallback = null;
  const start = startAfterRelease;
  startAfterRelease = null;
  start?.();
}

/** The main window is on screen: the automatic update schedule may start. */
export function noteMainWindowShown(): void {
  releaseSchedule();
}

// --- status relay (the update button's data source) ---------------------------

let status: DesktopUpdateStatus = initialUpdateStatus(app.getVersion());
let statusSeq = 0;
const statusListeners = new Set<(status: DesktopUpdateStatus) => void>();

/** Folds one event into the snapshot, stamps the seq and pushes it to every subscriber. */
function emitStatus(ev: UpdaterEvent): void {
  const { autoCheck } = status;
  status = {
    ...nextUpdateStatus(status, ev),
    ...(autoCheck !== undefined ? { autoCheck } : {}),
    seq: ++statusSeq,
  };
  for (const listener of statusListeners) listener(status);
}

/**
 * Re-pushes the current snapshot with a fresh seq — the NACK for a relayed check that
 * changes nothing (already downloading, or a build already waiting): the row's armed
 * check settles on what is, instead of waiting out its timeout.
 */
function reannounceStatus(): void {
  status = { ...status, seq: ++statusSeq };
  for (const listener of statusListeners) listener(status);
}

/**
 * Records a failure and, when the native path asked for the step that failed, tells the
 * user in a dialog: a menu-driven check, or a download started from the offer dialog.
 * Web-driven steps report through the status the modal reads.
 */
function reportUpdaterError(err: Error, step: "check" | "download" | "install"): void {
  if (step === "install") {
    downloadedVersion = null;
    // The windows are closed and the servers stopped for a swap that is not coming.
    if (installPrepared) {
      installPrepared = false;
      installGate?.restore();
    }
  }
  emitStatus({ kind: step === "install" ? "download-invalidated" : "error", message: err.message });
  const native =
    step === "check" ? manualCheckInFlight : step === "install" ? nativeInstall : nativeDownload;
  nativeInstall = false;
  if (!native) return;
  manualCheckInFlight = false;
  nativeDownload = false;
  void dialog
    .showMessageBox({
      type: "error",
      message:
        step === "check"
          ? "Could not check for updates."
          : step === "install"
            ? "Could not verify the update."
            : "Could not download the update.",
      detail: `${err.message}\n\nYou can always download the latest release manually.`,
      buttons: ["Open Releases", "OK"],
      defaultId: 1,
      cancelId: 1,
    })
    .then((r) => {
      if (r.response === 0) void shell.openExternal(RELEASES_URL);
    });
}

/**
 * What has to happen before the files are replaced, and how to come back when they are not
 * (main.ts): the update's "stop everything" step (update-drain.ts), which every install path
 * goes through — the page's restart, the native dialog's — so that no process of this
 * installation is left running for ShipIt or NSIS to trip over (#2126).
 */
export interface InstallGate {
  /** Closes the windows and stops every process of the installation; false = the install is off (the gate told the user why). */
  prepare(): Promise<boolean>;
  /** prepare succeeded but the swap did not happen: reopen the window and reconnect. */
  restore(): void;
}

let installGate: InstallGate | null = null;
/** prepare has run and the swap is pending, so a failure from here has to call restore. */
let installPrepared = false;
let installInFlight = false;

export function setInstallGate(gate: InstallGate): void {
  installGate = gate;
}

/** The one way into quitAndInstall: the gate first, and only then the swap. */
async function installDownloaded(): Promise<void> {
  if (installInFlight) return;
  installInFlight = true;
  try {
    if (installGate !== null && !(await installGate.prepare())) {
      nativeInstall = false;
      // The page's armed restart settles on what is, rather than waiting out its timeout.
      reannounceStatus();
      return;
    }
    installPrepared = installGate !== null;
    autoUpdater.quitAndInstall();
  } catch (err) {
    log(`install could not start: ${String(err)}`);
    if (installPrepared) {
      installPrepared = false;
      installGate?.restore();
    }
    reannounceStatus();
  } finally {
    installInFlight = false;
  }
}

/** Current snapshot, for the initial push after a server (re)start. */
export function getUpdaterStatus(): DesktopUpdateStatus {
  return status;
}

/** Subscribes to every status fold; returns the unsubscribe (main.ts drops it when the server child exits). */
export function onUpdaterStatus(listener: (status: DesktopUpdateStatus) => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

/**
 * Server-relayed command from the page's update modal. `check` is a manual check whose
 * outcomes render in the modal (no dialogs); a check that cannot run answers with a
 * status push instead of silence, so the modal always settles. `download` fetches the
 * release on offer — the page confirmed it before sending. `install` restarts into a
 * downloaded build — the page confirmed the interruption before sending it, and it only
 * offers the step in the `downloaded` state, so a stale frame is dropped here.
 */
export function handleUpdaterCommand(action: DesktopUpdaterCommandMessage["action"]): void {
  if (action === "download") {
    void startDownload("web");
    return;
  }
  if (action === "check") {
    const support = updateSupport({
      isPackaged: app.isPackaged,
      profile,
      platform: process.platform,
      env: process.env,
    });
    if (!support.supported) {
      emitStatus({ kind: "unsupported", reason: support.reason });
      return;
    }
    if (
      downloadedVersion !== null ||
      status.state === "downloading" ||
      status.state === "available" ||
      status.state === "checking"
    ) {
      reannounceStatus();
      return;
    }
    void check();
    return;
  }
  if (downloadedVersion === null) {
    log("install requested with nothing downloaded (stale row); ignoring");
    return;
  }
  // Same path as the dialog's "Restart now": the install gate stops every process of this
  // installation first, then quitAndInstall runs the normal quit sequence.
  nativeInstall = false;
  void installDownloaded();
}

/** Whether the "Check for Updates…" menu item should be enabled at all. */
export function updatesAvailableInThisForm(): boolean {
  return updateSupport({
    isPackaged: app.isPackaged,
    profile,
    platform: process.platform,
    env: process.env,
  }).supported;
}

/**
 * Wires the updater, and starts the automatic schedule once the main window is shown
 * ({@link noteMainWindowShown}) — or, with no window shown, once the wait for one runs out.
 * Safe to call in any form: an unsupported one (dev run, deb install) only logs why it is
 * standing down.
 */
export function initUpdater(getWindow: () => BrowserWindow | null): void {
  const support = updateSupport({
    isPackaged: app.isPackaged,
    profile,
    platform: process.platform,
    env: process.env,
  });
  if (!support.supported) {
    log(`disabled (${support.reason})`);
    emitStatus({ kind: "unsupported", reason: support.reason });
    return;
  }
  if (!scheduleReleased && releaseFallback === null) {
    releaseFallback = setTimeout(releaseSchedule, START_WITHOUT_WINDOW_MS);
    releaseFallback.unref();
  }

  shareInstallId(autoUpdater, app.getPath("userData"), log);
  status = { ...status, autoCheck: readAutoCheck(app.getPath("userData"), process.env) };
  log(`automatic checks: ${status.autoCheck}`);

  // Explicit download, explicit install: the user decides both when to fetch and when to
  // restart. Owning the download call here (rather than autoDownload) is also what lets a
  // failed package download retry the same tag on the fallback feed.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;

  autoUpdater.on("checking-for-update", () => {
    log("checking");
    emitStatus({ kind: "checking" });
  });
  autoUpdater.on("update-not-available", (info: { version: string }) => {
    log(`up to date (${info.version})`);
    emitStatus({ kind: "not-available" });
    if (manualCheckInFlight) {
      manualCheckInFlight = false;
      void dialog.showMessageBox({
        type: "info",
        message: "PenguinHarness is up to date.",
        detail: `Version ${app.getVersion()} is the latest release.`,
        buttons: ["OK"],
      });
    }
  });
  autoUpdater.on("update-available", (info: { version: string }) => {
    log(`update available: ${info.version} (offered)`);
    emitStatus({ kind: "available", version: info.version });
    if (manualCheckInFlight) {
      manualCheckInFlight = false;
      void promptDownload(info.version, getWindow());
    }
  });
  autoUpdater.on("download-progress", (p: { percent: number }) => {
    log(`downloading ${Math.round(p.percent)}%`);
    emitStatus({ kind: "progress", percent: Math.round(p.percent) });
  });
  autoUpdater.on("update-downloaded", (info: { version: string }) => {
    downloadedVersion = info.version;
    log(`downloaded: ${info.version}`);
    emitStatus({ kind: "downloaded", version: info.version });
    // Only the native path prompts: a download the page started ends in the modal's own
    // "restart to update" step, and a second prompt on top of it would be one too many.
    if (nativeDownload) {
      nativeDownload = false;
      void promptRestart(info.version, getWindow());
    }
  });
  autoUpdater.on("error", (err: Error) => {
    log(`error: ${err.message}`);
    if (err instanceof WindowsUpdateVerificationError) {
      reportUpdaterError(err, "install");
      return;
    }
    if (downloadInFlight) {
      return;
    }
    if (switchToFallbackFeed("feed unavailable")) {
      void autoUpdater.checkForUpdates().catch((retryErr: Error) => {
        log(`check failed: ${retryErr.message}`);
      });
      return;
    }
    reportUpdaterError(err, "check");
  });

  const override = feedUrlOverride(process.env);
  if (override) {
    feedRefreshMode = "static";
    setGenericFeed(override, null);
    log(`feed override: ${override}`);
    whenWindowShown(scheduleChecks);
    return;
  }

  const config = updateSourceConfig(process.env);
  if (config.invalidSource) {
    log("PENGUIN_UPDATE_SOURCE has an unsupported value; treated as auto.");
  }
  if (config.invalidProbe) {
    log("PENGUIN_UPDATE_SPEED_PROBE has an unsupported value; treated as 1.");
  }

  if (config.source === "github") {
    feedRefreshMode = "github";
    setGitHubFeed();
    log("selected GitHub update feed");
    whenWindowShown(scheduleChecks);
    return;
  }

  if (config.source === "oss") {
    feedRefreshMode = "oss";
    whenWindowShown(scheduleChecks);
    return;
  }

  if (!config.probe) {
    feedRefreshMode = "github";
    setGitHubFeed();
    log("selected GitHub update feed");
    whenWindowShown(scheduleChecks);
    return;
  }

  feedRefreshMode = "auto-probe";
  whenWindowShown(scheduleChecks);
}

async function check(): Promise<void> {
  // A waiting build ends the checking: a re-check that finds a newer release would
  // start fetching it and invalidate the downloaded package on disk while the UI still
  // points its install action at it. The user installs what they were offered; the next
  // launch checks again. A running download likewise finishes undisturbed, and a standing
  // offer stays what it is — the user takes it or leaves it; the next launch checks again.
  if (
    downloadedVersion !== null ||
    status.state === "downloading" ||
    status.state === "available"
  ) {
    return;
  }
  await refreshUpdateFeed();
  if (feedState.phase !== "ready") {
    const message =
      feedState.phase === "pending"
        ? "Update source selection is still in progress."
        : "The configured update source is unavailable.";
    log(
      `check skipped (${feedState.phase === "pending" ? "update source selection pending" : "update source unavailable"})`,
    );
    emitStatus({ kind: "error", message });
    return;
  }
  // Each fresh cycle gets its one-shot switch back (the retry path bypasses check()).
  feedState = { phase: "ready", fallbackUrl: otherGenericUrl };
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    // The error event already reported it; this catch only keeps the rejection from
    // reaching the process-level handler.
    log(`check failed: ${(err as Error).message}`);
  }
}

/**
 * The user's "download" — from the page's modal (`web`) or the native offer dialog
 * (`native`): fetches the release on offer. Anything else on offer is answered with a
 * status push (a build already waiting or downloading, or nothing offered at all — a
 * stale frame), so the asking side settles instead of waiting.
 */
async function startDownload(origin: "native" | "web"): Promise<void> {
  if (downloadedVersion !== null || downloadInFlight) {
    reannounceStatus();
    return;
  }
  if (status.state !== "available" || status.version === undefined) {
    log("download requested with nothing offered (stale frame); ignoring");
    reannounceStatus();
    return;
  }
  nativeDownload = origin === "native";
  emitStatus({ kind: "download-started", version: status.version });
  await downloadUpdateWithFallback();
}

/**
 * One download of the offered release, retried once on the other pinned feed when the
 * package fetch fails there: the retry re-checks on the fallback feed (whose `checking`
 * and same-version `available` the status fold suppresses under the running download)
 * and downloads again if it offers the release.
 */
async function downloadUpdateWithFallback(): Promise<void> {
  if (downloadedVersion !== null || downloadInFlight) return;
  downloadInFlight = true;
  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    const error = err as Error;
    if (downloadedVersion !== null) return;
    if (switchToFallbackFeed("download failed")) {
      try {
        const retryResult = await autoUpdater.checkForUpdates();
        if (retryResult !== null && retryResult.isUpdateAvailable) {
          await autoUpdater.downloadUpdate();
          return;
        }
        const message = "The fallback update source did not offer a downloadable update.";
        log(message);
        emitStatus({ kind: "error", message });
        nativeDownload = false;
      } catch (retryErr) {
        reportUpdaterError(retryErr as Error, "download");
      }
      return;
    }
    reportUpdaterError(error, "download");
  } finally {
    downloadInFlight = false;
  }
}

/** Menu action: same check, but every outcome is reported. */
export async function checkForUpdatesManually(): Promise<void> {
  if (!updatesAvailableInThisForm()) {
    const support = updateSupport({
      isPackaged: app.isPackaged,
      profile,
      platform: process.platform,
      env: process.env,
    });
    // `linux-not-appimage` covers every Linux form that is not an AppImage — a deb install,
    // but also an unpacked tree — so the wording names the rule rather than assuming dpkg.
    const detail =
      support.supported || support.reason === "dev"
        ? "This build does not update itself."
        : "Only the AppImage build updates itself on Linux. Update a package install with your package manager, or download the latest release manually.";
    await dialog.showMessageBox({ type: "info", message: "Updates are unavailable.", detail });
    return;
  }
  if (downloadedVersion !== null) {
    await promptRestart(downloadedVersion, null);
    return;
  }
  if (status.state === "downloading") {
    // check() would decline anyway; a manual action still answers (the silence rule).
    await dialog.showMessageBox({
      type: "info",
      message: "An update is downloading.",
      detail: "You will be asked to restart when it is ready.",
    });
    return;
  }
  if (status.state === "available" && status.version !== undefined) {
    // The offer stands (check() leaves it alone); a manual check re-presents it.
    await promptDownload(status.version, null);
    return;
  }
  manualCheckInFlight = true;
  await check();
  if (manualCheckInFlight && feedState.phase === "unavailable") {
    manualCheckInFlight = false;
    await dialog.showMessageBox({
      type: "error",
      message: "Could not check for updates.",
      detail: "The configured update source is unavailable. See the updater log for details.",
      buttons: ["OK"],
    });
  }
}

/**
 * "A release is available" prompt for the native path. Downloading is the user's call
 * here exactly as it is in the Web App's modal; a "Later" leaves the offer standing.
 */
async function promptDownload(version: string, parent: BrowserWindow | null): Promise<void> {
  const options = {
    type: "info" as const,
    message: `Version ${version} is available.`,
    detail:
      "Download it now? PenguinHarness keeps running while it downloads, and you will be asked to restart when it is ready.",
    buttons: ["Download", "Later"],
    defaultId: 0,
    cancelId: 1,
  };
  const result = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options);
  if (result.response !== 0) return;
  await startDownload("native");
}

/** "Ready to install" prompt; restarting is the only path that swaps the app. */
async function promptRestart(version: string, parent: BrowserWindow | null): Promise<void> {
  const options = {
    type: "info" as const,
    message: `Version ${version} is ready to install.`,
    detail: "PenguinHarness will restart to finish updating. Running tasks will be interrupted.",
    buttons: ["Restart now", "Later"],
    defaultId: 0,
    cancelId: 1,
  };
  const result = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options);
  if (result.response !== 0) return;
  // The install gate stops every process of this installation first (installDownloaded).
  nativeInstall = true;
  void installDownloaded();
}
