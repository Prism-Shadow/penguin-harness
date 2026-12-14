/**
 * Settings › Server › Backup & move's state: the backup under way or the last one (with the
 * folder the dialog proposes), and the restore's side the host keeps — the last restore's report,
 * the schedules and bots waiting to be enabled, the data roots moved aside.
 *
 * - The page reads both when it opens, and whether this is the desktop app's window, which alone may
 *   show a file in the file manager. A backup's every change arrives as a `backup_job` event on
 *   the user channel, so progress moves without polling, on every admin's page at once; an event
 *   for an older backup than the one on screen is dropped.
 * - The restore's side is the host's: a server without it (an older host) answers 404, and the
 *   page then simply has no restore report to show.
 * - Each write answers the restore's new state, which replaces the old one.
 *
 * A vanilla store with its async actions, so its behaviour runs in Node against the fetch fake.
 */
import { createStore } from "zustand/vanilla";
import { ApiError, apiErrorText } from "@prismshadow/penguin-web-plugin";
import type {
  BackupJob,
  BackupJobEvent,
  BackupRevealRequest,
  BackupStartRequest,
  BackupStatus,
  RestoreEnableRequest,
  RestoreState,
} from "../types";
import * as api from "./api";

export interface BackupPageState {
  status: BackupStatus | null;
  loadError: string | null;
  /** This window may show a file in the file manager: the desktop app's own. */
  canReveal: boolean;
  /** Null until read, and when the host has no restore routes. */
  restore: RestoreState | null;
  /** A restore write under way: its buttons wait. */
  restoreBusy: boolean;
}

export interface BackupPageActions {
  load: () => Promise<void>;
  /** Reads the restore's side again (after the desktop app's restore, say). */
  loadRestore: () => Promise<void>;
  /** Takes a backup's new state (an event, or an answer). */
  applyJob: (job: BackupJob) => void;
  /** Starts a backup; the error is thrown for the dialog to show. */
  start: (body: BackupStartRequest) => Promise<BackupJob>;
  cancel: () => Promise<void>;
  reveal: (body: BackupRevealRequest) => Promise<void>;
  enable: (body: RestoreEnableRequest) => Promise<void>;
  dismissReport: () => Promise<void>;
  deleteAside: (name: string) => Promise<boolean>;
}

export type BackupPageStore = ReturnType<typeof createBackupPageStore>;

/** Whether `ev` is a backup's change on the user channel. */
export function isBackupJobEvent(ev: { type: string }): ev is BackupJobEvent {
  return ev.type === "backup_job" && typeof (ev as Partial<BackupJobEvent>).job === "object";
}

/** Whether `next` is the backup on screen, or a newer one. */
function supersedes(next: BackupJob, current: BackupJob | null): boolean {
  if (current === null || next.id === current.id) return true;
  return next.startedAt >= current.startedAt;
}

export function createBackupPageStore(
  onError: (message: string, error: unknown) => void = () => undefined,
) {
  return createStore<BackupPageState & BackupPageActions>((set, get) => {
    const fail = (err: unknown) => onError(apiErrorText(err), err);
    const restoreWrite = async (write: () => Promise<RestoreState>) => {
      set({ restoreBusy: true });
      try {
        set({ restore: await write() });
      } catch (err) {
        fail(err);
      } finally {
        set({ restoreBusy: false });
      }
    };
    return {
      status: null,
      loadError: null,
      canReveal: false,
      restore: null,
      restoreBusy: false,

      load: async () => {
        set({ loadError: null });
        const [status] = await Promise.all([
          api.getBackupStatus().then(
            (s) => s,
            (err: unknown) => {
              set({ loadError: apiErrorText(err) });
              return null;
            },
          ),
          get().loadRestore(),
          api.getSessionKind().then(
            (kind) => set({ canReveal: kind === "desktop" }),
            () => undefined,
          ),
        ]);
        if (status !== null) {
          const shown = get().status?.job ?? null;
          // An event that arrived while the read was out is newer than the read's answer.
          const job =
            shown !== null && status.job !== null && !supersedes(status.job, shown)
              ? shown
              : status.job;
          set({ status: { ...status, job } });
        }
      },

      loadRestore: async () => {
        try {
          set({ restore: await api.getRestoreState() });
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) fail(err);
        }
      },

      applyJob: (job) => {
        const status = get().status;
        if (status === null) return;
        if (!supersedes(job, status.job)) return;
        set({ status: { ...status, job } });
      },

      start: async (body) => {
        const { job } = await api.startBackup(body);
        get().applyJob(job);
        return job;
      },

      cancel: async () => {
        try {
          const { job } = await api.cancelBackup();
          if (job !== null) get().applyJob(job);
        } catch (err) {
          fail(err);
        }
      },

      reveal: async (body) => {
        try {
          await api.revealBackup(body);
        } catch (err) {
          fail(err);
        }
      },

      enable: (body) => restoreWrite(() => api.enableRestored(body)),

      dismissReport: () => restoreWrite(() => api.dismissRestoreReport()),

      deleteAside: async (name) => {
        set({ restoreBusy: true });
        try {
          set({ restore: await api.deleteRestoreAside(name) });
          return true;
        } catch (err) {
          fail(err);
          return false;
        } finally {
          set({ restoreBusy: false });
        }
      },
    };
  });
}
