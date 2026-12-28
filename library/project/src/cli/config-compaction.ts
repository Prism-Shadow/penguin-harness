/**
 * `penguin config compaction` — inspect, update, and reset the two-layer flat compaction policy
 * (Project default in `.project_config.toml` `[compaction]`, Agent override in
 * `agent_state/system_config.yaml` `compaction`).
 *
 * Scope rule (PRFC-0046):
 *   - `--agent-id` is EXPLICIT ONLY (never inferred from `PENGUIN_AGENT_ID`): omitting it always
 *     targets Project scope; passing `--agent-id <id>` always targets that Agent's overrides.
 *   - When connected to a server (`--server` / `PENGUIN_SERVER_URL` / `PENGUIN_API_TOKEN`) and
 *     `--root` is not explicitly given, routes through the scoped HTTP API so `Workspace Write`
 *     sandboxes work without direct filesystem writes outside the Workspace.
 *   - Otherwise operates directly on the local data root (`loadProjectConfigReadOnly` on `show`
 *     so inspection performs zero disk write-back and never exposes `api_key`).
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { parseDocument, parse as parseYaml } from "yaml";
import {
  DEFAULT_PROJECT_ID,
  applyCompactionPolicyPatch,
  atomicWriteFile,
  formatModelRef,
  formatSafeConfigSyntaxWarning,
  isValidId,
  listInstalledHooksAtDir,
  loadProjectConfigReadOnly,
  parseCompactionPolicyLenient,
  resetProjectCompactionConfig,
  resolveCompactionPolicy,
  resolveProjectDirReadOnly,
  systemConfigPath,
  updateProjectCompactionConfig,
  validateCompactionPolicyWrite,
} from "@prismshadow/penguin-core";
import type {
  CompactionMaxContextLength,
  CompactionPolicyPatch,
  CompactionProvenance,
  ModelRef,
} from "@prismshadow/penguin-core";
import { ServerClient } from "@prismshadow/penguin-library-cli/client";
import { resolveConnection } from "@prismshadow/penguin-library-cli/connection";
import {
  resolveProjectRoot,
  resolveRootOption,
} from "@prismshadow/penguin-library-cli/root-option";
import { agentsOverriding } from "../compaction-overrides.js";
import type { CompactionConfigInspectResponse } from "../types.js";
import type { ConfigMessages } from "./config.messages.js";

const enc = encodeURIComponent;

/**
 * Resolves a connected `ServerClient` using the shared connection discovery order
 * (`--server` -> `PENGUIN_API_URL` / `PENGUIN_SERVER_URL` -> selected root's live `server.lock`)
 * with auto-start disabled. Falls back to `null` (offline local-root access) only when no explicit
 * server URL is set and the selected root has no live server lock.
 */
async function tryResolveServerClient(
  opts: { server?: string; root?: string },
  t: ConfigMessages,
): Promise<ServerClient | null> {
  const selectedRoot = opts.root !== undefined ? resolveRootOption(opts.root) : undefined;
  const explicit =
    opts.server?.trim() ||
    process.env.PENGUIN_API_URL?.trim() ||
    process.env.PENGUIN_SERVER_URL?.trim() ||
    "";
  if (explicit !== "") {
    return new ServerClient(
      await resolveConnection(
        {
          server: explicit,
          ...(selectedRoot !== undefined ? { root: selectedRoot } : {}),
          autoStart: false,
        },
        t,
      ),
      t,
    );
  }
  try {
    const conn = await resolveConnection(
      {
        ...(selectedRoot !== undefined ? { root: selectedRoot } : {}),
        autoStart: false,
      },
      t,
    );
    return new ServerClient(conn, t);
  } catch {
    return null;
  }
}

function resolveProjectFlag(flag: string | undefined): string {
  const projectId = flag?.trim() || process.env.PENGUIN_PROJECT_ID?.trim() || DEFAULT_PROJECT_ID;
  if (!isValidId(projectId)) {
    throw new Error(`Invalid project_id: ${projectId}`);
  }
  return projectId;
}

function resolveAgentFlag(flag: string | undefined): string | undefined {
  if (flag === undefined) return undefined;
  const agentId = flag.trim();
  if (!isValidId(agentId)) {
    throw new Error(`Invalid agent_id: ${agentId}`);
  }
  return agentId;
}

