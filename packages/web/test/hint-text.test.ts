/**
 * What a hover hint reads off the page (src/lib/hint-text.ts).
 *
 * - A hint shows for an element with no visible text of its own, or one whose visible text is cut
 *   off, never for a label the reader can already read in full. An SVG's text and anything
 *   `aria-hidden` are not read as words; a hint marked `data-tooltip-extra` opens all the same.
 * - Given a line shortened by an ellipsis or a line clamp, when the pointer rests on it or on a
 *   span inside it, then it is the line asked about.
 * - Given a row control holding a title and a description, then both lines are candidates, in order.
 * - Given a panel that merely contains shortened rows, then nothing is asked about.
 * - Given a title that scrolls its own tail into view (`data-tooltip-owned`), then no full-text hint
 *   is added inside it.
 * - The whole text shows as code for a monospace line (a path), as text otherwise, and a blank line
 *   asks for nothing.
 */
import { describe, expect, it } from "vitest";
import {
  hintAllowed,
  hintRequest,
  isCutOff,
  lineRequest,
  readingText,
  shortenedLines,
  shortensText,
  type LineNode,
  type LineStyle,
  type ReadingNode,
} from "../src/lib/hint-text";

const OWNED = "data-tooltip-owned";

const clip = (scrollWidth: number, clientWidth: number, scrollHeight = 16, clientHeight = 16) => ({
  scrollWidth,
  clientWidth,
  scrollHeight,
  clientHeight,
});

describe("isCutOff", () => {
  it("reads overflow on either axis as cut off", () => {
    expect(isCutOff(clip(240, 120))).toBe(true);
    expect(isCutOff(clip(100, 100, 40, 20))).toBe(true);
  });

  it("forgives the pixel of overflow layout reports for text that fits", () => {
    expect(isCutOff(clip(101, 100, 17, 16))).toBe(false);
    expect(isCutOff(clip(100, 100))).toBe(false);
  });
});

describe("hintAllowed", () => {
  it("shows the hint of an element with no text of its own (an icon, a chart mark)", () => {
    expect(hintAllowed("", [clip(24, 24)])).toBe(true);
    expect(hintAllowed("   ", [])).toBe(true);
  });

  it("shows the hint when the visible text is cut off anywhere inside", () => {
    expect(hintAllowed("A very long Session title", [clip(200, 200), clip(320, 180)])).toBe(true);
  });

  it("shows no hint for text that is fully visible, whatever the hint would add", () => {
    expect(hintAllowed("3 min ago", [clip(60, 60), clip(58, 60)])).toBe(false);
    expect(hintAllowed("Copy prompt", [])).toBe(false);
  });
});

describe("what counts as visible text, and the mark that overrides it", () => {
  const text = (value: string): ReadingNode => ({ nodeType: 3, nodeValue: value, childNodes: [] });
  const el = (
    localName: string,
    children: ReadingNode[],
    attrs: Record<string, string> = {},
  ): ReadingNode => ({
    nodeType: 1,
    nodeValue: null,
    localName,
    childNodes: children,
    getAttribute: (name) => attrs[name] ?? null,
  });

  it("skips an SVG's text and anything aria-hidden: an avatar's initial or a letter icon is no label", () => {
    const avatar = el("span", [el("svg", [el("text", [text("A")])])]);
    const caseToggle = el("button", [el("span", [text("Aa")], { "aria-hidden": "true" })]);
    const labelled = el("button", [text("Clear "), el("span", [text("exited")])]);
    expect(readingText(avatar)).toBe("");
    expect(readingText(caseToggle)).toBe("");
    expect(readingText(labelled)).toBe("Clear exited");
    expect(hintAllowed(readingText(avatar), [clip(16, 16)])).toBe(true);
  });

  it("opens a hint marked data-tooltip-extra over text that is fully visible, React's false left unmarked", () => {
    const request = (extra: string) => {
      const attrs: Record<string, string> = {
        "data-tooltip": "Their captured output is discarded too",
        "data-tooltip-extra": extra,
      };
      return hintRequest({ getAttribute: (name: string) => attrs[name] ?? null });
    };
    expect(request("true")?.extra).toBe(true);
    expect(request("false")?.extra).toBe(false);
    expect(hintAllowed("Clear exited", [clip(80, 80)], true)).toBe(true);
  });
});

