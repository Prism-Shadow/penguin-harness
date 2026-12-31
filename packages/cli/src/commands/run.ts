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
 *   approval mode = the Project's default, else allow-all (the server's rule).
 * - Every Session it creates is recorded as a `cli` Session (`session_meta.source`), which is
 *   archived until the user unarchives it (the Web App's Settings › Archived chats, `session ls
 *   -a`); `penguin chat` creates `user` Sessions instead.
 * - `--session` accepts a full id or a unique fragment; it excludes `--workspace` and the
 *   model pair (neither can change after creation); `--approve` PATCHes the mode.
 * - `--title` names the Session (the manual rename the Web App's "Rename chat" does —
 *   the auto-title generator never overwrites it); with `--session` it renames the
 *   reused Session instead. Checked client-side (checkSessionTitle) before any request.
 * - `--background`: POST the task and exit immediately, printing the session id
 *   (`{"sessionId"}` under `--json`) — the task keeps running on the server. A new Session on a
 *   mode that asks, which nobody named with `--approve`, is not started: its question would wait
 *   where nobody looks. The same goes for `--timeout 0`.
 * - `--json` (non-background): suppress rendering; print `{sessionId, status, text}`
 *   where `text` joins the main session's assistant text messages of this task.
 * - An approval is asked on the terminal. Without one, and without `--approve`, nobody here
 *   chose to be asked and nobody can answer: the run is stopped at the first such call, with exit
 *   1 and a message naming `--approve`, or the command-policy rule that asked. With a mode that
 *   asks given to `--approve`, the answers are read from the input whatever it is: only a yes
 *   approves there, and an input that has ended denies.
 * - A run left on the server says how to answer what waits there, or may come to. Left at the end
 *   of `--timeout` with a question open, the exit code is 3; `--background` and `--timeout 0` did
 *   what they were asked once the Task has started, and exit 0 (unasked-approval.ts).
 * - Ctrl-C: during an approval prompt → deny that call; otherwise POST /abort and let
 *   the stream wind down (the abort event maps to exit code 1).
 * Docs: /docs/cli § "penguin run".
 */
import type { Command } from "commander";
import { Option } from "commander";

import { buildInfo } from "@prismshadow/penguin-core";
import { StreamRenderer, dim } from "../render.js";
import { parseDurationMs } from "../duration.js";
import { parseTokenBudget, UNLIMITED_BUDGET } from "../goal-command.js";
import { resolveThinkingLevel } from "../thinking-command.js";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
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
  renameSession,
  resolveWorkspace,
} from "../server-session.js";
import { SessionStream, watchTask } from "../server-task.js";
import type { TaskEnd } from "../task-outcome.js";
import { printsJson, sendMessage, type JsonProgress } from "../json-failure.js";
import { leaveBehind, modeAsks, placeToAsk, UnaskedApproval } from "../unasked-approval.js";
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
      const progress: JsonProgress = json ? printsJson() : {};
      // The title is checked BEFORE the Session is created, so a bad title fails fast
      // without leaving an orphaned Session (the server enforces the same rule).
      const title = opts.title === undefined ? undefined : checkSessionTitle(String(opts.title), t);
      if (title === null) return;

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const agentId = resolveAgentId(opts.agentId);
      /** Nobody follows the run from here. */
      const left = opts.background === true || timeoutMs === 0;

      let session;
      let callerThinking: string | undefined;
      if (opts.session !== undefined) {
        const sessionId = await resolveSessionRef(client, projectId, String(opts.session), t);
        session = await getSessionInfo(client, sessionId);
        if (opts.approve !== undefined) {
          await client.request("PATCH", `/api/sessions/${session.sessionId}`, {
            approvalMode: mode,
          });
        }
      } else {
        // Inside a harness agent, unspecified fields default to the CALLING session's
        // values — the run_subagent inheritance, applied to the CLI surface. Per field:
        // explicit flag > caller value > the plain fallback (cwd / the Project's
        // defaults / no level).
        const { session: caller, approvalMode } = await callerSessionContext(client, t);
        session = await createServerSession(client, {
          projectId,
          agentId,
          workspace: resolveWorkspace(opts.workspace, caller?.workspace),
          ...(opts.modelId
            ? { modelId: opts.modelId, provider: opts.provider }
            : caller
              ? { modelId: caller.modelId, provider: caller.provider }
              : {}),
          // Sent only when the user picked a mode (or the caller carries one): without it the
          // server applies the Project's default, which this command never reads.
          ...(opts.approve !== undefined
            ? { approvalMode: mode }
            : approvalMode !== undefined
              ? { approvalMode }
              : {}),
          source: "cli",
        });
        // Archived from the start, a new Session would ask where nobody looks. A mode named here
        // is the caller's own choice, and stands.
        if (left && opts.approve === undefined && modeAsks(session.approvalMode)) {
          const { sessionId } = session;
          await client.request("DELETE", `/api/sessions/${sessionId}`).catch(() => {
            process.stderr.write(`${dim(t.run.emptySessionLeft(sessionId))}\n`);
          });
          const message = t.run.approvalUnseen(session.approvalMode);
          process.stderr.write(`${t.error(message)}\n`);
          if (json) {
            const error = { code: "approval_no_terminal", message };
            process.stdout.write(`${JSON.stringify({ status: "aborted", text: "", error })}\n`);
          }
          process.exitCode = 1;
          return;
        }
        if (thinking === undefined && caller?.thinkingLevel !== undefined) {
          callerThinking = caller.thinkingLevel;
        }
      }

      progress.sessionId = session.sessionId;

      // The level is pinned on the Session, never sent with the task: core applies it from
      // the Session's next LLM request (and every context opened from then on).
      const effectiveThinking = thinking ?? callerThinking;
      if (effectiveThinking) await pinThinkingLevel(client, session.sessionId, effectiveThinking);
      // The rename is a PATCH like the thinking pin: on a new Session it names it at
      // creation; with `--session` it renames the reused one (both branches converge
      // here, before the --background early exit, so background runs are named too).
      if (title !== undefined) await renameSession(client, session.sessionId, title);
      const taskBody = {
        input: [{ type: "text", text: String(opts.message) }],
        ...(goalBudget !== null ? { goal: { budget: goalBudget } } : {}),
      };

      const post = () =>
        sendMessage(progress, () =>
          client.request("POST", `/api/sessions/${session.sessionId}/tasks`, taskBody),
        );
      const postAndLeave = async () => {
        await post();
        return leaveBehind(client, session.sessionId, t, { waited: false });
      };
      if (opts.background === true) {
        // POST and leave: the task runs on the server; the id is what `penguin session
        // input` / `penguin session log` address later.
        const approvals = await postAndLeave();
        process.stdout.write(
          json
            ? `${JSON.stringify({ sessionId: session.sessionId, ...approvals })}\n`
            : `${session.sessionId}\n`,
        );
        return;
      }

      if (timeoutMs === 0) {
        // The zero window (`--timeout 0`): deliver and return, no subscription — the
        // same return-after-POST shape `input --timeout 0` has. `--background` remains
        // the idiomatic fire-and-forget for NEW tasks (it prints the bare session id for
        // scripts); the zero timeout exists for symmetry with the wait budget.
        const approvals = await postAndLeave();
        if (json) {
          process.stdout.write(
            `${JSON.stringify({ sessionId: session.sessionId, status: "running", ...approvals })}\n`,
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
      // At the terminal; or --approve chose a mode that asks, and the answers are on the input. A
      // rule that asks in one that never does was nobody's choice here: no answer waits there.
      // Under --json, stdout holds the object alone.
      const asking = placeToAsk(
        json ? process.stderr : out,
        opts.approve !== undefined && modeAsks(mode),
      );
      const asker =
        asking === null || (renderer !== undefined && asking.stream === out)
          ? renderer
          : new StreamRenderer(asking.stream, t);
      const texts: string[] = [];
      progress.texts = texts;
      let interrupted = false;
      /** The run's Task completed and it waits for owed background reports (see watchTask). */
      let awaitingReports = false;
      const onSigint = () => {
        // Ctrl-C during approval collapses to "deny this tool" (see approval.ts); at all
        // other times it aborts the server-side task — the stream then winds down on its
        // own (abort event + idle flip).
        if (denyActivePrompt()) return;
        if (awaitingReports) {
          // While the run waits for owed background reports no Task runs: Ctrl-C ends the
          // wait with the answer at hand and stops nothing. The work runs on, and its report
          // starts a Task of the Session's later.
          awaitingReports = false;
          if (!json) out.write(`\n${dim(t.waitEnded())}\n`);
          stream.close();
          return;
        }
        if (interrupted) return;
        interrupted = true;
        if (!json) out.write(`\n${t.taskInterrupted()}\n`);
        void client
          .request("POST", `/api/sessions/${session.sessionId}/abort`)
          .catch(() => undefined);
      };
      process.on("SIGINT", onSigint);
      const unasked = new UnaskedApproval(client, session.sessionId, t);
      try {
        await stream.waitReady();
        await post();
        // The soft-yield clock starts once the task is actually posted: the budget bounds
        // the wait for THIS turn, never the connection setup.
        const result = await watchTask(stream, {
          client,
          sessionId: session.sessionId,
          t,
          ...(renderer ? { renderer } : {}),
          ...(asker ? { asker } : {}),
          approvalPrompt: (toolCall, { rule, ...asked }) => {
            if (asking !== null) return promptApproval({ t, output: asking.stream, ...asked });
            const tool = toolCall.payload.name;
            asked.show();
            return unasked.stop(
              rule !== undefined
                ? t.run.approvalRule(tool, rule)
                : opts.session !== undefined
                  ? t.input.approvalNoTerminal(tool, shortSessionId(session.sessionId))
                  : t.run.approvalNoTerminal(tool, session.approvalMode),
            );
          },
          ...(goalBudget !== null && !json ? { goal: { out } } : {}),
          ...(goalBudget !== null && json ? { goal: { out: new NullSink() } } : {}),
          onAssistantText: (text) => {
            texts.push(text);
          },
          // The run returns its final answer: the watch waits out owed background reports, and
          // `--json`'s text is the last Task's.
          untilQuiescent: {
            onWaiting: (waiting) => {
              awaitingReports = waiting;
            },
            onFollowUpTask: () => {
              texts.length = 0;
            },
          },
          ...(timeoutMs !== undefined ? { deadlineMs: Date.now() + timeoutMs } : {}),
        });
        if (result.timedOut && unasked.error === null) {
          // Soft yield, not an error: detach and leave the task running server-side.
          const approvals = await leaveBehind(client, session.sessionId, t, { waited: true });
          if (json) {
            out.write(
              `${JSON.stringify({
                sessionId: session.sessionId,
                status: "running",
                text: texts.join("\n"),
                ...approvals,
              })}\n`,
            );
          } else {
            out.write(`${dim(t.client.stillRunning(shortSessionId(session.sessionId)))}\n`);
          }
          return;
        }
        // A run that failed (a fatal or exhausted Request, a failed compaction) is no completed
        // one: `failed`, with what its record says, and exit 1 like an aborted run.
        const end: TaskEnd =
          unasked.error === null ? result.end : { status: "aborted", error: unasked.error };
        const status = goalBudget !== null ? (result.goal?.outcome ?? "aborted") : end.status;
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId: session.sessionId,
              status,
              text: texts.join("\n"),
              ...(end.status === "failed" || (end.status === "aborted" && unasked.error !== null)
                ? { error: end.error }
                : {}),
            })}\n`,
          );
        }
        if (goalBudget !== null) {
          if (result.goal?.outcome !== "complete") process.exitCode = 1;
        } else if (end.status !== "completed") {
          process.exitCode = 1;
        }
      } finally {
        process.off("SIGINT", onSigint);
        stream.close();
        asking?.release();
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
