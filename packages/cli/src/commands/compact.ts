/**
 * `penguin session compact [session_id] [--focus <text>] [--dry-run] [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]`
 *
 * Target resolution matches `penguin session rename` / `input`:
 *   explicit `session_id` > `PENGUIN_SESSION_ID` > Agent's latest Session (`resolveSessionTarget`).
 *
 * - Live compact: sends `POST /api/sessions/:id/compact` with `{ focus?, whenBusy: "queue" }`.
 *   Idle Sessions start compacting immediately (`queued: false`); busy Sessions queue compaction
 *   to fire at the active Task's next turn checkpoint (`queued: true`, auto-cancelled if the Task
 *   aborts before reaching a checkpoint).
 * - `--dry-run`: sends `POST /api/sessions/:id/compact/preview` (`{ focus? }`) and prints both
 *   `automatic_checkpoint` and `manual_compact_plan` (zero LLM calls, zero disk writes).
 */
import type { Command } from "commander";
import { validateCompactFocusInput } from "@prismshadow/penguin-core";
import type { CompactionPreviewResult } from "@prismshadow/penguin-core";
import {
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  ServerClient,
  shortSessionId,
} from "@prismshadow/penguin-server/cli";
import type { Messages, TaskCreateResponse } from "@prismshadow/penguin-server/cli";
import { resolveSessionTarget } from "../server-session.js";

const enc = encodeURIComponent;

export function formatCompactionPreview(preview: CompactionPreviewResult): string {
  const lines: string[] = [];
  const sess = preview.session;
  const occ = preview.occupancy;
  const auto = preview.automatic_checkpoint;
  const manual = preview.manual_compact_plan;
  const pct = occ.percentage !== undefined ? ` (${occ.percentage}%)` : "";
  const thStr =
    occ.compactionThreshold > 0
      ? `${occ.compactionThreshold.toLocaleString("en-US")} (${occ.thresholdMode})`
      : "disabled (-1)";

  lines.push(
    `Session:                   ${sess.sessionId} (${sess.status}, ${sess.completedTurns} turns, ${sess.shardFilename})`,
  );
  lines.push(
    `Occupancy:                 ${occ.contextTokens.toLocaleString("en-US")} / ${thStr}${pct} [window=${occ.contextWindow.toLocaleString("en-US")}]`,
  );
  lines.push(
    `Automatic checkpoint:      ${auto.auto_outcome.willFire ? `TRIGGER (${auto.auto_outcome.triggerReason})` : "NO TRIGGER"} — ${auto.auto_outcome.summary}`,
  );
  lines.push(
    `  context:                 ${auto.context.status}${auto.context.remainingTokens !== undefined ? ` (${auto.context.remainingTokens.toLocaleString("en-US")} remaining)` : ""}`,
  );
  lines.push(
    `  post_turn:               ${auto.post_turn.status}${auto.post_turn.threshold !== undefined ? ` (threshold=${auto.post_turn.threshold.toLocaleString("en-US")})` : ""}`,
  );
  lines.push(
    `  turns:                   ${auto.turns.status} (${auto.turns.currentTurns} / ${auto.turns.maxSessionTurns > 0 ? auto.turns.maxSessionTurns : "unlimited"})`,
  );
  lines.push(
    `  circuit_breaker:         ${auto.circuit_breaker.status} (summarize=${auto.circuit_breaker.consecutiveSummarizeFailures}/${auto.circuit_breaker.maxConsecutiveFailures}, fatal=${auto.circuit_breaker.consecutiveFatalRotations}/${auto.circuit_breaker.maxConsecutiveFailures})`,
  );
  lines.push(
    `  compaction_hooks:        ${auto.compaction_hooks.status}${auto.compaction_hooks.reason ? ` (${auto.compaction_hooks.reason})` : ""}`,
  );
  for (const h of auto.compaction_hooks.results) {
    const detail = h.error
      ? `error=${h.error}`
      : `${h.decision ?? "skip"}${h.reason ? ` (${h.reason})` : ""}`;
    lines.push(`    - ${h.name}: ${detail}`);
  }
  if (auto.stop_hooks.length > 0) {
    lines.push("  stop_hooks (static):");
    for (const h of auto.stop_hooks) {
      lines.push(`    - ${h.name}: ${h.command}`);
    }
  }
  lines.push(
    `Manual compact plan:       ${manual.available ? `READY (mode=${manual.mode})` : `BLOCKED (${manual.refusalReason ?? "unavailable"})`}`,
  );
  lines.push(
    `  retain_tokens:           ${manual.retain_tokens.keptTurns} turns (~${manual.retain_tokens.estimatedTokens.toLocaleString("en-US")} tokens; budget=${manual.retain_tokens.budget.toLocaleString("en-US")})`,
  );
  if (manual.summarize) {
    lines.push(
      `  summarize:               ${manual.summarize.evictedTurns} turns (~${manual.summarize.rawTokens.toLocaleString("en-US")} -> ~${manual.summarize.prunedTokens.toLocaleString("en-US")} tokens after pruning; model=${manual.summarize.model.provider}/${manual.summarize.model.model_id}${manual.summarize.isAuxiliaryModel ? " [aux]" : ""})`,
    );
  } else {
    lines.push("  summarize:               skipped");
  }
  lines.push(
    `  restore_state:           disk_reads=${manual.restore_state.diskReadsAuthorized ? "authorized" : "skipped"}, recent_files=${manual.restore_state.recentFiles.length}, scratchpad_files=${manual.restore_state.scratchpadFilesCount}, background_tasks=${manual.restore_state.backgroundTasks.length}`,
  );
  if (preview.warnings.length > 0) {
    lines.push("Warnings:");
    for (const w of preview.warnings) lines.push(`  - ${w}`);
  }
  return lines.join("\n");
}

