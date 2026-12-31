/**
 * What the approval block says a waiting call will do (src/lib/approval-request.ts). How a call is
 * read and its hidden characters marked is core's (packages/core/test/tool-request.test.ts).
 *
 * - Given any tool, then every argument is a field with its whole value, and what the model said
 *   about the call comes apart from them, under words that name it as the agent's.
 * - Given a path that leads outside the workspace, only since the call was allowed or as far as
 *   could be checked, an argument named twice or characters nobody would see, then it warns.
 * - Given no arguments, an empty one, or ones that are no JSON object, then the block says so or
 *   shows them as sent.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { ExactLine } from "@prismshadow/penguin-ui";
import { shownRequest } from "../src/lib/approval-request";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

beforeAll(() => setActiveStrings(en));

/** A field's name and its value, marks in angle brackets. */
const text = ({ label, lines }: { label: string; lines: readonly ExactLine[] }) => [
  label,
  ...lines.map((line) => line.map((p) => (typeof p === "string" ? p : `<${p.mark}>`)).join("")),
];

describe("shownRequest", () => {
  it("gives every argument whole, and the agent's description apart", () => {
    const file_path = "links/deep/down/in/the/tree/notes.md";
    const args = { description: "Take a note", file_path, content: "a\n  b" };
    const request = shownRequest("write_file", JSON.stringify(args));
    expect(request.fields.map(text)).toEqual([
      ["file_path", file_path],
      ["content", "a", "  b"],
    ]);
    expect(text(request.said!)).toEqual([en.chat.approvalSaid, "Take a note"]);
    expect(request.warnings).toEqual([]);
  });

  it.each([
    [{ path: "/srv/a\u202etxt" }, en.chat.approvalOutside("/srv/a<U+202E>txt")],
    [{ path: "/srv/a", moved: true as const }, en.chat.approvalMoved("/srv/a")],
    [{ path: "/mnt/a", unchecked: true as const }, en.chat.approvalUnchecked("/mnt/a", false)],
  ])("warns of a path the server reports as %o", (outside, warning) => {
    expect(shownRequest("read_file", '{"file_path":"link"}', outside).warnings).toEqual([warning]);
  });

  it("warns of an argument named twice and of characters nobody would see", () => {
    expect(shownRequest("exec_command", '{"cmd":"ls","cmd":"rm a\u200b"}').warnings).toEqual([
      en.chat.approvalRepeated("cmd"),
      en.chat.approvalHidden(1),
    ]);
  });

  it("says when there is nothing, and shows what it cannot read as sent", () => {
    expect(shownRequest("list", "{}").fields.map(text)).toEqual([[en.chat.approvalNoArguments]]);
    expect(shownRequest("list", '{"a":""}').fields.map(text)).toEqual([
      ["a", `<${en.chat.approvalEmpty}>`],
    ]);
    expect(shownRequest("exec_command", '{"cmd":"rm -f').fields.map(text)).toEqual([
      [en.chat.approvalRaw, '{"cmd":"rm -f'],
    ]);
  });
});
