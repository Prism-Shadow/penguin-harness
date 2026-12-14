/**
 * Settings › Server › Backup & move's state: the backup under way or the last one (with the
 * folder the dialog proposes), automatic backups' settings and runs, and the restore's side the
 * host keeps — the last restore's report, the schedules and bots waiting to be enabled, the data
 * roots moved aside.
 *
 * - The page reads both when it opens, and whether this is the desktop app's window, which alone may
 *   show a file in the file manager. A backup's every change arrives as a `backup_job` event on
 *   the user channel, so progress moves without polling, on every admin's page at once; an event
 *   for an older backup than the one on screen is dropped.
 * - Automatic backups' every change (a save, a run starting or ending) arrives as a
 *   `backup_schedule` event the same way. A backup made by hand that finishes reads them again:
 *   it may be the first, which the page answers by suggesting them.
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
  BackupScheduleEvent,
  BackupScheduleRequest,
  BackupScheduleStatus,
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
  /** Automatic backups; null until read. */
  schedule: BackupScheduleStatus | null;
  /** Counts the suggestion's «Turn on» presses: the section turns its switch on at each. */
  scheduleTurnOn: number;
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
  loadSchedule: () => Promise<void>;
  /** Takes automatic backups' new state (an event, or an answer). */
  applySchedule: (status: BackupScheduleStatus) => void;
  /** Saves automatic backups' settings; the error is thrown for the form to show. */
  saveSchedule: (body: BackupScheduleRequest) => Promise<BackupScheduleStatus>;
  dismissSuggestion: () => Promise<void>;
  /** The suggestion's «Turn on»: the section's switch goes on, to be saved. */
  turnOnSchedule: () => void;
}

export type BackupPageStore = ReturnType<typeof createBackupPageStore>;

/** Whether `ev` is a backup's change on the user channel. */
export function isBackupJobEvent(ev: { type: string }): ev is BackupJobEvent {
  return ev.type === "backup_job" && typeof (ev as Partial<BackupJobEvent>).job === "object";
}

/** Whether `ev` is automatic backups' change on the user channel. */
export function isBackupScheduleEvent(ev: { type: string }): ev is BackupScheduleEvent {
  return (
    ev.type === "backup_schedule" && typeof (ev as Partial<BackupScheduleEvent>).status === "object"
  );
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
      schedule: null,
      scheduleTurnOn: 0,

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
          get().loadSchedule(),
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
        const was = status.job;
        set({ status: { ...status, job } });
        if (job.state === "done" && !(was?.id === job.id && was.state === "done")) {
          void get().loadSchedule();
        }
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

      loadSchedule: async () => {
        try {
          set({ schedule: await api.getBackupSchedule() });
        } catch (err) {
          // A server without automatic backups (an older plugin) has no section to show.
          if (!(err instanceof ApiError && err.status === 404)) fail(err);
        }
      },

      applySchedule: (schedule) => set({ schedule }),

      saveSchedule: async (body) => {
        const schedule = await api.saveBackupSchedule(body);
        set({ schedule });
        return schedule;
      },

      dismissSuggestion: async () => {
        try {
          set({ schedule: await api.dismissBackupSuggestion() });
        } catch (err) {
          fail(err);
        }
      },

      turnOnSchedule: () => set({ scheduleTurnOn: get().scheduleTurnOn + 1 }),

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
