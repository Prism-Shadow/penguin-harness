/**
 * `penguin run` — send a single Task through the server and render its stream.
 *
 *   penguin run -m <msg> [--project-id <id>] [--agent-id <id>] [--workspace <path>]
 *               [--model-id <id> --provider <group>] [--approve <mode>]
 *               [--thinking <level>] [--session <session_id>] [--title <title>]
 *               [--background] [--goal [budget]] [--json] [--server <url>]
 *
 * The CLI is a thin client: it creates a Session over the API (or reuses `--session`),
 * POSTs the task, subscribes to the SSE stream and renders records until the task
 * ends, then prints the stats line. Exit 0 on completed; a goal run exits 0 only when
 * the goal outcome is `complete`.
 *
 * - Defaults: project/agent from PENGUIN_PROJECT_ID / PENGUIN_AGENT_ID (else
 *   default_project / default_agent); Workspace = the CLI's cwd (resolved locally —
 *   server and CLI share the machine in the default flow); model = the Project default;
 *   approval mode allow-all (the historical run default).
 * - Every Session it creates is recorded as a `cli` Session (`session_meta.source`), which is
 *   archived until the user unarchives it (the Web App's Settings › Archived chats, `session ls
 *   -a`); `penguin chat` creates `user` Sessions instead.
 * - `--session` accepts a full id or a unique fragment; it excludes `--workspace` and the
 *   model pair (neither can change after creation); `--approve` PATCHes the mode.
 * - `--title` names the Session (the manual rename the Web App's "Rename chat" does —
 *   the auto-title generator never overwrites it); with `--session` it renames the
 *   reused Session instead. Checked client-side (checkSessionTitle) before any request.
 * - `--background`: POST the task and exit immediately, printing the session id
 *   (`{"sessionId"}` under `--json`) — the task keeps running on the server.
 * - `--json` (non-background): suppress rendering; print `{sessionId, status, text}`
 *   where `text` joins the main session's assistant text messages of this task.
 * - Ctrl-C: during an approval prompt → deny that call; otherwise POST /abort and let
 *   the stream wind down (the abort event maps to exit code 1).
 * Docs: /docs/cli § "penguin run".
 */
import type { Command } from "commander";
import { Option } from "commander";

import { buildInfo, clampThinkingLevel, type ThinkingLevelName } from "@prismshadow/penguin-core";
import { StreamRenderer, dim } from "../render.js";
import { parseDurationMs } from "../duration.js";
import { parseTokenBudget, UNLIMITED_BUDGET } from "../goal-command.js";
import { resolveThinkingLevel } from "../thinking-command.js";
import type { Messages, SessionInfo } from "@prismshadow/penguin-server/cli";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  denyActivePrompt,
  promptApproval,
  resolveApprovalMode,
  connectionLabel,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  resolveSessionRef,
  ServerClient,
  shortSessionId,
} from "@prismshadow/penguin-server/cli";

