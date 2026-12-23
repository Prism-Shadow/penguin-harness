/**
 * A tool call read for the person who approves it (src/interfaces/tool-request.ts).
 *
 * - Given a call of any tool, then every argument it carries is there, whole, under its own name;
 *   strings as they are, everything else as JSON.
 * - Given a built-in tool, then what it acts on comes first, and its `description` is told apart as
 *   the model's word; another tool's `description` is an argument like any other.
 * - Given exec_command under either name of its command, or both, then the command is the one the
 *   tool runs. Given a repeated key, then the value is the one the tool gets.
 * - Given a name twice in one object, at any depth and however it is written, then it is told as
 *   repeated; the same name in two objects, or inside a text, is not.
 * - Given arguments that are no JSON object, then they are handed over as sent.
 */
import { describe, expect, it } from "vitest";
import { readToolRequest } from "../src/interfaces/index.js";

const fields = (tool: string, args: unknown) =>
  readToolRequest(tool, JSON.stringify(args)).fields.map((f) => [f.name, f.kind, f.value]);

describe("readToolRequest", () => {
  it("puts the command first and keeps its lines and blanks", () => {
    const request = readToolRequest(
      "exec_command",
      JSON.stringify({
        description: "Look at the files",
        workdir: "../other",
        cmd: "echo hallo\n  rm -f note.txt",
        run_in_background: true,
      }),
    );
    expect(request).toEqual({
      fields: [
        { name: "cmd", kind: "command", value: "echo hallo\n  rm -f note.txt" },
        { name: "workdir", kind: "path", value: "../other" },
        { name: "run_in_background", kind: "value", value: "true" },
      ],
      said: "Look at the files",
      raw: null,
      repeated: [],
    });
  });

  it("reads the command the tool runs, whichever name it came under", () => {
    expect(fields("exec_command", { command: "ls" })).toEqual([["command", "command", "ls"]]);
    // Both names: `cmd` runs, and the other is still shown.
    expect(fields("exec_command", { command: "ls", cmd: "rm -f a" })).toEqual([
      ["cmd", "command", "rm -f a"],
      ["command", "text", "ls"],
    ]);
    // A `cmd` that is no string is passed over by the tool.
    expect(fields("exec_command", { cmd: 1, command: "ls" })).toEqual([
      ["command", "command", "ls"],
      ["cmd", "value", "1"],
    ]);
    const twice = readToolRequest("exec_command", '{"cmd":"ls","cmd":"rm -f a"}');
    expect(twice.fields).toEqual([{ name: "cmd", kind: "command", value: "rm -f a" }]);
  });

  it("names what a call gives more than once", () => {
    const repeated = (json: string) => readToolRequest("call", json).repeated;
    expect(repeated('{"cmd":"ls","cmd":"rm -f a","cmd":"ls"}')).toEqual(["cmd"]);
    expect(repeated('{"cmd" : "ls", "\\u0063md":"rm -f a"}')).toEqual(["cmd"]);
    expect(repeated('{"env":{"A":"1","A":"2"},"list":[{"b":1,"b":2}]}')).toEqual(["A", "b"]);
    expect(repeated('{"a":{"x":1},"b":{"x":1},"list":[{"x":1},{"x":1}],"x":1}')).toEqual([]);
    expect(repeated('{"a":"\\"b\\":1,\\"b\\":2","b":"a","c":["a","a"]}')).toEqual([]);
  });

  it("puts a file's path and what is written to it first, the path whole", () => {
    const file_path = "/a/very/long/way/down/to/notes.md";
    expect(
      fields("edit_file", { replace_all: false, new_string: "b", old_string: "a", file_path }),
    ).toEqual([
      ["file_path", "path", file_path],
      ["old_string", "text", "a"],
      ["new_string", "text", "b"],
      ["replace_all", "value", "false"],
    ]);
  });

  it("shows every argument of a tool it does not know, nested ones as JSON", () => {
    const request = readToolRequest(
      "mcp__tracker__create",
      JSON.stringify({ description: "two\nlines", labels: ["a b", "c"], project: null }),
    );
    expect(request.said).toBeNull();
    expect(request.fields).toEqual([
      { name: "description", kind: "text", value: "two\nlines" },
      { name: "labels", kind: "value", value: '[\n  "a b",\n  "c"\n]' },
      { name: "project", kind: "value", value: "null" },
    ]);
  });

  it("hands over what is no JSON object as it was sent", () => {
    for (const raw of ['{"cmd":"rm -f', "[1,2]", '"text"']) {
      expect(readToolRequest("exec_command", raw)).toEqual({
        fields: [],
        said: null,
        raw,
        repeated: [],
      });
    }
    expect(readToolRequest("list", "")).toEqual({
      fields: [],
      said: null,
      raw: null,
      repeated: [],
    });
    expect(readToolRequest("list", "{}")).toEqual({
      fields: [],
      said: null,
      raw: null,
      repeated: [],
    });
  });
});