function parseIntFlag(name: string, raw: string): number {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`${name} must be an integer (got ${JSON.stringify(raw)}).`);
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) {
    throw new Error(`${name} is out of safe integer range.`);
  }
  return n;
}

function parseFloatFlag(name: string, raw: string): number {
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) {
    throw new Error(`${name} must be a finite number (got ${JSON.stringify(raw)}).`);
  }
  return n;
}

function parseMaxContextLengthFlag(raw: string): CompactionMaxContextLength {
  const trimmed = raw.trim();
  if (trimmed === "auto") return "auto";
  const n = parseIntFlag("--max-context-length", trimmed);
  if (n !== -1 && n <= 0) {
    throw new Error('--max-context-length must be "auto", a positive integer, or -1.');
  }
  return n;
}

function formatThresholdLine(res: CompactionConfigInspectResponse): string {
  const th = res.resolved.threshold;
  const prov = `(${res.resolved.provenance.max_context_length})`;
  if (th.threshold === null) return `disabled (-1) ${prov}`;
  if (th.mode === "manual") return `${th.threshold.toLocaleString("en-US")} (manual) ${prov}`;
  const parts: string[] = [];
  if (th.window !== undefined) {
    parts.push(`window=${th.window.toLocaleString("en-US")}`);
  }
  const suffix = parts.length > 0 ? `, ${parts.join(", ")}` : "";
  return `${th.threshold.toLocaleString("en-US")} (auto${suffix}) ${prov}`;
}

function fmtProv(p: CompactionProvenance): string {
  return `(${p})`;
}

export function formatCompactionShow(res: CompactionConfigInspectResponse): string {
  const r = res.resolved;
  const p = r.provenance;
  const lines: string[] = [];
  const target =
    res.scope === "agent" ? `agent ${res.projectId}/${res.agentId}` : `project ${res.projectId}`;
  lines.push(`Target:                    ${target}`);
  if (res.model) {
    const win =
      res.model.contextWindow !== undefined
        ? ` (window=${res.model.contextWindow.toLocaleString("en-US")})`
        : "";
    lines.push(`Model:                     ${res.model.provider}/${res.model.modelId}${win}`);
  } else {
    lines.push(`Model:                     (none configured)`);
  }
  lines.push(`compaction_threshold:      ${formatThresholdLine(res)}`);
  lines.push(
    `post_turn_threshold:       ${
      r.postTurnThreshold !== undefined && r.postTurnRatio !== undefined
        ? `${r.postTurnThreshold.toLocaleString("en-US")} (ratio=${r.postTurnRatio}) ${fmtProv(p.post_turn_ratio)}`
        : `disabled ${fmtProv(p.post_turn_ratio)}`
    }`,
  );
  lines.push(`mode:                      ${r.mode} ${fmtProv(p.mode)}`);
  lines.push(
    `max_session_turns:         ${r.maxSessionTurns === -1 ? "unlimited (-1)" : r.maxSessionTurns} ${fmtProv(p.max_session_turns)}`,
  );
  lines.push(
    `max_consecutive_failures:  ${r.maxConsecutiveFailures} ${fmtProv(p.max_consecutive_failures)}`,
  );
  lines.push(
    `prune_tool_outputs:        enabled=${r.pruneToolOutputs.enabled} ${fmtProv(p.prune_tool_outputs.enabled)}, protect_recent_tokens=${r.pruneToolOutputs.protectRecentTokens.toLocaleString("en-US")} ${fmtProv(p.prune_tool_outputs.protect_recent_tokens)}, strip_old_images=${r.pruneToolOutputs.stripOldImages} ${fmtProv(p.prune_tool_outputs.strip_old_images)}`,
  );
  lines.push(
    `retain_tokens:             ${r.retainTokens.toLocaleString("en-US")} ${fmtProv(p.retain_tokens)}`,
  );
  lines.push(
    `summarize_model:           ${r.summarizeModel ? `${r.summarizeModel.provider}/${r.summarizeModel.model_id}` : "(active model)"} ${fmtProv(p.summarize_model)}`,
  );
  lines.push(
    `restore_state:             recent_files=${r.restoreState.recentFiles} ${fmtProv(p.restore_state.recent_files)}, scratchpad_plan=${r.restoreState.scratchpadPlan} ${fmtProv(p.restore_state.scratchpad_plan)}, background_tasks=${r.restoreState.backgroundTasks} ${fmtProv(p.restore_state.background_tasks)}`,
  );
  if (res.hooks) {
    const compNames = res.hooks.compaction.map((h) => `${h.packageName}:${h.command}`);
    const stopNames = res.hooks.stop.map((h) => `${h.packageName}:${h.command}`);
    const disabledTag = res.hooks.enabled ? "" : " [hooks.enabled=false]";
    lines.push(
      `hooks.compaction:          ${compNames.length > 0 ? compNames.join(", ") : "(none)"}${disabledTag}`,
    );
    lines.push(
      `hooks.stop:                ${stopNames.length > 0 ? stopNames.join(", ") : "(none)"}${disabledTag}`,
    );
  }
  if (res.warnings.length > 0) {
    lines.push("Warnings:");
    for (const w of res.warnings) lines.push(`  - ${w}`);
  }
  return lines.join("\n");
}

