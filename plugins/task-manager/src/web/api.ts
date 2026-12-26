/**
 * The Task Manager page's endpoint wrappers over the face's `apiFetch`, so they run on the Web
 * App's transport (and its test and gallery stand-ins) without importing the Web App. The
 * component gallery's mock coverage check walks this module beside the app's own
 * `api/endpoints.ts`.
 */
import { apiFetch } from "@prismshadow/penguin-web-plugin";
import {
  COLLECT_SYSTEM_USAGE_FIELD,
  TASK_MANAGER_SETTINGS_GROUP,
  type TaskProcessSignal,
  type TaskTreeResponse,
} from "../types";

/** The tree of what runs right now, in every Project the caller can open. */
export const getTaskTree = (idleLimit?: number) =>
  apiFetch<TaskTreeResponse>("/api/me/tasks", {
    query: typeof idleLimit === "number" ? { idleLimit } : undefined,
  });

/** Stops the reply (or the compaction) a Session is at; the conversation stays. */
export const abortSession = (sessionId: string) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/abort`, { method: "POST" });

/** Stops every running activity in a Session and archives it. */
export const killTaskSession = (sessionId: string) =>
  apiFetch<void>(`/api/me/tasks/sessions/${encodeURIComponent(sessionId)}/kill`, {
    method: "POST",
  });

/** Sends a signal to one process row (background command, running tool call or pending approval). */
export const signalTaskProcess = (
  sessionId: string,
  processId: string,
  signal: TaskProcessSignal,
) =>
  apiFetch<void>(
    `/api/me/tasks/sessions/${encodeURIComponent(sessionId)}/processes/${encodeURIComponent(processId)}/signal`,
    {
      method: "POST",
      body: { signal },
    },
  );

/**
 * Turns CPU and memory collection on or off: the plugin's own settings group, saved through the
 * admin plugin-configuration endpoint Settings uses (admins only, a person's sign-in).
 */
export const setSystemUsage = (collect: boolean) =>
  apiFetch<unknown>("/api/admin/plugin-config", {
    method: "PUT",
    body: { name: TASK_MANAGER_SETTINGS_GROUP, values: { [COLLECT_SYSTEM_USAGE_FIELD]: collect } },
  });
