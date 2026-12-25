/**
 * The guide's endpoint wrappers over the face's `apiFetch`, always this server's: the guide reads
 * what this server knows. The component gallery's mock coverage check walks this module.
 */
import { apiFetch } from "@prismshadow/penguin-web-plugin";
import type { GuidePatch, GuideResponse } from "../types";

/** The guide as the account keeps it; `steps` lists the steps of one that is put away too. */
export const getGettingStarted = (projectId: string | null, steps = false) =>
  apiFetch<GuideResponse>("/api/getting-started", {
    server: null,
    query: { projectId: projectId ?? undefined, steps: steps ? 1 : undefined },
  });

/** Shows, folds or closes the guide, or skips a step. */
export const patchGettingStarted = (projectId: string | null, body: GuidePatch) =>
  apiFetch<GuideResponse>("/api/getting-started", {
    method: "PATCH",
    server: null,
    query: { projectId: projectId ?? undefined },
    body,
  });