async function localInspect(opts: {
  root: string;
  projectId: string;
  agentId?: string;
  provider?: string;
  modelId?: string;
}): Promise<CompactionConfigInspectResponse> {
  const { root, projectId, agentId, provider, modelId } = opts;
  if ((provider !== undefined) !== (modelId !== undefined)) {
    throw new Error("--provider and --model-id must be given together as a pair, or both omitted.");
  }
  const resolvedProj = await resolveProjectDirReadOnly(root, projectId);
  const projReadOnly = await loadProjectConfigReadOnly(root, projectId);
  const warnings: string[] = [];
  let rawAgentCompaction: unknown = undefined;
  let hooksSummary: CompactionConfigInspectResponse["hooks"];

  if (agentId !== undefined) {
    if (!isValidId(agentId)) throw new Error(`Invalid agent_id: ${agentId}`);
    const yamlPath = path.join(
      resolvedProj.dir,
      "agents",
      agentId,
      "agent_state",
      "system_config.yaml",
    );
    let parsedYaml: Record<string, unknown> = {};
    try {
      const rawText = await fs.readFile(yamlPath, "utf8");
      const doc = parseYaml(rawText);
      if (doc !== null && typeof doc === "object" && !Array.isArray(doc)) {
        parsedYaml = doc as Record<string, unknown>;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error(`Agent not found: ${projectId}/${agentId} (${yamlPath}).`);
      }
      warnings.push(formatSafeConfigSyntaxWarning("system_config.yaml", err));
    }
    rawAgentCompaction = parsedYaml.compaction;
    const hooksEnabled =
      parsedYaml.hooks === undefined ||
      parsedYaml.hooks === null ||
      typeof parsedYaml.hooks !== "object" ||
      (parsedYaml.hooks as { enabled?: unknown }).enabled !== false;
    const hooksPath = path.join(resolvedProj.dir, "agents", agentId, "agent_state", "hooks");
    const installed = await listInstalledHooksAtDir(hooksPath).catch(() => []);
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
  } else if (projReadOnly.config.default_model !== undefined) {
    targetRef = projReadOnly.config.default_model;
  }

  const targetModel =
    targetRef !== undefined
      ? projReadOnly.config.models.find(
          (m) => m.provider === targetRef!.provider && m.model_id === targetRef!.model_id,
        )
      : undefined;

  if (provider !== undefined && modelId !== undefined && targetModel === undefined) {
    throw new Error(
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
  });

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
    warnings: [...new Set([...warnings, ...resolved.warnings])],
  };
}

