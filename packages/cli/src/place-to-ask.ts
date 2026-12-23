/** Where `penguin run` and `penguin session input` ask for an approval. */
import {
  terminalInput,
  terminalOutput,
  type TerminalOutput,
} from "@prismshadow/penguin-server/cli";

/**
 * A person at the terminal is asked where they see the call and the question, whatever `wanted`,
 * the stream meant for them, leads to; null when nothing the command can write to is a terminal.
 * With the answers on a pipe it is `wanted`: its writer needs to see nothing.
 */
export function placeToAsk(wanted: NodeJS.WriteStream): TerminalOutput | null {
  const input = terminalInput();
  const terminal = input.stream.isTTY === true;
  input.release();
  return terminal ? terminalOutput(wanted) : { stream: wanted, release: () => {} };
}