import {
  callerSessionContext,
  checkSessionTitle,
  createServerSession,
  getSessionInfo,
  pinThinkingLevel,
  projectModels,
  renameSession,
  resolveWorkspace,
} from "../server-session.js";
import { SessionStream, watchTask } from "../server-task.js";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;
export function registerRunCommand(run: Command, t: Messages): void {
  run
    .requiredOption("-m, --message <message>", t.run.message)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("--workspace <path>", t.common.workspace)
    .option("--model-id <id>", t.common.modelId)
    .option("--provider <group>", t.common.provider)
    .option("--approve <mode>", t.common.approve)
    .option("--thinking <level>", t.common.thinking)
    .option("--session <sessionId>", t.run.session)
    .option("--title <title>", t.run.title)
    // compat(0.3.0): the retired `--source benchmark`, kept out of the help (see the action).
    .addOption(new Option("--source <source>").hideHelp())
    .option("--background", t.run.background)
    .option("--timeout <duration>", t.common.timeout)
    .option("--goal [budget]", t.run.goal)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (opts) => {
      // The model reference is a pair: commander can only require each option on its own,
      // so the "both or neither" rule is enforced here. Giving neither is the normal case
      // and falls back to the Project's default model.
      if (Boolean(opts.modelId) !== Boolean(opts.provider)) {
        process.stderr.write(`${t.error(t.modelRefIncomplete())}\n`);
        process.exitCode = 1;
        return;
      }
      // --goal's optional value is the token budget (`--goal 500k`); a bare --goal means no
      // budget. Validated before anything touches the server.
      let goalBudget: number | null = null;
      if (opts.goal !== undefined) {
        goalBudget = opts.goal === true ? UNLIMITED_BUDGET : parseTokenBudget(String(opts.goal));
        if (goalBudget === null) {
          process.stderr.write(`${t.error(t.goalBudgetInvalid(String(opts.goal)))}\n`);
          process.exitCode = 1;
          return;
        }
        if (String(opts.message).trim() === "") {
          process.stderr.write(`${t.error(t.goalObjectiveEmpty())}\n`);
          process.exitCode = 1;
          return;
        }
      }
      // compat(0.3.0): `--source` is gone, since every Session `penguin run` creates is `cli`.
      // Installed copies of the agent-evaluation skill still pass `--source benchmark`, so that
      // value is accepted as a no-op with a note; any other value stays an error.
      if (opts.source !== undefined) {
        if (String(opts.source) !== "benchmark") {
          process.stderr.write(`${t.error(t.run.sourceInvalid(String(opts.source)))}\n`);
          process.exitCode = 1;
          return;
        }
        process.stderr.write(`${dim(t.run.sourceIgnored())}\n`);
      }
      if (opts.session !== undefined && (opts.workspace || opts.modelId || opts.provider)) {
        // Workspace and model are fixed at creation; a reused Session keeps its own.
        process.stderr.write(`${t.error(t.run.sessionNoOverride())}\n`);
        process.exitCode = 1;
        return;
      }
      // --timeout is a soft-yield budget on the WAIT: meaningless when the command does
      // not wait at all.
      let timeoutMs: number | undefined;
      if (opts.timeout !== undefined) {
        if (opts.background === true) {
          process.stderr.write(`${t.error(t.run.timeoutWithBackground())}\n`);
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
      const mode = resolveApprovalMode(opts.approve, t);
      const thinking = resolveThinkingLevel(opts.thinking, t);
      const json = opts.json === true;
      // The title is checked BEFORE the Session is created, so a bad title fails fast
      // without leaving an orphaned Session (the server enforces the same rule).
      const title = opts.title === undefined ? undefined : checkSessionTitle(String(opts.title), t);
      if (title === null) return;

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const agentId = resolveAgentId(opts.agentId);
      const modelsByProject = new Map<string, Awaited<ReturnType<typeof projectModels>>>();
      const ensureModels = async (targetProjectId: string = projectId) => {
        if (!modelsByProject.has(targetProjectId)) {
          modelsByProject.set(targetProjectId, await projectModels(client, targetProjectId));
        }
        return modelsByProject.get(targetProjectId);
      };
      const findModelInfo = async (
        provider?: string,
        modelId?: string,
        targetProjectId: string = projectId,
      ): Promise<ModelInfo | undefined> => {
        if (provider === undefined || modelId === undefined) return undefined;
        const catalog = await ensureModels(targetProjectId);
        return catalog?.models.find((m) => m.provider === provider && m.modelId === modelId);
      };

      let session: SessionInfo;
      let callerThinking: ThinkingLevelName | undefined;
      const createdNewSession = opts.session === undefined;
      if (opts.session !== undefined) {
        const sessionId = await resolveSessionRef(client, projectId, String(opts.session), t);
        session = await getSessionInfo(client, sessionId);
        if (thinking !== undefined) {
          const info = await findModelInfo(session.provider, session.modelId, session.projectId);
          if (info !== undefined && !info.thinkingLevels.includes(thinking)) {
            process.stderr.write(
              `${t.error(t.thinkingUnsupported(session.modelId, thinking, info.thinkingLevels))}\n`,
            );
            process.exitCode = 1;
            return;
          }
        }
        if (opts.approve !== undefined) {
          await client.request("PATCH", `/api/sessions/${session.sessionId}`, {
            approvalMode: mode,
          });
        }
      } else {
        // Inside a harness agent, unspecified fields default to the CALLING session's
        // values — the run_subagent inheritance, applied to the CLI surface. Per field:
        // explicit flag > caller value > the plain fallback (cwd / Project default /
        // allow-all / no level).
        const caller = await callerSessionContext(client, t);
        const initialModels = thinking !== undefined ? await ensureModels(projectId) : undefined;
        const targetRef = opts.modelId
          ? { provider: String(opts.provider), modelId: String(opts.modelId) }
          : caller
            ? { provider: caller.provider, modelId: caller.modelId }
            : initialModels?.defaultModel;
        if (thinking !== undefined && targetRef !== undefined) {
          const info = await findModelInfo(targetRef.provider, targetRef.modelId, projectId);
          if (info !== undefined && !info.thinkingLevels.includes(thinking)) {
            process.stderr.write(
              `${t.error(t.thinkingUnsupported(targetRef.modelId, thinking, info.thinkingLevels))}\n`,
            );
            process.exitCode = 1;
            return;
          }
        }
        session = await createServerSession(client, {
          projectId,
          agentId,
          workspace: resolveWorkspace(opts.workspace, caller?.workspace),
          ...(opts.modelId
            ? { modelId: opts.modelId, provider: opts.provider }
            : caller
              ? { modelId: caller.modelId, provider: caller.provider }
              : {}),
          // The historical run default is allow-all — also the server default; sent
          // explicitly only when the user picked a mode (or the caller carries one).
          ...(opts.approve !== undefined
            ? { approvalMode: mode }
            : caller
              ? { approvalMode: caller.approvalMode }
              : {}),
          source: "cli",
        });
        if (thinking === undefined && caller?.thinkingLevel !== undefined) {
          const info = await findModelInfo(session.provider, session.modelId, session.projectId);
          callerThinking = clampThinkingLevel(caller.thinkingLevel, info?.thinkingLevels);
        }
      }

      // The level is pinned on the Session, never sent with the task: core applies it from
      // the Session's next LLM request (and every context opened from then on).
      const effectiveThinking = thinking ?? callerThinking;
      if (effectiveThinking) {
        try {
          await pinThinkingLevel(client, session.sessionId, effectiveThinking);
        } catch (err) {
          if (
            createdNewSession &&
            err instanceof ApiError &&
            err.status >= 400 &&
            err.status < 500
          ) {
            await client
              .request("DELETE", `/api/sessions/${session.sessionId}`)
              .catch(() => undefined);
          }
          throw err;
        }
      }
      // The rename is a PATCH like the thinking pin: on a new Session it names it at
      // creation; with `--session` it renames the reused one (both branches converge
      // here, before the --background early exit, so background runs are named too).
      if (title !== undefined) await renameSession(client, session.sessionId, title);
      const taskBody = {
        input: [{ type: "text", text: String(opts.message) }],
        ...(goalBudget !== null ? { goal: { budget: goalBudget } } : {}),
      };

      if (opts.background === true) {
        // POST and leave: the task runs on the server; the id is what `penguin session
        // input` / `penguin session log` address later.
        await client.request("POST", `/api/sessions/${session.sessionId}/tasks`, taskBody);
        process.stdout.write(
          json ? `${JSON.stringify({ sessionId: session.sessionId })}\n` : `${session.sessionId}\n`,
        );
        return;
      }

      if (timeoutMs === 0) {
        // The zero window (`--timeout 0`): deliver and return, no subscription — the
        // same return-after-POST shape `input --timeout 0` has. `--background` remains
        // the idiomatic fire-and-forget for NEW tasks (it prints the bare session id for
        // scripts); the zero timeout exists for symmetry with the wait budget.
        await client.request("POST", `/api/sessions/${session.sessionId}/tasks`, taskBody);
        if (json) {
          process.stdout.write(
            `${JSON.stringify({ sessionId: session.sessionId, status: "running" })}\n`,
          );
        } else {
          process.stdout.write(
            `${dim(t.client.stillRunning(shortSessionId(session.sessionId)))}\n`,
          );
        }
        return;
      }

      const out = process.stdout;
      if (!json) {
        out.write(
          `${t.header(
            "run",
            buildInfo().describe,
            session.agentId,
            session.workspace,
            session.modelId,
            connectionLabel(client.conn),
          )}\n`,
        );
      }

      // Subscribe BEFORE posting so no early frame is missed; the first task_state is
      // the authoritative snapshot.
      const stream = new SessionStream(client, session.sessionId, t);
      const renderer = json ? undefined : new StreamRenderer(out, t);
      const texts: string[] = [];
      let interrupted = false;
      const onSigint = () => {
        // Ctrl-C during approval collapses to "deny this tool" (see approval.ts); at all
        // other times it aborts the server-side task — the stream then winds down on its
        // own (abort event + idle flip).
        if (denyActivePrompt()) return;
        if (interrupted) return;
        interrupted = true;
        if (!json) out.write(`\n${t.taskInterrupted()}\n`);
        void client
          .request("POST", `/api/sessions/${session.sessionId}/abort`)
          .catch(() => undefined);
      };
      process.on("SIGINT", onSigint);
      try {
        await stream.waitReady();
        await client.request("POST", `/api/sessions/${session.sessionId}/tasks`, taskBody);
        // The soft-yield clock starts once the task is actually posted: the budget bounds
        // the wait for THIS turn, never the connection setup.
        const result = await watchTask(stream, {
          client,
          sessionId: session.sessionId,
          t,
          ...(renderer ? { renderer } : {}),
          approvalPrompt: () => promptApproval({ t }),
          ...(goalBudget !== null && !json ? { goal: { out } } : {}),
          ...(goalBudget !== null && json ? { goal: { out: new NullSink() } } : {}),
          onAssistantText: (text) => {
            texts.push(text);
          },
          ...(timeoutMs !== undefined ? { deadlineMs: Date.now() + timeoutMs } : {}),
        });
        if (result.timedOut) {
          // Soft yield, not an error: detach and leave the task running server-side.
          if (json) {
            out.write(
              `${JSON.stringify({ sessionId: session.sessionId, status: "running", text: texts.join("\n") })}\n`,
            );
          } else {
            out.write(`${dim(t.client.stillRunning(shortSessionId(session.sessionId)))}\n`);
          }
          return;
        }
        const status =
          goalBudget !== null
            ? (result.goal?.outcome ?? "aborted")
            : result.aborted
              ? "aborted"
              : "completed";
        if (json) {
          out.write(
            `${JSON.stringify({ sessionId: session.sessionId, status, text: texts.join("\n") })}\n`,
          );
        }
        if (goalBudget !== null) {
          if (result.goal?.outcome !== "complete") process.exitCode = 1;
        } else if (result.aborted) {
          process.exitCode = 1;
        }
      } finally {
        process.off("SIGINT", onSigint);
        stream.close();
      }
      if (!json) out.write("\n");
    });
}

/** Swallows goal round lines under --json (the outcome still reaches the JSON object). */
class NullSink {
  write(_chunk: string): boolean {
    return true;
  }
}

/** `penguin run`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.run",
        key: "run",
        summary: {
          en: "Run a single Task",
          zh: "单次运行一个 Task",
        },
      },
    ],
  },
})
export class RunCommand {
  @Bind("cli.run") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerRunCommand(node(command), ctx.messages);
      },
    };
  }
}