function buildPatchFromOpts(rawOpts: Record<string, unknown>): {
  patch: CompactionPolicyPatch;
  hasAnyChange: boolean;
} {
  const patch: CompactionPolicyPatch = {};
  let hasAnyChange = false;

  const checkConflict = (set: boolean, clear: boolean, label: string): void => {
    if (set && clear) throw new Error(`Cannot combine set and clear flags for ${label}.`);
  };

  checkConflict(rawOpts.mode !== undefined, rawOpts.clearMode === true, "mode");
  if (rawOpts.clearMode === true) {
    patch.mode = null;
    hasAnyChange = true;
  } else if (rawOpts.mode !== undefined) {
    const m = String(rawOpts.mode).trim();
    if (m !== "summarize" && m !== "discard") {
      throw new Error('--mode must be "summarize" or "discard".');
    }
    patch.mode = m;
    hasAnyChange = true;
  }

  checkConflict(
    rawOpts.maxContextLength !== undefined,
    rawOpts.clearMaxContextLength === true,
    "max_context_length",
  );
  if (rawOpts.clearMaxContextLength === true) {
    patch.max_context_length = null;
    hasAnyChange = true;
  } else if (rawOpts.maxContextLength !== undefined) {
    patch.max_context_length = parseMaxContextLengthFlag(String(rawOpts.maxContextLength));
    hasAnyChange = true;
  }

  checkConflict(
    rawOpts.postTurnRatio !== undefined,
    rawOpts.clearPostTurnRatio === true,
    "post_turn_ratio",
  );
  if (rawOpts.clearPostTurnRatio === true) {
    patch.post_turn_ratio = null;
    hasAnyChange = true;
  } else if (rawOpts.postTurnRatio !== undefined) {
    patch.post_turn_ratio = parseFloatFlag("--post-turn-ratio", String(rawOpts.postTurnRatio));
    hasAnyChange = true;
  }

  checkConflict(
    rawOpts.maxSessionTurns !== undefined,
    rawOpts.clearMaxSessionTurns === true,
    "max_session_turns",
  );
  if (rawOpts.clearMaxSessionTurns === true) {
    patch.max_session_turns = null;
    hasAnyChange = true;
  } else if (rawOpts.maxSessionTurns !== undefined) {
    patch.max_session_turns = parseIntFlag("--max-session-turns", String(rawOpts.maxSessionTurns));
    hasAnyChange = true;
  }

  checkConflict(
    rawOpts.maxConsecutiveFailures !== undefined,
    rawOpts.clearMaxConsecutiveFailures === true,
    "max_consecutive_failures",
  );
  if (rawOpts.clearMaxConsecutiveFailures === true) {
    patch.max_consecutive_failures = null;
    hasAnyChange = true;
  } else if (rawOpts.maxConsecutiveFailures !== undefined) {
    patch.max_consecutive_failures = parseIntFlag(
      "--max-consecutive-failures",
      String(rawOpts.maxConsecutiveFailures),
    );
    hasAnyChange = true;
  }

  checkConflict(
    rawOpts.retainTokens !== undefined,
    rawOpts.clearRetainTokens === true,
    "retain_tokens",
  );
  if (rawOpts.clearRetainTokens === true) {
    patch.retain_tokens = null;
    hasAnyChange = true;
  } else if (rawOpts.retainTokens !== undefined) {
    patch.retain_tokens = parseIntFlag("--retain-tokens", String(rawOpts.retainTokens));
    hasAnyChange = true;
  }

  const hasSumProv = rawOpts.summarizeProvider !== undefined;
  const hasSumModel = rawOpts.summarizeModelId !== undefined;
  if (hasSumProv !== hasSumModel) {
    throw new Error(
      "--summarize-provider and --summarize-model-id must be given together as a pair.",
    );
  }
  checkConflict(hasSumProv, rawOpts.clearSummarizeModel === true, "summarize_model");
  if (rawOpts.clearSummarizeModel === true) {
    patch.summarize_model = null;
    hasAnyChange = true;
  } else if (hasSumProv && hasSumModel) {
    patch.summarize_model = {
      provider: String(rawOpts.summarizeProvider).trim(),
      model_id: String(rawOpts.summarizeModelId).trim(),
    };
    hasAnyChange = true;
  }

  // `prune_tool_outputs` + sub-fields
  const pruneSubAny =
    rawOpts.protectRecentTokens !== undefined ||
    rawOpts.clearProtectRecentTokens === true ||
    rawOpts.stripOldImages !== undefined ||
    rawOpts.clearStripOldImages === true;
  checkConflict(
    rawOpts.pruneToolOutputs !== undefined || pruneSubAny,
    rawOpts.clearPruneToolOutputs === true,
    "prune_tool_outputs",
  );
  if (rawOpts.clearPruneToolOutputs === true) {
    patch.prune_tool_outputs = null;
    hasAnyChange = true;
  } else if (rawOpts.pruneToolOutputs !== undefined || pruneSubAny) {
    checkConflict(
      rawOpts.protectRecentTokens !== undefined,
      rawOpts.clearProtectRecentTokens === true,
      "prune_tool_outputs.protect_recent_tokens",
    );
    checkConflict(
      rawOpts.stripOldImages !== undefined,
      rawOpts.clearStripOldImages === true,
      "prune_tool_outputs.strip_old_images",
    );
    const sub: {
      enabled?: boolean | null;
      protect_recent_tokens?: number | null;
      strip_old_images?: boolean | null;
    } = {};
    if (typeof rawOpts.pruneToolOutputs === "boolean") sub.enabled = rawOpts.pruneToolOutputs;
    if (rawOpts.clearProtectRecentTokens === true) sub.protect_recent_tokens = null;
    else if (rawOpts.protectRecentTokens !== undefined) {
      sub.protect_recent_tokens = parseIntFlag(
        "--protect-recent-tokens",
        String(rawOpts.protectRecentTokens),
      );
    }
    if (rawOpts.clearStripOldImages === true) sub.strip_old_images = null;
    else if (typeof rawOpts.stripOldImages === "boolean") {
      sub.strip_old_images = rawOpts.stripOldImages;
    }
    patch.prune_tool_outputs = sub;
    hasAnyChange = true;
  }

  // `restore_state` + sub-fields
  const restoreSubAny =
    rawOpts.restoreRecentFiles !== undefined ||
    rawOpts.clearRestoreRecentFiles === true ||
    rawOpts.restoreScratchpadPlan !== undefined ||
    rawOpts.clearRestoreScratchpadPlan === true ||
    rawOpts.restoreBackgroundTasks !== undefined ||
    rawOpts.clearRestoreBackgroundTasks === true;
  checkConflict(
    rawOpts.restoreState !== undefined || restoreSubAny,
    rawOpts.clearRestoreState === true,
    "restore_state",
  );
  if (rawOpts.clearRestoreState === true) {
    patch.restore_state = null;
    hasAnyChange = true;
  } else if (typeof rawOpts.restoreState === "boolean" && !restoreSubAny) {
    patch.restore_state = rawOpts.restoreState;
    hasAnyChange = true;
  } else if (rawOpts.restoreState !== undefined || restoreSubAny) {
    checkConflict(
      rawOpts.restoreRecentFiles !== undefined,
      rawOpts.clearRestoreRecentFiles === true,
      "restore_state.recent_files",
    );
    checkConflict(
      rawOpts.restoreScratchpadPlan !== undefined,
      rawOpts.clearRestoreScratchpadPlan === true,
      "restore_state.scratchpad_plan",
    );
    checkConflict(
      rawOpts.restoreBackgroundTasks !== undefined,
      rawOpts.clearRestoreBackgroundTasks === true,
      "restore_state.background_tasks",
    );
    const sub: {
      recent_files?: boolean | null;
      scratchpad_plan?: boolean | null;
      background_tasks?: boolean | null;
    } = {};
    if (typeof rawOpts.restoreState === "boolean") {
      sub.recent_files = rawOpts.restoreState;
      sub.scratchpad_plan = rawOpts.restoreState;
      sub.background_tasks = rawOpts.restoreState;
    }
    if (rawOpts.clearRestoreRecentFiles === true) sub.recent_files = null;
    else if (typeof rawOpts.restoreRecentFiles === "boolean") {
      sub.recent_files = rawOpts.restoreRecentFiles;
    }
    if (rawOpts.clearRestoreScratchpadPlan === true) sub.scratchpad_plan = null;
    else if (typeof rawOpts.restoreScratchpadPlan === "boolean") {
      sub.scratchpad_plan = rawOpts.restoreScratchpadPlan;
    }
    if (rawOpts.clearRestoreBackgroundTasks === true) sub.background_tasks = null;
    else if (typeof rawOpts.restoreBackgroundTasks === "boolean") {
      sub.background_tasks = rawOpts.restoreBackgroundTasks;
    }
    patch.restore_state = sub;
    hasAnyChange = true;
  }

  // Agent-only scalar clear flags (rejected in Project scope during validation).
  if (rawOpts.clearPrompt === true) {
    patch.prompt = null;
    hasAnyChange = true;
  }
  if (rawOpts.clearMaxRounds === true) {
    patch.max_rounds = null;
    hasAnyChange = true;
  }
  if (rawOpts.clearReminder === true) {
    patch.reminder = null;
    hasAnyChange = true;
  }
  if (rawOpts.clearHandoffNote === true) {
    patch.handoff_note = null;
    hasAnyChange = true;
  }

  return { patch, hasAnyChange };
}

