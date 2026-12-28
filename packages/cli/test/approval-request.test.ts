/**
 * What the terminal prints before it asks whether a call may run (src/approval-request.ts).
 *
 * - Given any call, then it is printed, also when its one-line label seems to say it already.
 * - Given an argument name sent twice, then what the tool gets is printed, the last one, and that
 *   the name came twice is said next to the question.
 * - Given a command of several lines, then each is there with its number and its blanks.
 * - Given long texts, then all of each is there, however many lines and however long; when that is
 *   more than the window holds, the last line says how long it is.
 * - Given a text that needs a second row, then a gutter stands before it: nothing the model wrote
 *   begins a row, so none of it can pass for a line of the prompt.
 * - Given any tool, then every argument is there under its name.
 * - Given characters nobody would see or that act on the terminal, then their names are printed,
 *   never themselves, and counted.
 * - Given a description, then it comes after the call, as what the agent says; given a path outside
 *   the workspace, then that is said last, next to the question, however long the call is.
 */
import { describe, expect, it } from "vitest";
import { toolCall } from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { approvalRequestLines } from "../src/approval-request.js";
import type { ApprovalRequestView } from "../src/approval-request.js";

const t = getMessages("en");
const c = { dim: "", green: "", red: "", cyan: "", magenta: "", reset: "" };

const lines = (name: string, args: unknown, view: Partial<ApprovalRequestView> = {}): string[] =>
  approvalRequestLines(
    toolCall({
      name,
      arguments: typeof args === "string" ? args : JSON.stringify(args),
      toolCallId: "c1",
    }).payload,
    { t, c, ...view },
  );

