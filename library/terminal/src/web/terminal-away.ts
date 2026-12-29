/**
 * What a terminal does about the time its screen was not looked at (terminal-view.tsx).
 */
import type { Terminal } from "@xterm/xterm";
import { S } from "@prismshadow/penguin-web/internal";

/** Device attributes, status and cursor reports, and mode requests: what a program may ask. */
const QUERIES = [
  { final: "c" },
  { prefix: ">", final: "c" },
  { final: "n" },
  { prefix: "?", final: "n" },
  { intermediates: "$", final: "p" },
  { prefix: "?", intermediates: "$", final: "p" },
];

/**
 * While `late`, what a program asked gets no answer: the server gave it one at the time (session.ts
 * there), and the shell would take a second one for typed keys. Nor does a program's copy of back
 * then replace what has been copied since.
 */
export function answerNothing(term: Terminal, late: () => boolean): void {
  for (const id of QUERIES) term.parser.registerCsiHandler(id, late);
  term.parser.registerDcsHandler({ intermediates: "$", final: "q" }, late);
  for (const code of [4, 10, 11, 12])
    term.parser.registerOscHandler(code, (data) => late() && data.includes("?"));
  term.parser.registerOscHandler(52, late);
}

/**
 * Says how the shell ended, below its output or on the last row of a program that had the screen,
 * whatever colours and scroll region it left behind.
 */
export function writeEnd(term: Terminal, how: string): void {
  const row = term.buffer.active.type === "alternate" ? `\x1b[${term.rows}H` : "\r\n";
  term.write(`\x1b[!p${row}\x1b[2K\x1b[?25l\x1b[2m${S.terminal.endedAway(how)}\x1b[0m`);
}
