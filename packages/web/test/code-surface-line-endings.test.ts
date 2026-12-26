// @vitest-environment jsdom
/**
 * A numbered code surface (the Files panel's FileSource) coloured by
 * the app's own highlighter — the real Shiki engine, which jsdom runs on the main thread.
 *
 * - Given a file with LF or with CRLF line endings, every line with code on it is coloured. Shiki
 *   drops the carriage return the surface keeps, so a CRLF line has to be matched without it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { CodeHighlighterProvider } from "../src/lib/highlight/use-code-layout";
import { FileSource } from "@prismshadow/penguin-library-workspace/web/files/source";
import { highlightCode } from "../src/lib/highlight/code-highlight";
import { mount, unmountAll, waitFor } from "./helpers/dom";

const LINES = [
  "// A small module.",
  "",
  "export function double(x: number): number {",
  "  return x * 2;",
  "}",
  "",
  "export const LIMIT = 42;",
];

const lineElements = () => [
  ...document.querySelectorAll<HTMLElement>("[data-slot=source-code] .line"),
];
const coloured = (line: HTMLElement) => line.querySelector("span[style]") !== null;

afterEach(async () => {
  await unmountAll();
});

describe("a numbered surface's colours", () => {
  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
  ])("colour every line of a %s file", async (_, eol) => {
    const code = LINES.join(eol);
    // The engine and the grammar load on the first call; this waits for them, not for time.
    await highlightCode(code, "ts", { blockLines: true });

    await mount(
      h(CodeHighlighterProvider, {
        highlight: highlightCode,
        children: h(FileSource, { language: "ts", code, wrap: false }),
      }),
    );
    await waitFor(() => lineElements().some(coloured), 50);

    expect(lineElements().map(coloured)).toEqual(LINES.map((line) => line !== ""));
  });
});
