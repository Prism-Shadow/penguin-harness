/**
 * Approvals nobody at this command answers, shared by `penguin run`, `penguin session input` and a
 * new `penguin chat` over a pipe.
 *
 * - A call needs one while the command follows the run, and the input is no terminal (a script, a
 *   CI job): asking would wait on a pipe that may never answer. Or it is one, and nothing the
 *   command can write to is: nobody would see the question. The run is stopped, exit 1, with the
 *   code `approval_no_terminal` under `--json`.
 * - The command leaves a run behind. It says on stderr what waits for an answer, or may come to,
 *   and names the command that shows the question and takes the answer. A command that waited for
 *   the run and leaves it with a question open exits 3 (`approval_waiting`). One that does
 *   not wait (`--background`, `--timeout 0`) has done what it was asked, and exits 0.
 */
import path from "node:path";
import { defaultRoot } from "@prismshadow/penguin-core";
import {
  terminalInput,
  terminalOutput,
  type Messages,
  type ServerClient,
  type TerminalOutput,
} from "@prismshadow/penguin-server/cli";
import { shellQuote } from "./plugin-cli-commands.js";
import { dim } from "./render.js";
import { getSessionInfo } from "./server-session.js";
import type { TaskError } from "./task-outcome.js";

/** The command waited for a run and left it waiting for an approval: neither finished nor failed. */
export const EXIT_APPROVAL_WAITING = 3;

/** Whether a Session in this approval mode asks a person before tool calls, some or all of them. */
export const modeAsks = (mode: string): boolean => mode === "always-ask" || mode === "read-only";

/** Sets `PENGUIN_HOME` for one command, as the platform's usual shell writes it. */
const withDataRoot = (root: string): string =>
  process.platform === "win32"
    ? `$env:PENGUIN_HOME='${root.replaceAll("'", "''")}'; `
    : `PENGUIN_HOME=${shellQuote(root)} `;

/**
 * Shows what a Session asks, and takes the answer, from any terminal of this machine: the command
 * carries the server's address, and the data root when it is not the default one (it holds the
 * server's lock and its token). A token that is only in this command's environment is never
 * printed: the line says in words that it is needed. A full id is found in every Project.
 */
export function answerCommand(
  { conn, tokenOnlyInEnv }: Pick<ServerClient, "conn" | "tokenOnlyInEnv">,
  sessionId: string,
  t: Messages,
): string {
  const root = path.resolve(conn.root);
  const elsewhere = conn.loopback && root !== path.resolve(defaultRoot());
  const server = conn.fromRoot ? "" : ` --server ${conn.baseUrl}`;
  const command = `${elsewhere ? withDataRoot(root) : ""}penguin chat --resume ${sessionId}${server}`;
  return tokenOnlyInEnv ? `${command} ${t.run.answerNeedsToken()}` : command;
}

/** What `--json` prints about the approvals of a run left behind. */
export interface LeftBehind {
  /** The Session asks before tool calls; nothing waits yet. */
  mayWaitForApproval?: true;
  /** How many calls wait for an answer now. */
  pendingApprovals?: number;
  /** Only from a command that waited for the run. */
  error?: TaskError;
}

/**
 * The last word about a run the command leaves on the server: says on stderr what waits, or may
 * come to wait, for an answer. `waited`: the command followed the run, so an open question sets
 * the exit code. `said`: the open question was named before.
 */
export async function leaveBehind(
  client: ServerClient,
  sessionId: string,
  t: Messages,
  { waited, said = false }: { waited: boolean; said?: boolean },
): Promise<LeftBehind> {
  const session = await getSessionInfo(client, sessionId).catch(() => null);
  if (session === null) return {};
  const command = answerCommand(client, sessionId, t);
  const pendingApprovals = session.pendingApprovalCount;
  if (pendingApprovals > 0) {
    const message = t.run.approvalWaits(command);
    if (!said) process.stderr.write(`${waited ? t.error(message) : dim(message)}\n`);
    if (!waited) return { pendingApprovals };
    process.exitCode = EXIT_APPROVAL_WAITING;
    return { pendingApprovals, error: { code: "approval_waiting", message } };
  }
  // An organization's calls are refused where a person's would wait.
  if (!modeAsks(session.approvalMode) || session.client === "org") return {};
  process.stderr.write(`${dim(t.run.approvalMayWait(session.approvalMode, command))}\n`);
  return { mayWaitForApproval: true };
}

/**
 * Where an approval is asked here; null where it can't be. A person at the terminal is asked where
 * they see the call and the question, whatever `wanted`, the stream meant for them, leads to.
 * `piped`: the answers may come on a pipe, whose writer needs to see nothing.
 */
export function placeToAsk(wanted: NodeJS.WriteStream, piped: boolean): TerminalOutput | null {
  const input = terminalInput();
  const terminal = input.stream.isTTY === true;
  input.release();
  if (terminal) return terminalOutput(wanted);
  return piped ? { stream: wanted, release: () => {} } : null;
}

export class UnaskedApproval {
  /** Why the command gave up: the first call nobody here could be asked about; null while none came. */
  error: TaskError | null = null;

  constructor(
    private readonly client: ServerClient,
    private readonly sessionId: string,
    private readonly t: Messages,
  ) {}

  /** Stops the run, and denies the call that needed the approval. For a run this command started. */
  async stop(message: string): Promise<"deny"> {
    this.say("approval_no_terminal", message);
    // Stopped before the call is denied, or the run would go on without it.
    await this.client
      .request("POST", `/api/sessions/${this.sessionId}/abort`)
      .catch(() => undefined);
    return "deny";
  }

  /** Leaves the call to whoever follows the run, undecided. For a run somebody else started. */
  leave(message: string): null {
    this.say("approval_waiting", message);
    return null;
  }

  private say(code: string, message: string): void {
    if (this.error !== null) return;
    this.error = { code, message };
    process.stderr.write(`${this.t.error(message)}\n`);
  }
}
