/** The board's endpoint wrappers, on the Web App's transport. */
import { apiFetch } from "@prismshadow/penguin-web-plugin";
import type { WorkersResponse } from "../types";

const workersOf = (sessionId: string) => `/api/sessions/${encodeURIComponent(sessionId)}/workers`;

/** How the workers of a conversation stand, or the Sessions named by `ids` (joined with commas). */
export const getWorkers = (sessionId: string, ids?: string) =>
  apiFetch<WorkersResponse>(workersOf(sessionId), ids === undefined ? {} : { query: { ids } });

export const stopWorker = (sessionId: string, workerId: string) =>
  apiFetch<void>(`${workersOf(sessionId)}/${encodeURIComponent(workerId)}/stop`, {
    method: "POST",
  });

export const checkWorker = (sessionId: string, workerId: string) =>
  apiFetch<void>(`${workersOf(sessionId)}/${encodeURIComponent(workerId)}/checked`, {
    method: "POST",
  });
