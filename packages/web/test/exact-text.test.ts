// @vitest-environment jsdom
/**
 * Text shown so that it can be checked (src/components/ui/exact-text.tsx), which the approval card
 * draws a command and a file's content with. jsdom lays nothing out, so the heights of the box and
 * of its rows are given.
 *
 * - Given a text that runs past its box, then the line under it says how many rows are below, fewer
 *   as the box is scrolled, and opening it whole takes the box's limit away.
 * - Given a text that fits, then no such line stands under it.
 * - Given a file's content longer than is drawn at once, then what is not drawn is counted too, and
 *   opening it draws every line; a command is drawn whole, however long.
 * - Given a character nobody would see below the box's edge, then the box is open from the start, a
 *   command's as well as a change's, and a person can fold it. Above the edge, it opens nothing.
 * - Given one long line with many changes, then every part of it is there, each mark once.
 * - Given marks, then they are told apart from the text's own characters, and a tab keeps its width.
 */
import { act, createElement as h } from "react";
import { visibleLines, type VisibleLine } from "@prismshadow/penguin-core/interfaces";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ExactDiff, ExactText } from "../src/components/ui/exact-text";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { button, click, hasButton, mount, unmountAll } from "./helpers/dom";

/** A row as a theme with its own spacing sets it: the box may not take it for 20 px. */
const ROW = 22.4;
/** The padding under the last row. */
const FOOT = 16;
/** What the box measures, in rows. */
const rows = { full: 1, shown: 1 };
const sheet = document.createElement("style");
sheet.textContent = `[role="region"] { line-height: ${ROW}px; padding-bottom: ${FOOT}px }`;

beforeAll(() => {
  setActiveStrings(en);
  document.head.append(sheet);
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get: () => Math.round(rows.full * ROW + FOOT),
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => Math.round(rows.shown * ROW + (rows.shown < rows.full ? 0 : FOOT)),
  });
});
afterAll(() => {
  sheet.remove();
  delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
});
afterEach(async () => {
  await unmountAll();
});

const numbered = (count: number): VisibleLine[] =>
  Array.from({ length: count }, (_, i) => [`line ${i + 1}`]);

const show = (lines: readonly VisibleLine[], sample = false) =>
  mount(h(ExactText, { lines, label: "cmd", sample }));

/** Scrolls the box down to `row`. */
async function scrollTo(box: Element, row: number): Promise<void> {
  await act(async () => {
    box.scrollTop = row * ROW;
    box.dispatchEvent(new Event("scroll"));
  });
}

describe("text that can be checked", () => {
  it("says how many rows are below its box until they have been scrolled to, or opened", async () => {
    Object.assign(rows, { full: 40, shown: 16 });
    const { container } = await show(numbered(40));
    const box = container.querySelector('[role="region"]')!;
    expect(container.textContent).toContain("24 more lines below");
    await scrollTo(box, 23);
    expect(container.textContent).toContain("1 more line below");
    await scrollTo(box, 24);
    expect(container.textContent).not.toContain("below");
    // The press stays where it is at the end of the text.
    expect(hasButton("Show all")).toBe(true);

    await scrollTo(box, 0);
    Object.assign(rows, { full: 40, shown: 40 });
    await click(button("Show all"));
    expect(container.textContent).not.toContain("below");
    expect(button("Collapse").getAttribute("aria-expanded")).toBe("true");
  });

  it("offers nothing when all of the text is in sight", async () => {
    Object.assign(rows, { full: 2, shown: 2 });
    const { container } = await show(numbered(2));
    expect(container.textContent).toBe("line 1line 2");
    expect(hasButton("Show all")).toBe(false);
  });

  it("counts what it has not drawn of a file's content, and draws every line of a command", async () => {
    Object.assign(rows, { full: 1000, shown: 16 });
    const { container } = await show(numbered(1200), true);
    expect(container.textContent).not.toContain("line 1200");
    expect(container.textContent).toContain("1184 more lines below");
    await click(button("Show all"));
    expect(container.textContent).toContain("line 1200");
    await unmountAll();
    Object.assign(rows, { full: 1200, shown: 16 });
    const whole = await show(numbered(1200));
    expect(whole.container.textContent).toContain("line 1200");
  });

  it("tells marks from the text itself, and keeps a tab's width", async () => {
    Object.assign(rows, { full: 1, shown: 1 });
    const { container } = await show([
      [
        { mark: "→", char: "\t", hidden: false },
        "cat x",
        { mark: "U+202E", char: "\u202e", hidden: true },
        "gpj.sh",
      ],
    ]);
    expect(container.textContent).toBe("→\tcat xU+202Egpj.sh");
    const marks = [...container.querySelectorAll("[data-exact-mark]")].map((m) => m.textContent);
    expect(marks).toEqual(["U+202E"]);
  });
});

describe("a character nobody would see", () => {
  const lines = (marked: number) =>
    Array.from({ length: 30 }, (_, i) => (i === marked ? "one\u200btwo" : `line ${i + 1}`)).join(
      "\n",
    );
  const draw = {
    command: (marked: number) => h(ExactText, { lines: visibleLines(lines(marked)), label: "cmd" }),
    change: (marked: number) => h(ExactDiff, { before: "", after: lines(marked), label: "change" }),
  };
  const open = (container: Element) =>
    container.querySelector("button[aria-expanded]")!.getAttribute("aria-expanded");

  it.each(["command", "change"] as const)("below the edge opens a %s", async (kind) => {
    Object.assign(rows, { full: 30, shown: 12 });
    const { container } = await mount(draw[kind](25));
    expect(container.querySelectorAll("[data-exact-mark]")).toHaveLength(1);
    expect(open(container)).toBe("true");
    await click(button(en.nav.collapseGroup));
    expect(open(container)).toBe("false");
    await unmountAll();
    expect(open((await mount(draw[kind](3))).container)).toBe("false");
  });
});

it("draws a long line with many changed words without reading it again for each", async () => {
  Object.assign(rows, { full: 2, shown: 2 });
  const line = (changed: boolean) =>
    Array.from({ length: 4000 }, (_, i) =>
      i % 20 === 0
        ? `"k${i}":"${changed ? "new" : "old"}\u200b${i}"`
        : `"key${i}":"some value ${i}"`,
    ).join(",");
  const drawn = await mount(
    h(ExactDiff, { before: line(false), after: line(true), label: "change" }),
  );
  const added = drawn.container.querySelector('[data-kind="add"]')!;
  expect(added.querySelectorAll("[data-exact-mark]")).toHaveLength(200);
  expect(added.textContent).toContain('"key3999":"some value 3999"');
});
