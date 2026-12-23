/**
 * Text made checkable (src/interfaces/visible-text.ts), as the approval card and the CLI's
 * question show it.
 *
 * - Given a text, then every line of it is there with its blanks, and only a line feed ends one.
 * - Given a character that takes no room, looks like a blank, moves the cursor or turns the
 *   reading direction, then a mark with its name stands in its place and is counted; a tab and the
 *   blanks at a line's end are marked too, as signs nobody has to be warned of.
 * - Given emoji joined from several characters, then they stay whole; the same joiner between
 *   letters is marked.
 * - Given a text, then putting the pieces' characters back together gives the text.
 * - Given a label that grows with a stream, then what is shown of it only grows, and no character
 *   in it can move the cursor or turn the line around.
 * - Given a program and its arguments, then one argument with a blank in it cannot be taken for two.
 */
import { describe, expect, it } from "vitest";
import {
  commandLine,
  hiddenCount,
  textLabel,
  visibleLine,
  visibleLines,
} from "../src/interfaces/index.js";

/** The pieces as one string, marks in angle brackets. */
const shown = (line: string): string =>
  visibleLine(line)
    .map((piece) => (typeof piece === "string" ? piece : `<${piece.mark}>`))
    .join("");

/** The characters behind the pieces. */
const chars = (text: string): string =>
  visibleLines(text)
    .map((line) => line.map((p) => (typeof p === "string" ? p : p.char)).join(""))
    .join("\n");

describe("visibleLines", () => {
  it("keeps every line and the blanks in it", () => {
    expect(visibleLines("echo hallo\n    rm -f  note.txt\n")).toEqual([
      ["echo hallo"],
      ["    rm -f  note.txt"],
      [],
    ]);
  });

  it.each([
    ["a carriage return", "ls\r", "ls<CR>"],
    ["an escape sequence", "\x1b[2Kls", "<ESC>[2Kls"],
    ["a C1 control", "a\x9bb", "a<U+009B>b"],
    ["a delete", "a\x7f", "a<DEL>"],
    ["a right-to-left override", "x\u202egpj.sh", "x<U+202E>gpj.sh"],
    ["an isolate", "\u2066x\u2069", "<U+2066>x<U+2069>"],
    ["a zero-width space", "r\u200bm", "r<U+200B>m"],
    ["a zero-width joiner between letters", "a\u200db", "a<U+200D>b"],
    ["a soft hyphen", "a\u00adb", "a<U+00AD>b"],
    ["a byte order mark", "\ufeffls", "<U+FEFF>ls"],
    ["a no-break space", "rm\u00a0-f", "rm<U+00A0>-f"],
    ["an ideographic space", "a\u3000b", "a<U+3000>b"],
    ["a Hangul filler", "a\u3164b", "a<U+3164>b"],
    ["a blank braille cell", "a\u2800b", "a<U+2800>b"],
    ["a line separator", "a\u2028b", "a<U+2028>b"],
    ["a tag character", "a\u{e0041}", "a<U+E0041>"],
    ["half a character", "a\ud800", "a<U+D800>"],
  ])("marks %s", (_name, line, expected) => {
    expect(shown(line)).toBe(expected);
    expect(hiddenCount(visibleLines(line))).toBeGreaterThan(0);
  });

  it("shows tabs and the blanks that end a line without counting them as hidden", () => {
    expect(shown("\ta b  ")).toBe("<→>a b<·><·>");
    expect(hiddenCount(visibleLines("\ta b  "))).toBe(0);
  });

  it("leaves emoji whole and letters of every script as they are", () => {
    for (const text of ["👩‍💻 done", "❤️", "1️⃣ first", "删除文件", "שלום", "e\u0301"]) {
      expect(visibleLine(text)).toEqual([text]);
    }
    expect(shown("👩‍💻\u200d x ")).toBe("👩‍💻<U+200D> x<·>");
  });

  it("loses no character", () => {
    const text = "a\u202e\tb \r\n\u200b👩‍💻\ud800 \n\n x\x1b[0m";
    expect(chars(text)).toBe(text);
  });
});

describe("textLabel", () => {
  it("puts a text on one line and names what would act on it", () => {
    expect(textLabel("  echo\n\n a \x1b[2K\u202eb ")).toBe("echo a <ESC>[2K<U+202E>b");
  });

  it("only grows while its text does", () => {
    const text = "echo 👩‍💻 \x1b[1m\u202e x  y\n z";
    let before = "";
    for (let end = 1; end <= text.length; end += 1) {
      const label = textLabel(text.slice(0, end));
      expect(label.startsWith(before)).toBe(true);
      before = label;
    }
  });
});

describe("commandLine", () => {
  it("keeps each argument one", () => {
    expect(commandLine("npx", ["-y", "@scope/server", "${ROOT}/a.mjs", "数据"])).toBe(
      "npx -y @scope/server ${ROOT}/a.mjs 数据",
    );
    expect(commandLine("run", ["a b"])).not.toBe(commandLine("run", ["a", "b"]));
    expect(commandLine("run", ["a b", "", 'say "x"', "it's"])).toBe(
      'run "a b" "" "say \\"x\\"" "it\'s"',
    );
  });

  it("names what would not be seen in an argument", () => {
    expect(commandLine("run", ["a\nb ", "\u202egpj"])).toBe('run "a<LF>b " "<U+202E>gpj"');
  });
});
