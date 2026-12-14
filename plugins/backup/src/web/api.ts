/**
 * Backup & move's endpoint wrappers over the face's `apiFetch`, so they run on the Web App's
 * transport (and its test and gallery stand-ins) without importing the Web App. The component
 * gallery's mock coverage check walks this module beside the app's own `api/endpoints.ts`.
 *
 * The backup is this plugin's (`/api/admin/backup*`); the last restore's report, the paused
 * schedules and bots and the data roots moved aside are the host's (`/api/admin/restore*`), since
 * restoring is a platform step. Every one is this server's: the page is about the data root of the
 * server it is served by, never a connected machine's.
 */
import { apiFetch } from "@prismshadow/penguin-web-plugin";
import type {
  BackupJob,
  BackupMeasureResponse,
  BackupRevealRequest,
  BackupScheduleRequest,
  BackupScheduleStatus,
  BackupStartRequest,
  BackupStatus,
  RestoreEnableRequest,
  RestoreState,
} from "../types";

/** The backup under way or the last one, and the folder the dialog proposes. */
export const getBackupStatus = () => apiFetch<BackupStatus>("/api/admin/backup", { server: null });

/**
 * How this window signed in: the desktop app's own window (`desktop`) may show a file in the file
 * manager. `/api/me` is answered over HTTP, which knows the session's kind; the API socket that
 * carries the page's other reads cannot tell it.
 */
export const getSessionKind = () =>
  apiFetch<{ sessionVia: string }>("/api/me", { server: null }).then((me) => me.sessionVia);

/** What a backup would hold, measured now (the dialog opening). */
export const measureBackup = () =>
  apiFetch<BackupMeasureResponse>("/api/admin/backup/measure", { server: null });

/** Starts a backup; 409 `backup_running` while one runs. */
export const startBackup = (body: BackupStartRequest) =>
  apiFetch<{ job: BackupJob }>("/api/admin/backup", { method: "POST", body, server: null });

/** Cancels the backup under way. */
export const cancelBackup = () =>
  apiFetch<{ job: BackupJob | null }>("/api/admin/backup/current", {
    method: "DELETE",
    server: null,
  });

/** Shows the last backup's file, or a data root moved aside, in the desktop's file manager. */
export const revealBackup = (body: BackupRevealRequest) =>
  apiFetch<void>("/api/admin/backup/reveal", { method: "POST", body, server: null });

/** Automatic backups: their settings, the last run and success, the next run. */
export const getBackupSchedule = () =>
  apiFetch<BackupScheduleStatus>("/api/admin/backup/schedule", { server: null });

/** Saves automatic backups' settings (a passphrase, when given, makes a new key pair). */
export const saveBackupSchedule = (body: BackupScheduleRequest) =>
  apiFetch<BackupScheduleStatus>("/api/admin/backup/schedule", {
    method: "PUT",
    body,
    server: null,
  });

/** Stops suggesting automatic backups after the first one made by hand. */
export const dismissBackupSuggestion = () =>
  apiFetch<BackupScheduleStatus>("/api/admin/backup/schedule/suggestion/dismiss", {
    method: "POST",
    body: {},
    server: null,
  });

/** Where a browser downloads the last finished backup (a link, not a fetch: the file is large). */
export const backupDownloadUrl = () => "/api/admin/backup/download";

/** The last restore's report, the paused schedules and bots, and the data roots moved aside. */
export const getRestoreState = () => apiFetch<RestoreState>("/api/admin/restore", { server: null });

/** Lets schedules and/or messaging bots run again after a restore (both when neither is named). */
export const enableRestored = (body: RestoreEnableRequest) =>
  apiFetch<RestoreState>("/api/admin/restore/enable", { method: "POST", body, server: null });

/** Stops showing the last restore's report (the record stays). */
export const dismissRestoreReport = () =>
  apiFetch<RestoreState>("/api/admin/restore/report/dismiss", {
    method: "POST",
    body: {},
    server: null,
  });

/** Deletes a data root a restore moved aside, by its folder name. */
export const deleteRestoreAside = (name: string) =>
  apiFetch<RestoreState>(`/api/admin/restore/aside/${encodeURIComponent(name)}`, {
    method: "DELETE",
    server: null,
  });

/** Has the desktop app look for an update (a restore refused a backup made by a newer version). */
export const checkForUpdates = () =>
  apiFetch<void>("/api/command/check-updates", { method: "POST", body: {}, server: null });
