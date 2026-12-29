/**
 * What a program in the terminal may do with the clipboard (terminal-clipboard.ts), with xterm and
 * its addon as they ship.
 * - Given a program copies a text, that text is on the clipboard, whatever its script, and whether
 *   it names the clipboard (Neovim) or leaves the target out (tmux).
 * - Given a copy holds nothing that can be read, the clipboard keeps what it had.
 * - Given a program asks for the clipboard, it is never read and nothing is written to the shell,
 *   whatever the request names as its target, and also when it arrives in two pieces.
 */
import type { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { programCopies } from "../terminal-clipboard";

let terminal: Terminal;
let copied: string[];
const readText = vi.fn(async () => "a password");
const writeText = vi.fn(async () => {});

beforeEach(async () => {
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("navigator", { clipboard: { readText, writeText } });
  const { Terminal } = await import("@xterm/xterm");
  const { ClipboardAddon } = await import("@xterm/addon-clipboard");
  copied = [];
  terminal = new Terminal({ allowProposedApi: true });
  terminal.loadAddon(programCopies(ClipboardAddon, async (text) => copied.push(text)));
});

afterEach(() => {
  terminal.dispose();
  vi.clearAllMocks();
});

const print = (output: string) => new Promise<void>((done) => terminal.write(output, done));
const osc52 = (data: string, target = "c") => print(`\x1b]52;${target};${data}\x07`);

it.each(["c", ""])("puts a program's copy on the clipboard, its target '%s'", async (target) => {
  await osc52(Buffer.from("three words, 三个词").toString("base64"), target);

  expect(copied).toEqual(["three words, 三个词"]);
  expect(writeText).not.toHaveBeenCalled();
});

it("keeps the clipboard when a copy holds nothing", async () => {
  await osc52("not base64!");
  await osc52("");

  expect(copied).toEqual([]);
  expect(writeText).not.toHaveBeenCalled();
});

it.each(["c", "p", "", "cps01", "words"])("answers no request, its target '%s'", async (target) => {
  const sent: string[] = [];
  terminal.onData((data) => sent.push(data));
  terminal.onBinary((data) => sent.push(data));
  await osc52("?", target);
  await print(`\x1b]52;${target};?;more\x1b\\`);
  await print(`\x1b]52;${target}`);
  await print(";?\x07");

  expect(sent).toEqual([]);
  expect(readText).not.toHaveBeenCalled();
  expect(copied).toEqual([]);
});
