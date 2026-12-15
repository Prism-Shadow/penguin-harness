/**
 * Shared CLI option registration and validation for interactive session commands (`penguin chat`,
 * and future `penguin tui` / `penguin cli`). Preserves the exact stdout/stderr split and exit
 * code behavior for option conflicts.
 */
import type { Command } from "commander";
import { resolveApprovalMode, type Messages } from "@prismshadow/penguin-server/cli";
import { resolveThinkingLevel } from "@prismshadow/penguin-cli-runtime/thinking-command";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";

/** Raw options object parsed by Commander for interactive commands. */
export interface RawInteractiveCliOptions {
  projectId?: string;
  agentId?: string;
  workspace?: string;
  modelId?: string;
  provider?: string;
  approve?: string;
  thinking?: string;
  resume?: string | true;
  verbose?: boolean;
  server?: string;
}

export type ValidateInteractiveOptionsResult =
  | { ok: true; options: InteractiveLaunchOptions }
  | { ok: false; stream: "stdout" | "stderr"; message: string; exitCode: number };

/** Attaches the common interactive session flags to a Commander command node. */
export function addInteractiveOptions(command: Command, t: Messages): Command {
  return command
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("--workspace <path>", t.common.workspace)
    .option("--model-id <id>", t.common.modelId)
    .option("--provider <group>", t.common.provider)
    .option("--approve <mode>", t.common.approve)
    .option("--thinking <level>", t.common.thinking)
    .option("--resume [sessionId]", t.chat.resume)
    .option("--verbose", t.chat.verbose)
    .option("--server <url>", t.common.server);
}

/**
 * Validates raw CLI flags for an interactive session before any server connection is made.
 *
 * - `--model-id` and `--provider` must be supplied together (skipped under `--resume`, which
 *   rejects both with the more specific resume message).
 * - `--resume` excludes `--workspace`, `--model-id`, and `--provider`.
 * - `--approve` and `--thinking` are resolved through the shared CLI validators.
 */
export function validateInteractiveOptions(
  opts: RawInteractiveCliOptions,
  t: Messages,
): ValidateInteractiveOptionsResult {
  if (opts.resume === undefined && Boolean(opts.modelId) !== Boolean(opts.provider)) {
    return {
      ok: false,
      stream: "stderr",
      message: t.error(t.modelRefIncomplete()),
      exitCode: 1,
    };
  }
  if (opts.resume !== undefined && (opts.workspace || opts.modelId || opts.provider)) {
    return {
      ok: false,
      stream: "stdout",
      message: t.error(t.resumeNoOverride()),
      exitCode: 1,
    };
  }

  const approvalMode = resolveApprovalMode(opts.approve, t);
  const thinking = resolveThinkingLevel(opts.thinking, t);

  return {
    ok: true,
    options: {
      ...(opts.projectId !== undefined ? { projectId: opts.projectId } : {}),
      ...(opts.agentId !== undefined ? { agentId: opts.agentId } : {}),
      ...(opts.workspace !== undefined ? { workspace: opts.workspace } : {}),
      ...(opts.modelId !== undefined ? { modelId: opts.modelId } : {}),
      ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
      ...(opts.approve !== undefined ? { approve: opts.approve } : {}),
      approvalMode,
      ...(thinking !== undefined ? { thinking } : {}),
      ...(opts.resume !== undefined ? { resume: opts.resume } : {}),
      verbose: opts.verbose === true,
      ...(opts.server !== undefined ? { server: opts.server } : {}),
    },
  };
}
