/**
 * What the approval card shows a waiting call will do (src/lib/approval-request.ts).
 *
 * - Given a command of several lines, then each of them is there, blanks included, in a box.
 * - Given any tool, then every argument is there with its whole value: a path is never
 *   shortened, and neither are a plugin's nested arguments.
 * - Given the model described the call, then that comes apart from what runs, in a box if it is
 *   long, whether in lines or in one.
 * - Given characters nobody would see, in a value or in the description, then they are
 *   counted; given none, the count is zero.
 * - Given the server says a path leads outside the workspace, then the place it leads to is given.
 * - Given an argument named twice, then its name is given.
 * - Given several texts that need a box, then each gets fewer rows, a command as many as ever.
 * - Given a file's content, then it is a sample; a command never is.
 * - Given no arguments, or ones that are no JSON object, then nothing is shown, or they are, as sent.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { VisibleLine } from "@prismshadow/penguin-core/interfaces";
import { shownRequest } from "../src/lib/approval-request";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

beforeAll(() => setActiveStrings(en));

/** A value's lines as text, its marks in angle brackets. */
const text = (lines: readonly VisibleLine[]): string[] =>
  lines.map((line) => line.map((p) => (typeof p === "string" ? p : `<${p.mark}>`)).join(""));

const shown = (tool: string, args: unknown, outside?: Parameters<typeof shownRequest>[2]) =>
  shownRequest(tool, JSON.stringify(args), outside);

describe("shownRequest", () => {
  it("gives every line of a command, whatever the description says", () => {
    const request = shown("exec_command", {
      description: "Look at the files",
      cmd: "echo hallo\n  rm -f note.txt",
    });
    expect(request.parts).toHaveLength(1);
    expect(text(request.parts[0]!.lines)).toEqual(["echo hallo", "  rm -f note.txt"]);
    expect(request.parts[0]).toMatchObject({
      label: "cmd",
      boxed: true,
      command: true,
      code: true,
      sample: false,
    });
    expect(text(request.said!)).toEqual(["Look at the files"]);
    expect(request.hidden).toBe(0);
  });

  it("gives a path whole, and where it leads when that is outside the workspace", () => {
    const file_path = "links/deep/down/in/the/tree/notes.md";
    const request = shown("write_file", { file_path, content: "a\nb" }, [
      { argument: "file_path", path: "/srv/elsewhere/notes.md" },
    ]);
    expect(request.parts.map((p) => [p.label, text(p.lines), p.sample])).toEqual([
      ["file_path", [file_path], false],
      ["content", ["a", "b"], true],
    ]);
    expect(request.outside).toEqual([{ path: "/srv/elsewhere/notes.md", moved: false }]);
    const odd = shown("read_file", { file_path: "link" }, [
      { argument: "file_path", path: "/srv/a\u202etxt" },
    ]);
    expect(odd.outside).toEqual([{ path: "/srv/a<U+202E>txt", moved: false }]);
  });

  it("puts a long description in a box", () => {
    const boxed = (description: string) =>
      shown("exec_command", { cmd: "ls", description }).saidBoxed;
    expect(["List the files", "a\nb\nc"].map(boxed)).toEqual([false, false]);
    expect(["a\nb\nc\nd", "a word ".repeat(40)].map(boxed)).toEqual([true, true]);
  });

  it("names what the call gives twice", () => {
    expect(shownRequest("exec_command", '{"cmd":"ls","cmd":"rm a"}').repeated).toBe("cmd");
    expect(shown("exec_command", { cmd: "ls" }).repeated).toBe("");
  });

  it("lets several boxes share the room, and a command keep its own", () => {
    const rows = (tool: string, args: unknown) =>
      shown(tool, args).parts.map((p) => [p.label, p.boxed ? p.rows : 0]);
    expect(rows("write_file", { file_path: "a", content: "a\nb" })).toEqual([
      ["file_path", 0],
      ["content", 16],
    ]);
    const edit = { file_path: "a", old_string: "a\nb", new_string: "c\nd" };
    expect(rows("edit_file", edit)).toEqual([
      ["file_path", 0],
      ["old_string", 8],
      ["new_string", 8],
    ]);
    expect(rows("exec_command", { cmd: "a\nb", stdin: "c\nd" })).toEqual([
      ["cmd", 16],
      ["stdin", 8],
    ]);
  });

  it("gives every argument of a tool it does not know", () => {
    const request = shown("mcp__tracker__create", {
      title: "Bug",
      description: "one\n\ntwo",
      options: { notify: ["a b"] },
    });
    expect(request.said).toBeNull();
    expect(request.parts.map((p) => [p.label, text(p.lines).join("\n")])).toEqual([
      ["title", "Bug"],
      ["description", "one\n\ntwo"],
      ["options", '{\n  "notify": [\n    "a b"\n  ]\n}'],
    ]);
  });

  it("counts what would not be seen, in the call and in what is said about it", () => {
    const request = shown("exec_command", {
      description: "Show\u200b it",
      cmd: "cat x\u202egpj.sh\r",
    });
    expect(text(request.parts[0]!.lines)).toEqual(["cat x<U+202E>gpj.sh<CR>"]);
    expect(request.hidden).toBe(3);
    // In an argument's name, too.
    const named = shown("mcp__tracker__create", { "ti\u200btle": "Bug" });
    expect(named.parts[0]!.label).toBe("ti<U+200B>tle");
    expect(named.hidden).toBe(1);
    expect(text(shown("lookup", { "a\u202eb": 1 }).parts[0]!.lines)).toEqual(["1"]);
    expect(shown("lookup", { "a\u202eb": 1 }).parts[0]!.label).toBe("a<U+202E>b");
  });

  it("says when there are no arguments and shows unreadable ones as sent", () => {
    expect(shownRequest("list", "{}")).toEqual({
      parts: [],
      said: null,
      saidBoxed: false,
      outside: [],
      repeated: "",
      hidden: 0,
    });
    const raw = shownRequest("exec_command", '{"cmd":"rm -f');
    expect(raw.parts.map((p) => [p.label, text(p.lines)])).toEqual([
      [en.chat.approvalRaw, ['{"cmd":"rm -f']],
    ]);
  });
});
