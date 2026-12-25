/**
 * The live update flow: the store behind Settings › General's update card (whether the page is on
 * screen), the update button beside the account, and the actions they call. `update-flow.ts`
 * holds the pure state machine; this file feeds it from the shared caches (`use-version-info.ts`
 * for the server release, `use-desktop-update.ts` for the shell's snapshot) and runs the
 * requests. Opening the page runs no check of its own: the update card shows what is already
 * known — the check the app layout runs on load, or the last manual one — and its "check for
 * updates" button forces a fresh one.
 *
 * Everything the flow adds of its own is module level (a zustand vanilla store): the page may be
 * left mid-download and opened again from another surface, and the outcome of a request has to
 * reach the user wherever they are — on the About page when it is on screen, as a toast
 * otherwise. One owner drives the polling and the toasts: `UpdateFlowOwner`, mounted once by the
 * app layout. Every other consumer is passive (`useUpdateFlow`), reading the same stores through
 * subscriptions.
 */
import { useEffect, useRef } from "react";
import { createStore, useStore } from "zustand";
import type { UpdateJobStatus } from "@prismshadow/penguin-server/api";
import { toastInfo, toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "../api/endpoints";
import { S } from "./strings";
import { apiErrorText } from "./api-error";
import {
  clientFlow,
  releaseFlow,
  updateModeFor,
  type FlowLocal,
  type UpdateFlow,
  type UpdateMode,
} from "./update-flow";
import {
  forceUpdateCheck,
  getVersionInfo,
  updateCheckOutcome,
  useVersionInfo,
} from "./use-version-info";
import {
  getDesktopUpdateStatus,
  isClientCheckPending,
  isDesktopLinked,
  isDesktopUpdatePolling,
  onClientCheckSettle,
  refreshDesktopUpdate,
  requestClientCheck,
  requestClientDownload,
  requestClientInstall,
  useDesktopUpdate,
} from "./use-desktop-update";
import { useAuth } from "../state/auth";
import { toldFailure } from "./failure";
import { toastApiError, toastFailure } from "./toast-api-error";
import { requestSettings } from "./settings-request";

/** How often the running self-update job is asked where it is. */
const JOB_POLL_MS = 1_000;
/** How often the page asks whether the restarted server is back. */
const RESTART_POLL_MS = 1_000;
/**
 * A restart that has not come back by then is reported; the page stops waiting. In the shell's
 * window the same deadline catches the restart that never starts: the window is meant to go away
 * with the app, so a page still here this long after asking means the shell did not quit.
 */
const RESTART_TIMEOUT_MS = 90_000;

interface FlowState extends FlowLocal {
  /** Set by the owner from the session; actions read it to pick the backend. */
  mode: UpdateMode;
  isAdmin: boolean;
  /** Settings › General is on screen: outcomes render in its update card instead of toasting. */
  aboutOpen: boolean;
  /** The server's self-update job as last polled (release mode). */
  job: UpdateJobStatus | null;
  /** Snapshot at a client install click; identity also fences late HTTP failures. */
  clientInstallRequest: { seq: number | null } | null;
}

const store = createStore<FlowState>(() => ({
  mode: "release",
  isAdmin: false,
  aboutOpen: false,
  checking: false,
  downloadRequested: false,
  restart: "none",
  job: null,
  clientInstallRequest: null,
}));

/** The flow for the current caches and local state — the one computation every surface renders. */
function currentFlow(): UpdateFlow {
  const s = store.getState();
  // The armed client check is the shell store's own flag: it spins the flow until the
  // shell's `checking` frame lands, exactly as `checking` does for the release lookup.
  if (s.mode === "client") {
    return clientFlow(
      getDesktopUpdateStatus(),
      { ...s, checking: isClientCheckPending() },
      isDesktopLinked(),
    );
  }
  const { version, update } = getVersionInfo();
  return releaseFlow({ version, update, job: s.job, isAdmin: s.isAdmin }, s);
}

/** Outcomes that land while About is not on screen are toasted; on screen, its card shows them. */
function quiet(): boolean {
  return store.getState().aboutOpen;
}

/** Where Settings › General opens: its top, or scrolled to the release notes. */
export type AppInfoSection = "top" | "notes";

/**
 * Opens Settings › General, which holds what the App info dialog did — at its top, or at the
 * release notes (the post-update notice's "See what's new"). No check starts: the update card
 * shows what is already known.
 */
export function openAppInfo(section: AppInfoSection = "top"): void {
  requestSettings(
    section === "notes" ? { section: "about", anchor: "release-notes" } : { section: "about" },
  );
}

/** The update button: Settings › General, at the update card (it absorbed the update dialog). */
export function openUpdateDialog(): void {
  requestSettings({ section: "general", anchor: "updates" });
}

/** While Settings › General is mounted: its update card shows outcomes, and the shell is polled. */
export function useAboutOpen(): void {
  useEffect(() => {
    store.setState({ aboutOpen: true });
    return () => store.setState({ aboutOpen: false });
  }, []);
}

/** The not-connected line's Retry: asks the server again whether a desktop app has linked. */
export function retryDesktopLink(): void {
  refreshDesktopUpdate();
}

/** Whether that ask is on the wire. */
export function desktopLinkRetrying(): boolean {
  return isDesktopUpdatePolling();
}

export async function checkForUpdates(): Promise<void> {
  const s = store.getState();
  if (s.checking) return;
  if (s.mode === "client") {
    await requestClientCheck();
    return;
  }
  store.setState({ checking: true });
  try {
    const res = await forceUpdateCheck();
    const outcome = updateCheckOutcome(res);
    if (quiet()) return;
    if (outcome.kind === "disabled") toastInfo(S.update.checkDisabled);
    else if (outcome.kind === "failed")
      updateFailed(S.update.checkFailed, "check", null, res.error);
    else if (outcome.kind === "found") toastSuccess(S.update.foundNew(outcome.latestVersion));
    else toastSuccess(S.update.upToDate);
  } catch (e) {
    if (!quiet()) toastApiError(e);
  } finally {
    store.setState({ checking: false });
  }
}

/**
 * An update step that failed, in a toast with its report: the step, its code when it has one,
 * and the updater's own words or its output's tail when it has them.
 */
function updateFailed(
  text: string,
  step: string,
  detail: string | null | undefined,
  code?: string,
): void {
  toastFailure(
    toldFailure(text, {
      what: "an update failed",
      ...(code !== undefined ? { code } : {}),
      facts: [["Step", step]],
      detail: detail ?? null,
    }),
  );
}

/** The user's confirmation: fetch (and, on a server, install) the offered release. */
export async function downloadUpdate(): Promise<void> {
  const s = store.getState();
  if (s.downloadRequested) return;
  store.setState({ downloadRequested: true, restart: "none", clientInstallRequest: null });
  try {
    if (s.mode === "client") {
      await requestClientDownload();
      // The snapshot takes over from here (see the owner effect); the local flag only bridges
      // the gap until the shell's `downloading` frame lands.
      return;
    }
    // The status the POST answers with is the whole truth from here on — including a run
    // that is already over (no CLI to run answers `done`/`unsupported` at once). Keeping
    // the local flag past it would render `downloading` forever: releaseFlow reads the
    // flag before the finished job, and only a RUNNING job is ever polled.
    const job = await api.startUpdateJob();
    store.setState({ job, downloadRequested: false });
  } catch (e) {
    toastApiError(e, { text: S.update.requestFailed(apiErrorText(e)), what: "an update failed" });
    store.setState({ downloadRequested: false });
  }
}

/** The user's "restart and update". */
export async function installUpdate(): Promise<void> {
  const s = store.getState();
  if (s.mode === "client") {
    if (s.clientInstallRequest !== null) return;
    const request = { seq: getDesktopUpdateStatus()?.seq ?? null };
    // Arm before POST: a verification error can arrive before its acknowledgement.
    store.setState({ restart: "requested", clientInstallRequest: request });
    try {
      await requestClientInstall();
    } catch (e) {
      if (store.getState().clientInstallRequest !== request) return;
      store.setState({ restart: "none", clientInstallRequest: null });
      toastApiError(e, { text: S.update.requestFailed(apiErrorText(e)), what: "an update failed" });
    }
    return;
  }
  try {
    const res = await api.restartServer();
    store.setState({ restart: res.restarting ? "requested" : "manual" });
  } catch (e) {
    toastApiError(e, { text: S.update.requestFailed(apiErrorText(e)), what: "an update failed" });
  }
}

/** Passive read of the flow, for the update button, the About page and the App info row. */
export function useUpdateFlow(): {
  mode: UpdateMode;
  flow: UpdateFlow;
  isAdmin: boolean;
  /**
   * The running version, for About's identity row and the menu row's chip: the shell's own in
   * its window, the server's otherwise.
   */
  currentVersion: string | null;
} {
  const state = useStore(store);
  const { version } = useVersionInfo(false);
  useDesktopUpdate(false, false);
  return {
    mode: state.mode,
    flow: currentFlow(),
    isAdmin: state.isAdmin,
    currentVersion:
      state.mode === "client"
        ? (getDesktopUpdateStatus()?.appVersion ?? version?.version ?? null)
        : (version?.version ?? null),
  };
}

/**
 * The one owner: sets the mode from the session, drives the shell polling while About is on
 * screen or something moves, polls the running job, waits out a restart, and toasts the
 * outcomes that land while About is not on screen. Mounted once, by the app layout
 * (`UpdateFlowOwner`).
 */
export function useUpdateFlowOwner(): void {
  const { user, sessionVia } = useAuth();
  const mode = updateModeFor({ sessionVia });
  const isAdmin = user?.isAdmin === true;
  useEffect(() => {
    store.setState({ mode, isAdmin });
  }, [mode, isAdmin]);

  const state = useStore(store);
  // A run still in flight from before this page load (or from another tab): "continue in
  // background" has to survive a reload, and only the server knows what is running. A
  // FINISHED run is deliberately not adopted — its outcome was already reported where it
  // was started, and resurrecting it here would answer every later page load with a stale
  // failure instead of the release still on offer. Admin-only (so is the endpoint), once
  // per mount; a failure leaves the flow on the check, which it would have shown anyway.
  useEffect(() => {
    if (mode !== "release" || !isAdmin) return;
    void api
      .getUpdateJob()
      .then((job) => {
        if (job.state === "running" && store.getState().job === null) store.setState({ job });
      })
      .catch(() => undefined);
  }, [mode, isAdmin]);

  // The shell's snapshot: polled while About is on screen, and on its own while a check or
  // download moves (use-desktop-update's own rule), so a download that outlives the page
  // still reports through the update button. One passive refresh on load shows the button for
  // a release offered or downloaded before this page opened.
  const { status } = useDesktopUpdate(
    mode === "client",
    state.aboutOpen || state.clientInstallRequest !== null,
  );
  useEffect(() => {
    if (mode === "client") refreshDesktopUpdate();
  }, [mode]);

  // An acknowledged install can still fail its final trust check. A fresh failure
  // ends the restart wait; stale snapshots from before the click do not.
  useEffect(() => {
    const request = state.clientInstallRequest;
    if (mode !== "client" || request === null || status?.state !== "error") return;
    if (request.seq !== null && status.seq !== undefined && status.seq <= request.seq) return;
    if (store.getState().clientInstallRequest !== request) return;
    store.setState({ restart: "none", clientInstallRequest: null });
    if (!quiet()) {
      updateFailed(
        status.message ? S.update.clientUpdateFailed(status.message) : S.update.checkFailed,
        "install on this computer",
        status.message,
      );
    }
  }, [mode, state.clientInstallRequest, status]);

  // A settled client check reports on the About page when it is on screen, as a toast otherwise.
  useEffect(() => {
    onClientCheckSettle((settle) => {
      if (quiet()) return;
      switch (settle.kind) {
        case "up-to-date":
          toastSuccess(S.update.upToDate);
          break;
        case "found":
          toastSuccess(
            settle.version !== null ? S.update.foundNew(settle.version) : S.update.foundNewUnnamed,
          );
          break;
        case "ready":
          toastSuccess(S.update.readyToast(settle.version));
          break;
        case "unsupported":
          toastInfo(
            settle.reason === "linux-not-appimage"
              ? S.update.unsupportedNonAppImage
              : S.update.unsupportedDev,
          );
          break;
        default:
          updateFailed(
            settle.message !== null
              ? S.update.clientUpdateFailed(settle.message)
              : S.update.checkFailed,
            "check on this computer",
            settle.message,
          );
      }
    });
  }, []);

  // The download request's bridge: once the shell reports the download (or anything else —
  // a stale frame answers with a re-announce), the local flag has done its job.
  const requestSeq = useRef<number | null>(null);
  useEffect(() => {
    if (mode !== "client") return;
    if (state.downloadRequested) {
      // -1 stands in for a snapshot without a seq (only the shell's very first frame): any
      // later frame carries one, so it still reads as movement.
      const seq = status?.seq ?? -1;
      if (requestSeq.current === null) requestSeq.current = seq;
      else if (seq !== requestSeq.current || status?.state === "downloading") {
        requestSeq.current = null;
        store.setState({ downloadRequested: false });
      }
    } else {
      requestSeq.current = null;
    }
  }, [mode, state.downloadRequested, status]);

  // The running self-update job (release mode): polled until it ends. A finished install is not
  // toasted — the update button turns to its restart step — but a failure or a refusal is, when
  // About is not on screen.
  const running = mode === "release" && state.job?.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void api
        .getUpdateJob()
        .then((job) => {
          // Only the tick that sees the run end announces it: a slow earlier tick landing
          // afterwards must not toast a second time.
          const wasRunning = store.getState().job?.state === "running";
          store.setState({ job, downloadRequested: false });
          if (!wasRunning || job.state !== "done" || job.result === undefined || quiet()) return;
          if (job.result.status === "failed")
            updateFailed(S.update.failedToast, "server update", job.result.output);
          else if (job.result.status === "unsupported") toastInfo(S.update.unsupportedToast);
        })
        .catch(() => {
          // Transient: the next tick asks again (the job keeps running on the server).
        });
    }, JOB_POLL_MS);
    return () => clearInterval(timer);
  }, [running]);

  // The restart (release mode): the server goes down and comes back on the new release;
  // the page reloads once it answers again — after having seen it gone, or with another
  // version — and gives up after a while with a hint.
  const restarting = mode === "release" && state.restart === "requested";
  useEffect(() => {
    if (!restarting) return;
    const before = getVersionInfo().version?.version ?? null;
    const startedAt = Date.now();
    let sawDown = false;
    const giveUp = (): void => {
      store.setState({ restart: "manual" });
      updateFailed(S.update.restartTimedOut, "restart", null);
    };
    const timer = setInterval(() => {
      // The deadline is checked on every tick, not only on a failed one. A poll that keeps
      // SUCCEEDING is the case that hangs: the restart window fell between two ticks and
      // the relaunched server reports the same version (the update was already installed,
      // so `penguin update` only reinstalled it), or the restart never happened at all —
      // `sawDown` then stays false and nothing here would ever end the wait.
      if (Date.now() - startedAt > RESTART_TIMEOUT_MS) {
        giveUp();
        return;
      }
      void api
        .getVersion()
        .then((res) => {
          if (sawDown || (before !== null && res.version !== before)) window.location.reload();
        })
        .catch(() => {
          sawDown = true;
        });
    }, RESTART_POLL_MS);
    return () => clearInterval(timer);
  }, [restarting]);

  // The restart (client mode): the shell quits into the new build and this window goes with
  // it, so nothing here ever sees the restart finish — only the one that never happens. Left
  // alone, that one spins for as long as the window stays open; after the deadline the flow
  // goes back to the restart step, which says so and can ask again.
  const clientRestarting = mode === "client" && state.restart === "requested";
  useEffect(() => {
    if (!clientRestarting) return;
    const timer = setTimeout(() => {
      store.setState({ restart: "manual", clientInstallRequest: null });
      updateFailed(S.update.restartTimedOutClient, "restart on this computer", null);
    }, RESTART_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [clientRestarting]);
}

/** The flow's one owner as a component, mounted once by the app layout. */
export function UpdateFlowOwner(): null {
  useUpdateFlowOwner();
  return null;
}