function patchToAgentConfigDto(patch: CompactionPolicyPatch): Record<string, unknown> {
  // Forward raw patch entries (including explicit `null` deletion markers inside nested objects
  // such as `prune_tool_outputs: { protect_recent_tokens: null }`) so the server merges and clears
  // fields atomically against the latest YAML on disk.
  const dto: Record<string, unknown> = {};
  const forward = (patchKey: keyof CompactionPolicyPatch, dtoKey: string): void => {
    if (patch[patchKey] === undefined) return;
    dto[dtoKey] = patch[patchKey];
  };
  forward("mode", "mode");
  forward("max_context_length", "maxContextLength");
  forward("post_turn_ratio", "postTurnRatio");
  forward("max_session_turns", "maxSessionTurns");
  forward("max_consecutive_failures", "maxConsecutiveFailures");
  forward("prune_tool_outputs", "pruneToolOutputs");
  forward("retain_tokens", "retainTokens");
  forward("summarize_model", "summarizeModel");
  forward("restore_state", "restoreState");
  forward("prompt", "prompt");
  forward("max_rounds", "maxRounds");
  forward("reminder", "reminder");
  forward("handoff_note", "handoffNote");
  return dto;
}

async function applyLocalAgentPatch(
  root: string,
  projectId: string,
  agentId: string,
  patch: CompactionPolicyPatch,
): Promise<void> {
  if (!isValidId(agentId)) throw new Error(`Invalid agent_id: ${agentId}`);
  const yamlPath = systemConfigPath(root, projectId, agentId);
  let rawText: string;
  try {
    rawText = await fs.readFile(yamlPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`Agent not found: ${projectId}/${agentId} (${yamlPath}).`);
    }
    throw err;
  }
  const doc = parseDocument(rawText);
  const current = (doc.toJS() as Record<string, unknown> | null)?.compaction;
  const next = applyCompactionPolicyPatch(current, patch, { scope: "agent" });
  if (Object.keys(next).length === 0) {
    doc.deleteIn(["compaction"]);
  } else {
    validateCompactionPolicyWrite(next, { scope: "agent" });
    doc.setIn(["compaction"], doc.createNode(next));
  }
  await atomicWriteFile(yamlPath, doc.toString());
}

