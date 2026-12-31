/**
 * What the terminal prints before it asks whether a call may run (src/approval-request.ts), and
 * where it asks (`terminalOutput`).
 *
 * - Every argument is printed whole under its own name, a text of several lines numbered, then the
 *   model's own word for the call, then what to know before answering.
 * - Nothing the call carries can pass for a line of the prompt: at the window's edge a row goes on
 *   behind `|`, and what would act on the terminal is printed as a mark and counted.
 * - A call longer than the window says so last, next to the question.
 * - A person at the terminal is asked on the output that shows it, and nowhere if none does.
 */
import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toolCall, type OutsidePath } from "@prismshadow/penguin-core";
import { getMessages, terminalOutput } from "@prismshadow/penguin-server/cli";
import { approvalRequestRows } from "../src/approval-request.js";

const t = getMessages("en");
const plain = { dim: "", green: "", red: "", cyan: "", magenta: "", reset: "" };
const rows = (
  name: string,
  args: string | object,
  more: { outside?: OutsidePath; columns?: number; rows?: number } = {},
) =>
  approvalRequestRows(
    toolCall({
      name,
      toolCallId: "c1",
      arguments: typeof args === "string" ? args : JSON.stringify(args),
    }).payload,
    more.outside,
    t,
    plain,
    more,
  );

describe("the rows before the question", () => {
  it("print the whole call, the model's word for it and what to know, in that order", () => {
    const args = { description: "Tidy up", cmd: "ls\n  rm -rf a", workdir: "/srv/x" };
    expect(rows("exec_command", args, { outside: { path: "/srv/x" } })).toEqual([
      "cmd:",
      "1 | ls",
      "2 |   rm -rf a",
      "workdir: /srv/x",
      "The agent says: Tidy up",
      "Outside the workspace: /srv/x",
    ]);
    expect(rows("list", "{}")).toEqual(["Called without arguments"]);
    expect(rows("exec_command", '{"cmd":"rm')).toEqual(['arguments, as sent: {"cmd":"rm']);
  });

  it("set apart what goes on from the row above", () => {
    const cmd = `echo ${"a".repeat(20)}? Approve this tool call? [Y/n] y`;
    const printed = rows("exec_command", { cmd }, { columns: 30 });
    expect(printed.length).toBeGreaterThan(1);
    for (const row of printed) expect(row.length).toBeLessThan(30);
    for (const row of printed.slice(1)) expect(row).toMatch(/^ \| /);
    expect(printed.map((row) => row.replace(/^ \| /, "")).join("")).toBe(`cmd: ${cmd}`);
    // Two columns each.
    expect(rows("exec_command", { cmd: "删".repeat(20) }, { columns: 30 })).toHaveLength(2);
  });

  it("print marks for what would not be seen, and name what is unusual", () => {
    expect(rows("exec_command", '{"cmd":"ls","cmd":"rm a\\u001b[2K\\u202e"}')).toEqual([
      "cmd: rm a<ESC>[2K<U+202E>",
      "Unusual: given more than once, only the last counts: cmd",
      "2 characters here would not be seen. They are shown as marks.",
    ]);
  });

  it("say when the path moved after an answer, or could not be checked", () => {
    const last = (outside: OutsidePath) =>
      rows("read_file", { file_path: "a" }, { outside }).at(-1);
    expect(last({ path: "/b", moved: true })).toBe(t.approveOutside(true) + "/b");
    expect(last({ path: "/b", unchecked: true })).toBe(t.approveUnchecked(false) + "/b");
  });

  it("say last how long the call is when the window is shorter", () => {
    const content = "x\n".repeat(30);
    const printed = rows("write_file", { file_path: "a", content }, { rows: 24 });
    expect(printed.at(-1)).toBe(t.approveLong(printed.length - 1));
    expect(rows("write_file", { file_path: "a", content }, { rows: 60 })).not.toContain(
      t.approveLong(printed.length - 1),
    );
  });
});

describe("where a person at the terminal is asked", () => {
  const real = [process.stdout.isTTY, process.stderr.isTTY];
  const shows = (stdout: boolean, stderr: boolean) => {
    process.stdout.isTTY = stdout;
    process.stderr.isTTY = stderr;
  };
  afterEach(() => {
    [process.stdout.isTTY, process.stderr.isTTY] = real as [boolean, boolean];
    vi.restoreAllMocks();
  });

  it("is the wanted output, the other one, or nowhere", () => {
    vi.spyOn(fs, "openSync").mockImplementation(() => {
      throw new Error("ENXIO");
    });
    shows(true, true);
    expect(terminalOutput(process.stdout)?.stream).toBe(process.stdout);
    expect(terminalOutput(process.stderr)?.stream).toBe(process.stderr);
    shows(false, true);
    expect(terminalOutput(process.stdout)?.stream).toBe(process.stderr);
    shows(false, false);
    expect(terminalOutput(process.stdout)).toBeNull();
  });
});
