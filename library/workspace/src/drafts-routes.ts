/**
 * Current-user drafts routes: GET /api/me/drafts and PATCH /api/me/drafts.
 *
 * Mounted under /api/me/drafts by the server's MeRoutes component behind the user auth
 * middleware. Validation, per-user bounds, and storage all belong to the workspace domain.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { readJson } from "@prismshadow/penguin-library-http/validate";
import type { DraftsResponse } from "./drafts.js";
import { DRAFTS_MAX_COUNT, DRAFTS_MAX_TOTAL_CHARS, parseDraftsPatch } from "./user-drafts.js";
import type { UserDraftsStore } from "./user-drafts-store.js";

export interface DraftsRouteDeps {
  draftsRepo: UserDraftsStore;
}

export function draftsRoutes(deps: DraftsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** Every draft the account keeps. A row whose JSON no longer parses is left out, not served broken. */
  app.get("/", (c) => {
    const drafts: Record<string, unknown> = {};
    for (const row of deps.draftsRepo.list(c.var.user.userId)) {
      try {
        drafts[row.key] = JSON.parse(row.valueJson) as unknown;
      } catch {
        // Never written by this route (it stores JSON.stringify's output): a hand-edited row.
      }
    }
    return c.json({ drafts } satisfies DraftsResponse);
  });

  /** Writes and removes drafts together; past the account's bound, its oldest other drafts go. */
  app.patch("/", async (c) => {
    const writes = parseDraftsPatch(await readJson(c));
    deps.draftsRepo.apply(c.var.user.userId, writes, {
      maxCount: DRAFTS_MAX_COUNT,
      maxChars: DRAFTS_MAX_TOTAL_CHARS,
    });
    return c.body(null, 204);
  });

  return app;
}
