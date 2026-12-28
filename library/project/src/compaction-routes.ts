/**
 * Scoped compaction policy routes:
 *   GET    /api/projects/:projectId/compaction[?agentId=...&provider=...&modelId=...]
 *   PUT    /api/projects/:projectId/compaction
 *   DELETE /api/projects/:projectId/compaction
 *
 * GET is pure read-only (zero `.project_config.toml` write-back, zero `api_key` exposure),
 * returning Project + optional Agent raw layers, resolved two-layer policy with per-field
 * provenance, model-aware thresholds, installed compaction/stop hooks (when `agentId` is given),
 * and lenient-parse warnings. A PUT answers the same, and names the Agents the change doesn't reach.
 *
 * PUT and DELETE require Project owner access and enforce strict write validation (400 on unknown
 * keys, invalid types, or out-of-range scalars).
 */
import fs from "node:fs/promises";
import { Hono } from "hono";
import { parse as parseYaml } from "yaml";
import {
  agentsDir,
  formatModelRef,
  formatSafeConfigSyntaxWarning,
  isValidId,
  listInstalledHooks,
  parseCompactionPolicyLenient,
  resolveCompactionPolicy,
  systemConfigPath,
  validateCompactionPolicyWrite,
} from "@prismshadow/penguin-core";
import type {
  CompactionPolicyLayer,
  CompactionPolicyPatch,
  ModelRef,
  ResolvedCompactionPolicy,
} from "@prismshadow/penguin-core";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { badRequest, readJson, requireValidId } from "@prismshadow/penguin-library-http/validate";
import { agentsOverriding } from "./compaction-overrides.js";
import type { Access, ProjectConfigStore } from "./project.js";
import type { ProjectMachines } from "./ports.js";
import type { CompactionConfigInspectResponse } from "./types.js";

/** What this route group reaches — bound by the server's session-api component. */
export interface CompactionRouteDeps {
  root: string;
  /** Whether an Agent exists: the agent domain's config service answers it. */
  agentConfigService: { exists(projectId: string, agentId: string): Promise<boolean> };
  projectConfigService: Pick<
    ProjectConfigStore,
    "getCompactionReadOnly" | "setCompaction" | "updateCompaction" | "resetCompaction"
  >;
  access: Pick<Access, "requireProjectAccess" | "requireProjectOwner">;
  /** The machines this Project uses run its Sessions under the same policy (machines/service.ts). */
  machines: ProjectMachines;
}

