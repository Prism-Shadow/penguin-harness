/**
 * What the conversation's modes add to a message: for each hook package that is to join, the
 * Session runs the package's `trigger: "host"` `user_prompt` command on the user's own words
 * (hooks run in core and nowhere else — `Session.runUserPromptHook`), and its `context` is sent
 * right behind the user's message, stamped `sender: "harness"`, the way a goal start sends its
 * round-1 protocol. The packages are the modes that are on in the Session (session-modes.ts), or
 * those a caller names for one message (`TaskCreateRequest.promptHooks`). The server knows none
 * by name: what each adds is the package's own answer.
 *
 * Called under the Session lock once the request is known to start, queue or interrupt, so a
 * refusal (a named package that is not there, a command that fails) starts nothing and queues
 * nothing. A mode without such a command, or whose package has left the Agent, adds nothing.
 */
import { stripLeadingMarkerBlocks, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { RuntimeSession } from "../session.js";

/** The user's own text in an input: what core's per-Prompt consult and a goal start read too. */
function promptOf(input: readonly AmspRecord[]): string {
  const text = input
    .filter((msg) => {
      const p = msg.payload as { type?: string; role?: string; sender?: string };
      return (
        msg.type === "model_msg" &&
        p.type === "text" &&
        p.role === "user" &&
        (p.sender === undefined || p.sender === "user")
      );
    })
    .map((msg) => (msg.payload as { text: string }).text)
    .join("\n");
  return stripLeadingMarkerBlocks(text).trim() || text;
}

/** The packages that join one message. */
export interface MessageHooks {
  names: readonly string[];
  /** Whether each has to be there: so for the ones a caller named, not for the Session's modes. */
  required: boolean;
  /** The modes that are on, which the packages are told. */
  modes: readonly string[];
}

/** `input` followed by each package's context, in the order named. */
export async function withPromptHooks(
  session: Pick<RuntimeSession, "runUserPromptHook">,
  input: AmspRecord[],
  { names, required, modes }: MessageHooks,
): Promise<AmspRecord[]> {
  if (names.length === 0) return input;
  const prompt = promptOf(input);
  const contexts: AmspRecord[] = [];
  for (const name of names) {
    const answer = await Promise.resolve(
      session.runUserPromptHook?.(name, prompt, undefined, modes),
    ).catch((err: unknown) => {
      const reason = err instanceof Error ? err.message : String(err);
      throw new HttpError(
        409,
        "prompt_hook_failed",
        `The ${name} hook package's user_prompt command failed (${reason}).`,
      );
    });
    if (!answer) {
      if (!required) continue;
      throw new HttpError(
        409,
        "prompt_hook_not_installed",
        `The ${name} hook package is not installed on this agent, declares no trigger: "host" user_prompt command, or hooks are switched off.`,
      );
    }
    if (answer.context) contexts.push(userText(answer.context, "harness"));
  }
  return [...input, ...contexts];
}