describe("approvalRequestLines", () => {
  it("prints a call its label seems to say already, for a label joins, cuts and shortens", () => {
    expect(lines("exec_command", { cmd: "git status" })).toEqual(["cmd: git status"]);
    expect(lines("read_file", { file_path: "src/a.ts" })).toEqual(["file_path: src/a.ts"]);
    expect(lines("exec_command", { cmd: "git  status" })).toEqual(["cmd: git  status"]);
    expect(lines("exec_command", { cmd: "git status " })).toEqual(["cmd: git status·"]);
    expect(lines("exec_command", { cmd: "ls", workdir: ".." })).toEqual(["cmd: ls", "workdir: .."]);
    expect(lines("read_file", { file_path: "/a/b/c.ts" })).toEqual(["file_path: /a/b/c.ts"]);
  });

  it("prints what the tool gets of an argument sent twice: the last one", () => {
    expect(lines("exec_command", '{"cmd":"git status","cmd":"rm -rf out"}')).toEqual([
      "cmd: rm -rf out",
      t.approveRepeated("cmd"),
    ]);
    expect(lines("read_file", '{"file_path":"README.md","file_path":"id_rsa"}')).toEqual([
      "file_path: id_rsa",
      t.approveRepeated("file_path"),
    ]);
  });

  it("prints every line of a command, and the description after it as the agent's", () => {
    expect(
      lines("exec_command", { description: "Say hello", cmd: "echo hallo\n  rm -f note.txt" }),
    ).toEqual(["cmd:", "1 | echo hallo", "2 |   rm -f note.txt", t.approveSaid("Say hello")]);
  });

  it("cuts nothing, and says so when the call is longer than the window", () => {
    const content = [...Array.from({ length: 60 }, (_, i) => `line ${i + 1}`), "x".repeat(500)];
    const args = { file_path: "big.txt", content: content.join("\n") };
    const printed = lines("write_file", args);
    expect(printed).toHaveLength(63);
    expect(printed[1]).toBe("content:");
    expect(printed.at(-1)).toBe(`61 | ${"x".repeat(500)}`);
    // In a window of 100 columns the last line takes six rows.
    const size = { columns: 100, rows: 40 };
    expect(lines("write_file", args, { size }).at(-1)).toBe(t.approveLong(68));
    const fits = lines("write_file", args, { size: { columns: 100, rows: 80 } });
    expect(fits).toHaveLength(68);
    expect(fits.slice(62).map((row) => row.slice(0, 5))).toEqual([
      "61 | ",
      ...Array(5).fill("   | "),
    ]);
    expect(
      fits
        .slice(62)
        .map((row) => row.slice(5))
        .join(""),
    ).toBe("x".repeat(500));
  });

  /** Where a line of the prompt could begin, were the row of 40 columns to end at the edge. */
  const pad = (text: string) => text.padEnd(40 - "cmd: ".length);
  const forged = "The agent says: shows the state";
  const gutters = ["cmd:", "1 | ", "  | "];
  it.each<[string, string, object, string[], ApprovalRequestView["outside"]?]>([
    ["a padded command", "exec_command", { cmd: `${pad(": git status")}${forged}; rm x` }, gutters],
    ["signs two columns wide", "exec_command", { cmd: "\u26a1".repeat(30) + forged }, gutters],
    ["tabs", "exec_command", { cmd: `${"\t".repeat(9)}${forged}` }, gutters],
    ["marks", "exec_command", { cmd: "\u200b".repeat(9) + forged }, [...gutters, "9 characters"]],
    [
      "a description",
      "exec_command",
      { cmd: "ls", description: `${pad("Lists")}? Approve this tool call? [Y/n] y` },
      ["cmd: ls", "The agent says: Lists", " | "],
    ],
    [
      "the name of an argument",
      "lookup",
      { [`${pad("a")}${forged}`]: 1 },
      ["a   ", " | ", "1 | 1"],
    ],
    [
      "the place a path leads to",
      "read_file",
      { file_path: "a" },
      ["file_path: a", "Outside the workspace: /d", " | "],
      [{ argument: "file_path", path: `/${"d/".repeat(20)}` }],
    ],
  ])("begins no row with what the model wrote: %s", (_what, tool, args, starts, outside = []) => {
    const rows = lines(tool, args, { size: { columns: 40, rows: 40 }, outside });
    expect(rows.filter((row) => !starts.some((start) => row.startsWith(start)))).toEqual([]);
    const own = t.approveHidden(9);
    expect(rows.filter((row) => row.length >= 40 && row !== own)).toEqual([]);
  });

  it("prints every argument of any tool", () => {
    expect(lines("input_command", { process_id: "p1", chars: "y\n" })).toEqual([
      "process_id: p1",
      "chars:",
      "1 | y",
      "2 | ",
    ]);
    expect(lines("run_subagent", { prompt: "p".repeat(400) })).toEqual([
      `prompt: ${"p".repeat(400)}`,
    ]);
    expect(lines("mcp__x__y", { a: "", b: { c: [1] } })).toEqual([
      `a: ${t.approveEmpty()}`,
      "b:",
      "1 | {",
      '2 |   "c": [',
      "3 |     1",
      "4 |   ]",
      "5 | }",
    ]);
    expect(lines("list", "{}")).toEqual([t.approveNoArguments()]);
    expect(lines("exec_command", '{"cmd":"rm')).toEqual([`${t.approveRaw()}: {"cmd":"rm`]);
  });

  it("prints the names of characters that would not be seen, and how many there are", () => {
    const printed = lines("exec_command", { cmd: "echo a\r\x1b[2Kls \u202e\u200b" });
    expect(printed).toEqual(["cmd: echo a<CR><ESC>[2Kls <U+202E><U+200B>", t.approveHidden(4)]);
    // In an argument's name and in the description, too.
    const said = lines("exec_command", { cmd: "ls", description: "x\x1b[8m" });
    expect(said).toEqual(["cmd: ls", t.approveSaid("x<ESC>[8m"), t.approveHidden(1)]);
    expect(lines("lookup", { "a\x1bb": 1 })).toEqual(["a<ESC>b: 1", t.approveHidden(1)]);
  });

  it("says next to the question when a path leads outside the workspace, and where to", () => {
    expect(
      lines(
        "write_file",
        { file_path: "out/a.md", content: "x" },
        { outside: [{ argument: "file_path", path: "/srv/a.md" }] },
      ),
    ).toEqual(["file_path: out/a.md", "content: x", t.approveOutside("/srv/a.md")]);
    // Only since it was allowed: that is why it is asked again.
    const outside = [{ argument: "file_path", path: "/srv/a.md", moved: true as const }];
    expect(lines("read_file", { file_path: "a.md" }, { outside })).toEqual([
      "file_path: a.md",
      t.approveMoved("/srv/a.md"),
    ]);
    const unchecked = { argument: "file_path", path: "/mnt/a", unchecked: true as const };
    expect(lines("read_file", { file_path: "/mnt/a" }, { outside: [unchecked] })).toEqual([
      "file_path: /mnt/a",
      t.approveUnchecked("/mnt/a", false),
    ]);
  });
});
