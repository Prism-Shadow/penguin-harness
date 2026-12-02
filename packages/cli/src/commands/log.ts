/**
 * `penguin session log` — render a session's history (and optionally follow it live).
 *
 *   penguin session log [session_id] [--tail <n>] [-f|--follow] [--timeout <duration>]
 *                       [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
 *
 * `[session_id]` is a full id or a unique fragment; omitted, it is the agent's most
 * recent session (announced as a dim `[latest]` line on stderr — see
 * resolveSessionTarget), so a bare `penguin session log` shows what just happened.
 *
 * History comes from GET /messages and renders through the same history renderer the
 * REPL's `--resume` uses; `--tail n` keeps the last n entries. `-f` keeps the command
 * attached: after the history it subscribes to the session's SSE stream and renders new
 * messages as they arrive (read-only — Ctrl-C detaches without touching the session).
 * Docs: /docs/cli § "penguin session log".
 */
import type { Command } from "commander";
import { StreamRenderer, dim, renderHistory } from "../render.js";
import { parseDurationMs } from "../duration.js";
import {
  hintSessionRef,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  ServerClient,
} from "@prismshadow/penguin-server/cli";
import {
  activeSessionScopeFlags,
  getSessionMessages,
  resolveSessionTarget,
} from "../server-session.js";
import { SessionStream, nextFrameOrDeadline } from "../server-task.js";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { Messages } from "@prismshadow/penguin-server/cli";

/** Registers `log` under the `penguin session` group (see session.ts). */
export function registerLogCommand(session: Command, t: Messages): void {
  session
    .command("log [sessionId]")
    .description(t.log.desc)
    .option("--tail <n>", t.log.tail)
    .option("-f, --follow", t.log.follow)
    .option("--timeout <duration>", t.common.timeout)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.latestAgentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (sessionRef: string | undefined, opts) => {
      let tail: number | undefined;
      if (opts.tail !== undefined) {
        tail = Number(opts.tail);
        if (!Number.isInteger(tail) || tail <= 0) {
          process.stderr.write(`${t.error(t.log.tailInvalid(String(opts.tail)))}\n`);
          process.exitCode = 1;
          return;
        }
      }
      // --timeout bounds the follow (soft yield): only meaningful with -f.
      let timeoutMs: number | undefined;
      if (opts.timeout !== undefined) {
        if (opts.follow !== true) {
          process.stderr.write(`${t.error(t.log.timeoutNeedsFollow())}\n`);
          process.exitCode = 1;
          return;
        }
        const parsed = parseDurationMs(String(opts.timeout));
        if (parsed === null) {
          process.stderr.write(`${t.error(t.client.timeoutInvalid(String(opts.timeout)))}\n`);
          process.exitCode = 1;
          return;
        }
        timeoutMs = parsed;
      }
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const sessionId = await resolveSessionTarget(
        client,
        { ref: sessionRef, projectId, agentId: resolveAgentId(opts.agentId) },
        t,
      );
      if (sessionId === null) return; // no session to show; the hint is already printed

      const messages = await getSessionMessages(client, sessionId);

      const out = process.stdout;
      if (opts.json === true) {
        out.write(`${JSON.stringify(tail === undefined ? messages : messages.slice(-tail))}\n`);
        if (opts.follow !== true) return;
      } else {
        renderHistory(messages, out, t, { tail });
      }

      if (opts.follow !== true) return;
      // Live continuation: a fresh subscription carries only new events (no buffer
      // replay without Last-Event-ID); an in-flight message's early chunks may be
      // missing, and the complete message that follows converges the transcript —
      // the same orphan-delta rule every stream client applies.
      const stream = new SessionStream(client, sessionId, t);
      const renderer = new StreamRenderer(out, t);
      const deadlineMs = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
      const onSigint = () => {
        stream.close();
      };
      process.on("SIGINT", onSigint);
      try {
        for (;;) {
          const frame = await nextFrameOrDeadline(stream, deadlineMs);
          if (frame === "timeout") {
            // Soft yield: stop following, exit 0 — the session is untouched.
            if (opts.json !== true) {
              const boundProject = client.boundSessionProject(sessionId);
              const scope = activeSessionScopeFlags(opts, client.conn, {
                projectId,
                ...(boundProject !== undefined ? { boundProject } : {}),
              });
              const hintRef = hintSessionRef(sessionId, {
                enforceProject: boundProject !== undefined,
              });
              out.write(`${dim(t.client.stillRunning(hintRef, scope))}\n`);
            }
            break;
          }
          if (frame === null) break;
          if (frame.event !== undefined) continue; // server events: not transcript content
          const msg = JSON.parse(frame.data) as AmspRecord;
          if (opts.json === true) out.write(`${JSON.stringify(msg)}\n`);
          else renderer.handle(msg);
        }
      } finally {
        process.off("SIGINT", onSigint);
        stream.close();
        out.write("\n");
      }
    });
}
