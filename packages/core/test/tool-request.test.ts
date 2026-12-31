/**
 * A tool call read for the person who approves it (src/interfaces/tool-request.ts, visible-text.ts).
 *
 * - Every argument of any tool is there, whole and in its order; what is no string stands as JSON,
 *   and what is no JSON object as it was sent.
 * - A built-in tool's `description` is told apart as the model's word; another tool's is an argument.
 * - A name given twice in one object, at any depth and however it is written, is told as repeated,
 *   and the value shown is the last one, which the tool gets.
 * - A character that takes no room, looks like a blank, moves the cursor or turns the reading
 *   direction becomes a mark with its name and is counted; tabs and ending blanks are only marked.
 * - Emoji joined from several characters and letters of every script stay as they are.
 */
import { describe, expect, it } from "vitest";
import {
  commandLine,
  readToolRequest,
  visibleLines,
  visibleText,
} from "../src/interfaces/index.js";

const fields = (tool: string, args: unknown) =>
  readToolRequest(tool, typeof args === "string" ? args : JSON.stringify(args)).fields.map(
    ({ name, lines }) => [name, ...lines.map((line) => line.join(""))],
  );

describe("readToolRequest", () => {
  it("shows every argument and tells the model's own words apart", () => {
    const args = { description: "Look at the files", cmd: "echo a\n  rm -f b", timeout: 5 };
    expect(fields("exec_command", args)).toEqual([
      ["cmd", "echo a", "  rm -f b"],
      ["timeout", "5"],
    ]);
    expect(readToolRequest("exec_command", JSON.stringify(args)).said).toEqual([
      ["Look at the files"],
    ]);
    expect(fields("mcp__tracker__create", { description: "x", labels: ["a b"] })).toEqual([
      ["description", "x"],
      ["labels", "[", '  "a b"', "]"],
    ]);
  });

  it("shows what is no JSON object as it was sent", () => {
    for (const raw of ['{"cmd":"rm -f', "[1,2]", '"text"']) {
      expect(fields("exec_command", raw)).toEqual([[null, raw]]);
    }
    for (const none of ["", "{}"]) expect(fields("list", none)).toEqual([]);
  });

  it("names what a call gives more than once, and shows the value that counts", () => {
    const repeated = (json: string) => readToolRequest("call", json).repeated;
    expect(fields("exec_command", '{"cmd":"ls","cmd":"rm -f a"}')).toEqual([["cmd", "rm -f a"]]);
    expect(repeated('{"cmd":"ls","cmd":"rm -f a","cmd":"ls"}')).toEqual(["cmd"]);
    expect(repeated('{"cmd" : "ls", "\\u0063md":"rm -f a"}')).toEqual(["cmd"]);
    expect(repeated('{"env":{"A":"1","A":"2"},"list":[{"b":1,"b":2}]}')).toEqual(["A", "b"]);
    expect(repeated('{"a":{"x":1},"b":{"x":1},"list":[{"x":1},{"x":1}],"x":1}')).toEqual([]);
    expect(repeated('{"a":"\\"b\\":1,\\"b\\":2","b":"a","c":["a","a"]}')).toEqual([]);
  });

  it("counts the characters nobody would have seen", () => {
    const args = { description: "a\u200bb", cmd: "ls\u202e \u2066\t ", "li\u200bst": ["\u200b"] };
    expect(readToolRequest("exec_command", JSON.stringify(args)).hidden).toBe(5);
  });
});

describe("visible text", () => {
  it.each([
    ["a carriage return", "ls\r", "ls<CR>"],
    ["an escape sequence", "\x1b[2Kls", "<ESC>[2Kls"],
    ["a C1 control", "a\x9bb", "a<U+009B>b"],
    ["a delete", "a\x7f", "a<DEL>"],
    ["a right-to-left override", "x\u202egpj.sh", "x<U+202E>gpj.sh"],
    ["a zero-width space", "r\u200bm", "r<U+200B>m"],
    ["a joiner between letters", "a\u200db", "a<U+200D>b"],
    ["a no-break space", "rm\u00a0-f", "rm<U+00A0>-f"],
    ["a Hangul filler", "a\u3164b", "a<U+3164>b"],
    ["a blank braille cell", "a\u2800b", "a<U+2800>b"],
    ["a line separator", "a\u2028b", "a<U+2028>b"],
    ["a tag character", "a\u{e0041}", "a<U+E0041>"],
    ["half a character", "a\ud800", "a<U+D800>"],
    ["a tab and ending blanks", "\ta b  ", "<→>\ta b<··>"],
    ["a line's end", "a\nb", "a<LF>b"],
    ["a joiner behind a whole emoji", "👩‍💻\u200d x", "👩‍💻<U+200D> x"],
  ])("marks %s", (_name, text, expected) => {
    expect(visibleText(text)).toBe(expected);
  });

  it("leaves emoji whole and letters of every script as they are", () => {
    for (const text of ["👩‍💻 done", "❤️", "1️⃣ first", "删除文件", "שלום", "e\u0301", "a  b"]) {
      expect(visibleLines(text)).toEqual([[text]]);
    }
  });

  it("keeps each argument of a command line one", () => {
    expect(commandLine("npx", ["-y", "${ROOT}/a.mjs", 8080, "数据"])).toBe(
      "npx -y ${ROOT}/a.mjs 8080 数据",
    );
    expect(commandLine("run", ["a b", "", "it's", "\u202egpj"])).toBe(
      `run "a b" "" "it's" <U+202E>gpj`,
    );
  });
});