async function resetLocalAgentCompaction(
  root: string,
  projectId: string,
  agentId: string,
): Promise<void> {
  if (!isValidId(agentId)) throw new Error(`Invalid agent_id: ${agentId}`);
  const yamlPath = systemConfigPath(root, projectId, agentId);
  let rawText: string;
  try {
    rawText = await fs.readFile(yamlPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`Agent not found: ${projectId}/${agentId} (${yamlPath}).`);
    }
    throw err;
  }
  const doc = parseDocument(rawText);
  doc.deleteIn(["compaction"]);
  await atomicWriteFile(yamlPath, doc.toString());
}

function buildQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) qs.set(k, v);
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export function registerConfigCompactionCommand(compaction: Command, t: ConfigMessages): void {
  compaction
    .command("show")
    .description(t.config.compactionShowDesc)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.config.compactionAgentId)
    .option("--provider <group>", t.config.compactionModelProvider)
    .option("--model-id <id>", t.config.compactionModelId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .option("--root <dir>", t.common.root)
    .action(async (opts) => {
      try {
        const projectId = resolveProjectFlag(opts.projectId);
        // Explicit `--agent-id` only: never falls back to `PENGUIN_AGENT_ID`.
        const agentId = resolveAgentFlag(opts.agentId ? String(opts.agentId) : undefined);
        const provider: string | undefined = opts.provider
          ? String(opts.provider).trim()
          : undefined;
        const modelId: string | undefined = opts.modelId ? String(opts.modelId).trim() : undefined;

        let res: CompactionConfigInspectResponse;
        const client = await tryResolveServerClient(opts, t);
        if (client !== null) {
          res = await client.request<CompactionConfigInspectResponse>(
            "GET",
            `/api/projects/${enc(projectId)}/compaction${buildQuery({
              agentId,
              provider,
              modelId,
            })}`,
          );
        } else {
          // Pure read-only offline discovery: never run layout migration during `show`.
          const root = resolveRootOption(opts.root);
          res = await localInspect({ root, projectId, agentId, provider, modelId });
        }

        process.stdout.write(
          opts.json === true
            ? `${JSON.stringify(res, null, 2)}\n`
            : `${formatCompactionShow(res)}\n`,
        );
      } catch (err) {
        process.stderr.write(`${t.error(err instanceof Error ? err.message : String(err))}\n`);
        process.exitCode = 1;
      }
    });

  compaction
    .command("set")
    .description(t.config.compactionSetDesc)
    .option("--mode <mode>", "Compaction mode: summarize or discard")
    .option("--clear-mode", "Clear mode override")
    .option(
      "--max-context-length <value>",
      'Context threshold: "auto", positive integer, or -1 to disable',
    )
    .option("--clear-max-context-length", "Clear max_context_length override")
    .option("--post-turn-ratio <ratio>", "Natural Task-end soft ratio in [0.5, 1.0)")
    .option("--clear-post-turn-ratio", "Clear post_turn_ratio override")
    .option("--max-session-turns <n>", "Maximum turns per context (positive integer or -1)")
    .option("--clear-max-session-turns", "Clear max_session_turns override")
    .option("--max-consecutive-failures <n>", "Circuit-breaker threshold (integer >= 1)")
    .option("--clear-max-consecutive-failures", "Clear max_consecutive_failures override")
    .option("--prune-tool-outputs", "Enable deterministic tool-output pruning")
    .option("--no-prune-tool-outputs", "Disable deterministic tool-output pruning")
    .option("--clear-prune-tool-outputs", "Clear prune_tool_outputs override")
    .option("--protect-recent-tokens <n>", "Recent token window protected from pruning (>= 0)")
    .option("--clear-protect-recent-tokens", "Clear protect_recent_tokens override")
    .option("--strip-old-images", "Strip old inline images outside the protected window")
    .option("--no-strip-old-images", "Keep old inline images during pruning")
    .option("--clear-strip-old-images", "Clear strip_old_images override")
    .option("--retain-tokens <n>", "Verbatim recent-turn retention token budget (>= 0)")
    .option("--clear-retain-tokens", "Clear retain_tokens override")
    .option("--summarize-provider <provider>", "Auxiliary summarization model provider")
    .option("--summarize-model-id <model_id>", "Auxiliary summarization model_id")
    .option("--clear-summarize-model", "Clear summarize_model override")
    .option("--restore-state", "Enable all restore_state sections")
    .option("--no-restore-state", "Disable all restore_state sections")
    .option("--clear-restore-state", "Clear restore_state override")
    .option("--restore-recent-files", "Enable restore_state.recent_files")
    .option("--no-restore-recent-files", "Disable restore_state.recent_files")
    .option("--clear-restore-recent-files", "Clear restore_state.recent_files override")
    .option("--restore-scratchpad-plan", "Enable restore_state.scratchpad_plan")
    .option("--no-restore-scratchpad-plan", "Disable restore_state.scratchpad_plan")
    .option("--clear-restore-scratchpad-plan", "Clear restore_state.scratchpad_plan override")
    .option("--restore-background-tasks", "Enable restore_state.background_tasks")
    .option("--no-restore-background-tasks", "Disable restore_state.background_tasks")
    .option("--clear-restore-background-tasks", "Clear restore_state.background_tasks override")
    .option("--clear-prompt", "Clear Agent compaction.prompt override")
    .option("--clear-max-rounds", "Clear Agent compaction.max_rounds override")
    .option("--clear-reminder", "Clear Agent compaction.reminder override")
    .option("--clear-handoff-note", "Clear Agent compaction.handoff_note override")
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.config.compactionAgentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .option("--root <dir>", t.common.root)
    .action(async (opts) => {
      try {
        const projectId = resolveProjectFlag(opts.projectId);
        // Explicit `--agent-id` only: never falls back to `PENGUIN_AGENT_ID`.
        const agentId = resolveAgentFlag(opts.agentId ? String(opts.agentId) : undefined);
        const { patch, hasAnyChange } = buildPatchFromOpts(opts as Record<string, unknown>);
        if (!hasAnyChange) {
          throw new Error(
            "No compaction option provided. Pass at least one policy flag or --clear-* flag.",
          );
        }
        // Validate non-null fields locally upfront for fast feedback.
        applyCompactionPolicyPatch(undefined, patch, {
          scope: agentId !== undefined ? "agent" : "project",
        });

        let res: CompactionConfigInspectResponse;
        const client = await tryResolveServerClient(opts, t);
        if (client !== null) {
          if (agentId !== undefined) {
            const compactionDto = patchToAgentConfigDto(patch);
            await client.request(
              "PUT",
              `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/config`,
              { config: { compaction: compactionDto } },
            );
            res = await client.request<CompactionConfigInspectResponse>(
              "GET",
              `/api/projects/${enc(projectId)}/compaction${buildQuery({ agentId })}`,
            );
          } else {
            res = await client.request<CompactionConfigInspectResponse>(
              "PUT",
              `/api/projects/${enc(projectId)}/compaction`,
              { patch },
            );
          }
        } else {
          const root = await resolveProjectRoot(opts.root);
          if (agentId !== undefined) {
            await applyLocalAgentPatch(root, projectId, agentId, patch);
          } else {
            await updateProjectCompactionConfig(root, projectId, patch);
          }
          res = await localInspect({ root, projectId, agentId });
          if (agentId === undefined) {
            const { dir } = await resolveProjectDirReadOnly(root, projectId);
            const overriddenBy = await agentsOverriding(path.join(dir, "agents"), projectId, patch);
            if (overriddenBy.length > 0) res = { ...res, overriddenBy };
          }
        }

        process.stdout.write(
          opts.json === true
            ? `${JSON.stringify(res, null, 2)}\n`
            : `${[
                t.config.compactionUpdated(
                  agentId !== undefined ? `${projectId}/${agentId}` : projectId,
                ),
                formatCompactionShow(res),
                ...(res.overriddenBy ?? []).map((agent) =>
                  t.config.compactionOverridden(
                    agent.agentId,
                    agent.fields.join(", "),
                    agent.clearCommand,
                  ),
                ),
              ].join("\n")}\n`,
        );
      } catch (err) {
        process.stderr.write(`${t.error(err instanceof Error ? err.message : String(err))}\n`);
        process.exitCode = 1;
      }
    });

  compaction
    .command("reset")
    .description(t.config.compactionResetDesc)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.config.compactionAgentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .option("--root <dir>", t.common.root)
    .action(async (opts) => {
      try {
        const projectId = resolveProjectFlag(opts.projectId);
        // Explicit `--agent-id` only: never falls back to `PENGUIN_AGENT_ID`.
        const agentId = resolveAgentFlag(opts.agentId ? String(opts.agentId) : undefined);

        let res: CompactionConfigInspectResponse;
        const client = await tryResolveServerClient(opts, t);
        if (client !== null) {
          if (agentId !== undefined) {
            // Whole-layer reset deletes the entire YAML `compaction` node (including obsolete keys).
            await client.request(
              "PUT",
              `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/config`,
              { config: { compaction: null } },
            );
          } else {
            await client.request("DELETE", `/api/projects/${enc(projectId)}/compaction`);
          }
          res = await client.request<CompactionConfigInspectResponse>(
            "GET",
            `/api/projects/${enc(projectId)}/compaction${buildQuery({ agentId })}`,
          );
        } else {
          const root = await resolveProjectRoot(opts.root);
          if (agentId !== undefined) {
            await resetLocalAgentCompaction(root, projectId, agentId);
          } else {
            await resetProjectCompactionConfig(root, projectId);
          }
          res = await localInspect({ root, projectId, agentId });
        }

        process.stdout.write(
          opts.json === true
            ? `${JSON.stringify({ reset: true, ...res }, null, 2)}\n`
            : `${t.config.compactionReset(
                agentId !== undefined ? `${projectId}/${agentId}` : projectId,
              )}\n`,
        );
      } catch (err) {
        process.stderr.write(`${t.error(err instanceof Error ? err.message : String(err))}\n`);
        process.exitCode = 1;
      }
    });
}
