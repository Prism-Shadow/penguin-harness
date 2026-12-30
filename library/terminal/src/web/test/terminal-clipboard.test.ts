/**
 * What a program in the terminal may do with the clipboard (terminal-clipboard.ts), with xterm as
 * it ships: its copy arrives, and a text that can't be read or a request to read changes nothing.
 */
import type { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { copyFromProgram } from "../terminal-clipboard";

let terminal: Terminal;
let copied: string[];
let sent: string[];

beforeEach(async () => {
  vi.stubGlobal("self", globalThis);
  const { Terminal } = await import("@xterm/xterm");
  [copied, sent] = [[], []];
  terminal = new Terminal({ allowProposedApi: true });
  terminal.parser.registerOscHandler(52, (data) => copyFromProgram(data, (t) => copied.push(t)));
  terminal.onData((data) => sent.push(data));
});
afterEach(() => terminal.dispose());

const osc52 = (data: string) =>
  new Promise<void>((done) => terminal.write(`\x1b]52;${data}\x07`, done));

// Neovim names the clipboard, tmux leaves the target out.
it.each(["c", ""])("puts a program's copy on the clipboard, its target '%s'", async (target) => {
  await osc52(`${target};${Buffer.from("three words, 三个词").toString("base64")}`);
  expect(copied).toEqual(["three words, 三个词"]);
});

it("copies nothing and answers nothing for a request or an unreadable text", async () => {
  for (const data of ["c;?", ";?", "c;?;more", "c;", "c", "c;not base64!", "c;/w=="]) {
    await osc52(data);
  }
  expect([copied, sent]).toEqual([[], []]);
});