async function buildInspectResponse(
  deps: CompactionRouteDeps,
  opts: {
    projectId: string;
    agentId?: string;
    provider?: string;
    modelId?: string;
  },
): Promise<CompactionConfigInspectResponse> {
  const { projectId, agentId, provider, modelId } = opts;

  if ((provider !== undefined) !== (modelId !== undefined)) {
    throw badRequest("provider and modelId must be specified together as a pair, or both omitted.");
  }

  const projReadOnly = await deps.projectConfigService.getCompactionReadOnly(projectId);
  const warnings: string[] = [];

  let rawAgentCompaction: unknown = undefined;
  let hooksSummary: CompactionConfigInspectResponse["hooks"];

  if (agentId !== undefined) {
    if (!isValidId(agentId)) {
      throw badRequest(`Invalid agentId: ${agentId}`);
    }
    if (!(await deps.agentConfigService.exists(projectId, agentId))) {
      throw new HttpError(404, "agent_not_found", `Agent not found: ${agentId}`);
    }
    const yamlPath = systemConfigPath(deps.root, projectId, agentId);
    let parsedYaml: Record<string, unknown> = {};
    try {
      const rawText = await fs.readFile(yamlPath, "utf8");
      const doc = parseYaml(rawText);
      if (doc !== null && typeof doc === "object" && !Array.isArray(doc)) {
        parsedYaml = doc as Record<string, unknown>;
      }
    } catch (err) {
      warnings.push(formatSafeConfigSyntaxWarning("system_config.yaml", err));
    }
    rawAgentCompaction = parsedYaml.compaction;
    const hooksEnabled =
      parsedYaml.hooks === undefined ||
      parsedYaml.hooks === null ||
      typeof parsedYaml.hooks !== "object" ||
      (parsedYaml.hooks as { enabled?: unknown }).enabled !== false;
    const installed = await listInstalledHooks(deps.root, projectId, agentId).catch(() => []);
    hooksSummary = {
      enabled: hooksEnabled,
      compaction: installed.flatMap((pkg) =>
        (pkg.compaction ?? []).map((cmd) => ({
          packageName: pkg.name,
          command: cmd.command,
          ...(cmd.timeout !== undefined ? { timeout: cmd.timeout } : {}),
        })),
      ),
      stop: installed.flatMap((pkg) =>
        pkg.stop.map((cmd) => ({
          packageName: pkg.name,
          command: cmd.command,
          ...(cmd.timeout !== undefined ? { timeout: cmd.timeout } : {}),
        })),
      ),
    };
  }

  let targetRef: ModelRef | undefined;
  if (provider !== undefined && modelId !== undefined) {
    targetRef = { provider, model_id: modelId };
  } else if (projReadOnly.defaultModel !== undefined) {
    targetRef = projReadOnly.defaultModel;
  }

  const targetModel =
    targetRef !== undefined
      ? projReadOnly.models.find(
          (m) => m.provider === targetRef!.provider && m.model_id === targetRef!.model_id,
        )
      : undefined;

  if (provider !== undefined && modelId !== undefined && targetModel === undefined) {
    throw new HttpError(
      404,
      "model_not_found",
      `Model is not configured in Project ${projectId}: ${formatModelRef({ provider, model_id: modelId })}.`,
    );
  }

  const projParsed = parseCompactionPolicyLenient(projReadOnly.rawCompaction, {
    scope: "project",
  });
  const agentParsed =
    agentId !== undefined
      ? parseCompactionPolicyLenient(rawAgentCompaction, { scope: "agent" })
      : null;

  const resolved = resolveCompactionPolicy({
    project: projReadOnly.rawCompaction,
    ...(agentId !== undefined ? { agent: rawAgentCompaction } : {}),
    ...(targetModel?.context_window !== undefined
      ? { contextWindow: targetModel.context_window }
      : {}),
    ...(targetModel?.pricing !== undefined ? { pricing: targetModel.pricing } : {}),
  });

  // Deduplicate warnings while preserving order.
  const allWarnings = [...new Set([...warnings, ...resolved.warnings])];

  return {
    scope: agentId !== undefined ? "agent" : "project",
    projectId,
    ...(agentId !== undefined ? { agentId } : {}),
    ...(targetModel !== undefined
      ? {
          model: {
            provider: targetModel.provider,
            modelId: targetModel.model_id,
            ...(targetModel.context_window !== undefined
              ? { contextWindow: targetModel.context_window }
              : {}),
          },
        }
      : {}),
    projectLayer: projParsed.layer,
    ...(agentParsed !== null ? { agentLayer: agentParsed.layer as Record<string, unknown> } : {}),
    resolved,
    ...(hooksSummary !== undefined ? { hooks: hooksSummary } : {}),
    warnings: allWarnings,
  };
}

export function compactionRoutes(deps: CompactionRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const agentId = c.req.query("agentId") || undefined;
    const provider = c.req.query("provider") || undefined;
    const modelId = c.req.query("modelId") || undefined;
    const res = await buildInspectResponse(deps, {
      projectId,
      ...(agentId !== undefined ? { agentId } : {}),
      ...(provider !== undefined ? { provider } : {}),
      ...(modelId !== undefined ? { modelId } : {}),
    });
    return c.json(res);
  });

  app.put("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    let changed: CompactionPolicyPatch;

    if (body.replace === true) {
      try {
        if (body.compaction !== undefined && body.compaction !== null) {
          validateCompactionPolicyWrite(body.compaction, { scope: "project" });
        }
      } catch (err) {
        throw badRequest(err instanceof Error ? err.message : String(err));
      }
      await deps.projectConfigService.setCompaction(projectId, body.compaction);
      changed = (body.compaction ?? {}) as CompactionPolicyPatch;
    } else {
      const patchSource =
        body.patch !== undefined &&
        body.patch !== null &&
        typeof body.patch === "object" &&
        !Array.isArray(body.patch)
          ? (body.patch as CompactionPolicyPatch)
          : (body as CompactionPolicyPatch);
      try {
        await deps.projectConfigService.updateCompaction(projectId, patchSource);
        changed = patchSource;
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw badRequest(err instanceof Error ? err.message : String(err));
      }
    }

    void deps.machines.syncConfigEverywhere(projectId);
    const res = await buildInspectResponse(deps, { projectId });
    const overriddenBy = await agentsOverriding(
      agentsDir(deps.root, projectId),
      projectId,
      changed,
    );
    return c.json(overriddenBy.length > 0 ? { ...res, overriddenBy } : res);
  });

  app.delete("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    await deps.projectConfigService.resetCompaction(projectId);
    void deps.machines.syncConfigEverywhere(projectId);
    return c.json({ reset: true });
  });

  return app;
}
