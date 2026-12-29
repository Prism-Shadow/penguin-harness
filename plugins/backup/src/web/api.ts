/**
 * Backup & move's endpoint wrappers over the face's `apiFetch`, so they run on the Web App's
 * transport (and its test and gallery stand-ins) without importing the Web App. The component
 * gallery's mock coverage check walks this module beside the app's own `api/endpoints.ts`.
 *
 * The restore's calls are the shared ones (../restore-api.ts) the CLI makes too: the backup
 * module's plan and restore routes, and the host's own Project creation and plugin install. Every
 * one is this server's: the page is about the server it is served by, never a connected machine.
 */
import { apiFetch } from "@prismshadow/penguin-web-plugin";
import { backupPath, restoreApi } from "../restore-api";
import { choiceName, type BackupPart } from "../types";

const api = restoreApi(<T>(method: "POST", path: string, body: unknown) =>
  apiFetch<T>(path, { method, body, server: null }),
);

/** Where a backup of these parts downloads from, through the app's downloader (backup-downloads.ts). */
export const backupDownloadUrl = (parts: readonly BackupPart[]) => backupPath(choiceName(parts));

/** What each item of a backup file would do here. */
export const planRestore = api.plan;

/** The host's own Project creation, for a Project the backup holds and this server does not. */
export const createProject = api.createProject;

/** Writes one Project's config from the backup. */
export const restoreProject = api.restoreProject;

/** The host's own plugin install, into the Project that used the plugin. */
export const installPlugin = api.installPlugin;

/** Adds one Agent from its package, or replaces its State. */
export const restoreAgent = api.restoreAgent;

/** Lands one Agent's conversations, archived. */
export const restoreTraces = api.restoreTraces;

/** The server's version, which the plan dialog compares the backup's with. */
export const getServerVersion = () =>
  apiFetch<{ version: string }>("/api/version", { server: null }).then((v) => v.version);
