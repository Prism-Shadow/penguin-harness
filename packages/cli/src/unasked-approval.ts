/**
 * A call that needs an approval in a command whose input is no terminal (a script, a CI job):
 * asking would wait on a pipe that may never answer. The command says so on stderr and exits 1
 * instead, with the code `approval_no_terminal` under `--json`. Shared by `penguin run`,
 * `penguin session input` and `penguin chat`.
 */
import { terminalInput, type Messages, type ServerClient } from "@prismshadow/penguin-server/cli";
import type { TaskError } from "./task-outcome.js";

/** Whether a Session in this approval mode asks a person before tool calls, some or all of them. */
export const modeAsks = (mode: string): boolean => mode === "always-ask" || mode === "read-only";

/** Whether an approval can be asked here: the input is a terminal. */
export function hasTerminal(): boolean {
  const input = terminalInput();
  const terminal = input.stream.isTTY === true;
  input.release();
  return terminal;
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
    this.say(message);
    // Stopped before the call is denied, or the run would go on without it.
    await this.client
      .request("POST", `/api/sessions/${this.sessionId}/abort`)
      .catch(() => undefined);
    return "deny";
  }

  /** Leaves the call to whoever follows the run, undecided. For a run somebody else started. */
  leave(message: string): null {
    this.say(message);
    return null;
  }

  private say(message: string): void {
    if (this.error !== null) return;
    this.error = { code: "approval_no_terminal", message };
    process.stderr.write(`${this.t.error(message)}\n`);
  }
}
