/**
 * The user's consent to an Agent's hooks (hook-consent.ts):
 *   GET  /api/projects/:p/agents/:a/hook-consent                        # what runs, and what waits (any member)
 *   POST …/hook-consent/proposals                                       # propose a change (any member, an Agent's token too)
 *   POST …/hook-consent/proposals/:id/accept | decline                  # a person
 *   POST …/hook-consent/packages/:name/undo                             # a person
 *   PUT  …/hook-consent/packages/:name/settings                         # a person
 *   PUT  …/hook-consent                                                 # turn it on or off (a person)
 *
 * "A person" is auth's requirePerson: the local API token, which every Agent holds, and the
 * sign-ins it can make are refused. A decision carries the hashes of what was on the screen, so
 * it stands for that content or is refused.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { requirePerson } from "@prismshadow/penguin-library-auth/middleware";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Access } from "@prismshadow/penguin-library-project";
import {
  badRequest,
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { HookConsent } from "../hook-consent.js";
import type { PluginAgentConfig, PluginSessions } from "../ports.js";
import type { HookProposalResponse } from "../types.js";

export interface HookConsentRouteDeps {
  access: Access;
  agentConfigService: Pick<PluginAgentConfig, "requireExists">;
  manager: Pick<PluginSessions, "invalidateAgentRuntimes">;
  consent: HookConsent;
}

/** What the proposer says of the change; one screen of text, not a place for the change itself. */
const TITLE_MAX = 120;
const WHY_MAX = 600;

const recordOf = (value: unknown, field: string): Record<string, unknown> => {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  throw badRequest(`${field} must be an object.`);
};

export function agentHookConsentRoutes(deps: HookConsentRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const agentOf = async (c: Context<AppEnv>) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    await deps.agentConfigService.requireExists(projectId, agentId);
    return { projectId, agentId };
  };
  const answer = async (c: Context<AppEnv>, projectId: string, agentId: string) =>
    c.json(await deps.consent.view(projectId, agentId));
  /** A decision: a person's, and one the open conversations take over on their next Task. */
  const decide = async (
    c: Context<AppEnv>,
    run: (projectId: string, agentId: string, by: string) => Promise<void>,
  ) => {
    requirePerson(c);
    const { projectId, agentId } = await agentOf(c);
    await run(projectId, agentId, c.var.user.userId);
    deps.manager.invalidateAgentRuntimes(projectId, agentId);
    return answer(c, projectId, agentId);
  };

  app.get("/", async (c) => {
    const { projectId, agentId } = await agentOf(c);
    return answer(c, projectId, agentId);
  });

  app.put("/", (c) =>
    decide(c, async (projectId, agentId, by) => {
      const { guarded } = await readJson(c);
      if (typeof guarded !== "boolean") throw badRequest("guarded must be true or false.");
      await deps.consent.setGuarded(projectId, agentId, guarded, by);
    }),
  );

  app.post("/proposals", async (c) => {
    const { projectId, agentId } = await agentOf(c);
    const body = await readJson(c);
    const name = requireString(body, "package", { maxLen: 64 });
    if (!/^[A-Za-z0-9_-]+$/.test(name)) {
      throw badRequest('package may hold only letters, digits, "_" and "-".');
    }
    const files =
      body.files === undefined || body.files === null ? body.files : recordOf(body.files, "files");
    if (Object.values(files ?? {}).some((text) => typeof text !== "string")) {
      throw badRequest("files must map each path to its text.");
    }
    const settings = body.settings === undefined ? undefined : recordOf(body.settings, "settings");
    if (Object.values(settings ?? {}).some((value) => !Number.isSafeInteger(value))) {
      throw badRequest("settings must be whole numbers.");
    }
    if (files === undefined && settings === undefined) {
      throw badRequest("A proposal needs files, settings, or files: null to remove the package.");
    }
    const id = await deps.consent.propose(projectId, agentId, {
      package: name,
      ...(files !== undefined ? { files: files as Record<string, string> | null } : {}),
      ...(settings !== undefined ? { settings: settings as Record<string, number> } : {}),
      title: requireString(body, "title", { minLen: 1, maxLen: TITLE_MAX }),
      why: requireString(body, "why", { minLen: 1, maxLen: WHY_MAX }),
      ...(typeof body.sessionId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(body.sessionId)
        ? { sessionId: body.sessionId }
        : {}),
    });
    return c.json({ id } satisfies HookProposalResponse, 201);
  });

  app.post("/proposals/:id/accept", (c) =>
    decide(c, async (projectId, agentId, by) => {
      const body = await readJson(c);
      const shown = {
        hash: requireString(body, "hash", { minLen: 0 }),
        base: requireString(body, "baseHash", { minLen: 0 }),
      };
      await deps.consent.accept(projectId, agentId, requireValidId(c, "id"), shown, by);
    }),
  );

  app.post("/proposals/:id/decline", (c) =>
    decide(c, (projectId, agentId, by) =>
      deps.consent.decline(projectId, agentId, requireValidId(c, "id"), by),
    ),
  );

  app.post("/packages/:name/undo", (c) =>
    decide(c, async (projectId, agentId, by) => {
      const current = requireString(await readJson(c), "hash", { minLen: 0 });
      await deps.consent.undo(projectId, agentId, requireValidId(c, "name"), current, by);
    }),
  );

  app.put("/packages/:name/settings", (c) =>
    decide(c, async (projectId, agentId, by) => {
      const settings = await readJson(c);
      await deps.consent.changeSettings(
        projectId,
        agentId,
        requireValidId(c, "name"),
        settings,
        by,
      );
    }),
  );

  return app;
}

/**
 * After an install, import or uninstall wrote the hooks folder: a person's own click is their
 * agreement to these packages. Anybody else's write waits, as what an Agent writes there does.
 */
export async function agreeIfPerson(
  c: Context<AppEnv>,
  consent: Pick<HookConsent, "agreeToFolder"> | undefined,
  projectId: string,
  agentId: string,
  names: readonly string[],
): Promise<void> {
  if (c.var.byPerson !== true || consent === undefined) return;
  await consent.agreeToFolder(projectId, agentId, names, c.var.user.userId);
}
