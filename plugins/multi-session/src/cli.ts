/**
 * `penguin worker …`: member commands, run in the server for the Session that calls them. A
 * conversation asks, starts, lists and stops; a worker reports.
 *
 * What they print is for the Agent that ran them: the finished pieces of its reply (the question's
 * form, the link, the board's tag) and the exact command that comes next.
 */
import type { CliCommandCode, CliCommandContext } from "@prismshadow/penguin-core/cli";
import { isHttpError } from "@prismshadow/penguin-server/plugin";
import { folderQuestion } from "./server/question.js";
import type { Workers } from "./server/workers.js";
import { REPORT_KINDS } from "./types.js";
import type { ReportKind, WorkerState, WorkerView } from "./types.js";

/** The part of commander's Command a code half uses. */
interface CommandNode {
  argument(name: string, description?: string): CommandNode;
  requiredOption(flags: string, description?: string): CommandNode;
  action(fn: (...args: never[]) => Promise<void>): CommandNode;
}

/** The Session that runs the command, with its Project. */
interface Caller {
  sessionId: string;
  projectId: string;
}

type Run<Args extends unknown[]> = (caller: Caller, ...args: Args) => Promise<string>;

/** A command whose answer is printed; a refusal is one `error:` line. */
function command<Args extends unknown[]>(
  declare: (node: CommandNode, zh: boolean) => CommandNode,
  run: Run<Args>,
): CliCommandCode {
  return {
    register(node, ctx: CliCommandContext) {
      declare(node as unknown as CommandNode, ctx.messages.language === "zh").action((async (
        ...args: Args
      ) => {
        const { sessionId, projectId } = ctx.caller ?? {};
        if (sessionId === undefined || projectId === undefined) {
          ctx.stderr.write("error: Run this inside a Session.\n");
          ctx.exit(2);
          return;
        }
        try {
          ctx.stdout.write(`${await run({ sessionId, projectId }, ...args)}\n`);
        } catch (err) {
          ctx.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
          ctx.exit(isHttpError(err) && err.status === 400 ? 2 : 1);
        }
      }) as unknown as (...args: never[]) => Promise<void>);
    },
  };
}

const quoted = (text: string) => JSON.stringify(text);
const link = (id: string, title: string) => `[${title.replace(/[[\]\\]/g, "\\$&")}](/chat/${id})`;

const inBackground = "with exec_command and run_in_background: true";
const run = (id: string, message: string) =>
  `${inBackground}: penguin run --session ${id} -m "${message}"`;

export const askCommand = (workers: Workers): CliCommandCode =>
  command<[string[]]>(
    (node, zh) =>
      node.argument(
        "<request...>",
        zh ? "每个需求一个参数，各用几个字" : "each request, in a few words",
      ),
    async ({ projectId }, requests) =>
      [
        "Put this in your reply as it stands, each line on its own, and end your turn. Start nothing before the answer.",
        "",
        folderQuestion(requests, await workers.folders(projectId)),
      ].join("\n"),
  );

export const newCommand = (workers: Workers): CliCommandCode =>
  command<[{ workspace: string; title: string }]>(
    (node, zh) =>
      node
        .requiredOption(
          "--workspace <folder>",
          zh ? "在哪个文件夹里工作" : "the folder it works in",
        )
        .requiredOption("--title <title>", zh ? "任务名，几个字" : "the task in a few words"),
    async ({ sessionId }, options) => {
      const { id, title, folder, first } = await workers.create(sessionId, options);
      return [
        `Worker ready in ${folder}. It does not work yet.`,
        `1. Start it, ${run(id, "<the whole request: the worker sees nothing of this conversation>")}`,
        `2. Begin your reply with a line of its own for it, in the language the user writes: what has started, in which folder (${folder}), with this link: ${link(id, title)}`,
        ...(first
          ? [
              "3. End that reply with the board, on a line of its own. It keeps itself up to date, so this is the only time you write it:",
              "",
              "<Sessions />",
            ]
          : []),
      ].join("\n");
    },
  );

const SAID: Readonly<Record<WorkerState, string>> = {
  new: "not started",
  working: "at work",
  approval: "waits for the user to allow a tool call: the user opens the link and decides",
  question: "asks the user",
  done: "done, the user has not checked it off",
  checked: "done, checked by the user",
  failed: "failed",
  cut_off: "cut off when the server restarted; it is not at work",
  stopped: "stopped by the user",
  unreported: "ended without saying what came of it: open it before you call it done",
  gone: "deleted",
};

/** The command that reaches a worker in this state, if any does. */
function next(worker: WorkerView): string[] {
  if (worker.archived) return ["  archived by the user: it cannot run"];
  switch (worker.state) {
    case "gone":
      return [];
    case "working":
    case "approval":
      return [`  to add something: penguin session input ${worker.id} --timeout 0 -m "<message>"`];
    case "question":
      return [`  once the user has answered, ${run(worker.id, "<the user's answer>")}`];
    default:
      return [`  to go on, ${run(worker.id, "<message>")}`];
  }
}

export const listCommand = (workers: Workers): CliCommandCode =>
  command<[]>(
    (node) => node,
    async ({ sessionId }) => {
      const list = await workers.list(sessionId);
      if (list.length === 0) return "This conversation has no workers.";
      const lines = list
        .map((worker) =>
          [
            `${worker.title === undefined ? worker.id : link(worker.id, worker.title)}${worker.folder === undefined ? "" : ` in ${worker.folder}`}`,
            `  ${SAID[worker.state]}${worker.line === undefined ? "" : `: ${quoted(worker.line)}`}`,
            ...next(worker),
          ].join("\n"),
        )
        .join("\n");
      return `${lines}\n\nA link works in the text of a reply, not in a code block.`;
    },
  );

export const stopCommand = (workers: Workers): CliCommandCode =>
  command<[string]>(
    (node, zh) => node.argument("<id>", zh ? "工作会话的 id" : "the worker's id"),
    async ({ sessionId }, id) =>
      (await workers.stop(sessionId, id)) ? "Stopped." : "It was not at work.",
  );

export const reportCommand = (workers: Workers): CliCommandCode =>
  command<[string, string[]]>(
    (node, zh) =>
      node
        .argument("<done|question|failed>", zh ? "结果" : "what came of it")
        .argument("<line...>", zh ? "一句话" : "one line"),
    async ({ sessionId }, kind, line) => {
      if (!(REPORT_KINDS as readonly string[]).includes(kind)) {
        throw new Error(`Say one of ${REPORT_KINDS.join(", ")}.`);
      }
      await workers.report(sessionId, kind as ReportKind, line.join(" "));
      return kind === "question"
        ? "The user sees your question on the board. Ask it in your reply too and end your turn; the answer comes as the next message."
        : "Noted. Finish with your reply.";
    },
  );