export function registerCompactCommand(session: Command, t: Messages): void {
  session
    .command("compact")
    .description(t.session.compactDesc)
    .argument("[sessionId]", t.session.compactSessionId)
    .option("--focus <text>", t.session.compactFocus)
    .option("--dry-run", t.session.compactDryRun)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.latestAgentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (sessionIdArg: string | undefined, opts) => {
      try {
        let focus: string | undefined;
        if (opts.focus !== undefined) {
          focus = validateCompactFocusInput(String(opts.focus));
        }

        const client = new ServerClient(
          await resolveConnection({ server: opts.server, autoStart: opts.dryRun !== true }, t),
          t,
        );
        const ref = sessionIdArg ?? (process.env.PENGUIN_SESSION_ID?.trim() || undefined);
        const sessionId = await resolveSessionTarget(
          client,
          {
            ref,
            projectId: resolveProjectId(opts.projectId),
            agentId: resolveAgentId(opts.agentId),
          },
          t,
        );
        if (sessionId === null) return;

        if (opts.dryRun === true) {
          const preview = await client.request<CompactionPreviewResult>(
            "POST",
            `/api/sessions/${enc(sessionId)}/compact/preview`,
            focus !== undefined ? { focus } : {},
          );
          process.stdout.write(
            opts.json === true
              ? `${JSON.stringify(preview, null, 2)}\n`
              : `${formatCompactionPreview(preview)}\n`,
          );
          return;
        }

        const res = await client.request<TaskCreateResponse>(
          "POST",
          `/api/sessions/${enc(sessionId)}/compact`,
          {
            ...(focus !== undefined ? { focus } : {}),
            whenBusy: "queue",
          },
        );
        if (opts.json === true) {
          process.stdout.write(`${JSON.stringify(res)}\n`);
        } else if (res.queued === true) {
          process.stdout.write(`${t.session.compactQueued(shortSessionId(res.sessionId))}\n`);
        } else {
          process.stdout.write(`${t.session.compactStarted(shortSessionId(res.sessionId))}\n`);
        }
      } catch (err) {
        process.stderr.write(`${t.error(err instanceof Error ? err.message : String(err))}\n`);
        process.exitCode = 1;
      }
    });
}