describe("a data-tooltip request", () => {
  const el = (attrs: Record<string, string>) => ({
    getAttribute: (name: string) => attrs[name] ?? null,
  });

  it("reads the text, the kind and the side, defaulting to a label below", () => {
    expect(hintRequest(el({ "data-tooltip": "Rename" }))).toEqual({
      label: "Rename",
      content: "label",
      placement: "bottom",
      extra: false,
    });
    expect(
      hintRequest(
        el({
          "data-tooltip": "npm run dev",
          "data-tooltip-content": "code",
          "data-tooltip-placement": "right",
        }),
      ),
    ).toEqual({ label: "npm run dev", content: "code", placement: "right", extra: false });
  });

  it("asks for nothing when the text is missing or blank", () => {
    expect(hintRequest(el({}))).toBeNull();
    expect(hintRequest(el({ "data-tooltip": "  " }))).toBeNull();
  });
});

describe("a shortened line with no hint of its own", () => {
  const plain: LineStyle = { textOverflow: "clip", lineClamp: "none", fontFamily: "Inter" };
  const ellipsis: LineStyle = { ...plain, textOverflow: "ellipsis" };

  /** A hand-built element: a tag, its attributes, how it sets its text, and its children. */
  interface FakeNode extends LineNode {
    name: string;
    style: LineStyle;
    children: FakeNode[];
  }
  const node = (
    name: string,
    style: LineStyle,
    children: FakeNode[] = [],
    attrs: string[] = [],
  ): FakeNode => {
    const self: FakeNode = {
      name,
      style,
      children,
      parentElement: null,
      hasAttribute: (attr) => attrs.includes(attr),
      matches: (selector) => selector.split(",").some((s) => s.trim().split(/[[.]/)[0] === name),
      querySelectorAll: () => descendants(self),
    };
    for (const child of children) child.parentElement = self;
    return self;
  };
  const descendants = (n: FakeNode): FakeNode[] =>
    n.children.flatMap((child) => [child, ...descendants(child)]);
  const styleOf = (n: FakeNode) => n.style;

  it("counts an ellipsis or a line clamp as shortening, plain clipping as not", () => {
    expect(shortensText(ellipsis)).toBe(true);
    expect(shortensText({ ...plain, lineClamp: "2" })).toBe(true);
    expect(shortensText(plain)).toBe(false);
    expect(shortensText({ ...plain, lineClamp: "" })).toBe(false);
  });

  it("asks about the line the pointer rests on, or the shortened line around it", () => {
    const text = node("span", plain);
    const line = node("p", ellipsis, [text]);
    node("div", plain, [line]);
    expect(shortenedLines(line, styleOf)).toEqual({ at: line, lines: [line] });
    expect(shortenedLines(text, styleOf)).toEqual({ at: line, lines: [line] });
  });

  it("offers every line of a row control, title and description in order", () => {
    const title = node("span", ellipsis);
    const description = node("p", ellipsis);
    const row = node("button", plain, [node("div", plain, [title, description])]);
    expect(shortenedLines(row, styleOf)).toEqual({ at: row, lines: [title, description] });
  });

  it("asks about nothing on a panel that merely holds shortened rows", () => {
    const panel = node("div", plain, [node("button", plain, [node("span", ellipsis)])]);
    expect(shortenedLines(panel, styleOf)).toBeNull();
  });

  it("adds nothing inside a subtree whose hint someone else decides", () => {
    const scrolling = node("span", ellipsis, [node("span", plain)], [OWNED]);
    expect(shortenedLines(scrolling, styleOf)).toBeNull();
    expect(shortenedLines(scrolling.children[0]!, styleOf)).toBeNull();
    const wrapped = node("span", plain, [node("span", ellipsis)], [OWNED]);
    expect(shortenedLines(wrapped.children[0]!, styleOf)).toBeNull();
    const row = node("button", plain, [wrapped, node("span", ellipsis)]);
    expect(shortenedLines(row, styleOf)?.lines).toEqual([row.children[1]]);
  });

  it("shows the whole text in the code panel for a monospace line, the text panel otherwise", () => {
    const mono = { ...ellipsis, fontFamily: 'ui-monospace, "JetBrains Mono", monospace' };
    expect(lineRequest("  feedback/review-style.md ", mono)).toEqual({
      label: "feedback/review-style.md",
      content: "code",
      placement: "bottom",
      extra: false,
    });
    expect(lineRequest("A long memory description", ellipsis)?.content).toBe("text");
    expect(lineRequest("   ", ellipsis)).toBeNull();
  });
});
