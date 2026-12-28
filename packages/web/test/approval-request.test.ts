/**
 * What the approval block says a waiting call will do (src/lib/approval-request.ts).
 *
 * - Given a command of several lines, then the block gets each of them, blanks included, in a box.
 * - Given any tool, then every argument is a field with its whole value: a path is never
 *   shortened, and a plugin's nested arguments are there.
 * - Given the model described the call, then that comes apart from the fields, under words that
 *   name it as the agent's.
 * - Given characters nobody would see, in a value or in the description, then the block warns how
 *   many there are; given none, it does not.
 * - Given the server says a path leads outside the workspace, or has come to since the call was
 *   allowed, then the block warns of it and says where to.
 * - Given an argument named twice, then the block warns of it.
 * - Given several texts that need a box, then each gets fewer rows, a command as many as ever.
 * - Given no arguments, or ones that are no JSON object, then the block says so or shows them raw.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { ExactLine } from "@prismshadow/penguin-ui";
import { shownRequest } from "../src/lib/approval-request";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

beforeAll(() => setActiveStrings(en));

/** A value's lines as text, its marks in angle brackets. */
const text = (lines: readonly ExactLine[]): string[] =>
  lines.map((line) => line.map((p) => (typeof p === "string" ? p : `<${p.mark}>`)).join(""));

const shown = (tool: string, args: unknown, outside?: Parameters<typeof shownRequest>[2]) =>
  shownRequest(tool, JSON.stringify(args), outside);

describe("shownRequest", () => {
  it("gives every line of a command, whatever the description says", () => {
    const request = shown("exec_command", {
      description: "Look at the files",
      cmd: "echo hallo\n  rm -f note.txt",
    });
    expect(request.fields).toHaveLength(1);
    expect(text(request.fields[0]!.lines)).toEqual(["echo hallo", "  rm -f note.txt"]);
    expect(request.fields[0]).toMatchObject({ label: "cmd", boxed: true, code: true });
    expect(request.said?.label).toBe(en.chat.approvalSaid);
    expect(text(request.said!.lines)).toEqual(["Look at the files"]);
    expect(request.warnings).toEqual([]);
  });

  it("gives a path whole and says where it leads when that is outside the workspace", () => {
    const file_path = "links/deep/down/in/the/tree/notes.md";
    const request = shown("write_file", { file_path, content: "a\nb" }, [
      { argument: "file_path", path: "/srv/elsewhere/notes.md" },
    ]);
    expect(request.fields.map((f) => [f.label, text(f.lines)])).toEqual([
      ["file_path", [file_path]],
      ["content", ["a", "b"]],
    ]);
    expect(request.warnings).toEqual([en.chat.approvalOutside("/srv/elsewhere/notes.md")]);
    const odd = shown("read_file", { file_path: "link" }, [
      { argument: "file_path", path: "/srv/a\u202etxt" },
    ]);
    expect(odd.warnings).toEqual([en.chat.approvalOutside("/srv/a<U+202E>txt")]);
    const since = shown("read_file", { file_path: "link" }, [
      { argument: "file_path", path: "/srv/a", moved: true },
    ]);
    expect(since.warnings).toEqual([en.chat.approvalMoved("/srv/a")]);
    const unchecked = { argument: "file_path", path: "/mnt/a", unchecked: true as const };
    const silent = shown("read_file", { file_path: "/mnt/a" }, [
      unchecked,
      { ...unchecked, moved: true },
    ]);
    expect(silent.warnings).toEqual([
      en.chat.approvalUnchecked("/mnt/a", false),
      en.chat.approvalUnchecked("/mnt/a", true),
    ]);
  });

  it("warns of an argument the call names twice", () => {
    expect(shownRequest("exec_command", '{"cmd":"ls","cmd":"rm a"}').warnings).toEqual([
      en.chat.approvalRepeated("cmd"),
    ]);
  });

  it("lets several boxes share the room, and a command keep its own", () => {
    const rows = (tool: string, args: unknown) =>
      shown(tool, args).fields.map((f) => [f.label, f.boxed ? f.rows : 0]);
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
    expect(request.said).toBeUndefined();
    expect(request.fields.map((f) => [f.label, text(f.lines).join("\n")])).toEqual([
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
    expect(text(request.fields[0]!.lines)).toEqual(["cat x<U+202E>gpj.sh<CR>"]);
    expect(request.warnings).toEqual([en.chat.approvalHidden(3)]);
    // In an argument's name, too.
    const named = shown("mcp__tracker__create", { "ti\u200btle": "Bug" });
    expect(named.fields[0]!.label).toBe("ti<U+200B>tle");
    expect(named.warnings).toEqual([en.chat.approvalHidden(1)]);
    expect(text(shown("lookup", { "a\u202eb": 1 }).fields[0]!.lines)).toEqual(["1"]);
    expect(shown("lookup", { "a\u202eb": 1 }).fields[0]!.label).toBe("a<U+202E>b");
  });

  it("says when there are no arguments and shows unreadable ones as sent", () => {
    expect(shownRequest("list", "{}")).toMatchObject({
      fields: [],
      noFields: en.chat.approvalNoArguments,
    });
    const raw = shownRequest("exec_command", '{"cmd":"rm -f');
    expect(raw.fields.map((f) => [f.label, text(f.lines)])).toEqual([
      [en.chat.approvalRaw, ['{"cmd":"rm -f']],
    ]);
  });
});
