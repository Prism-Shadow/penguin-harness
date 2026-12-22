// @vitest-environment jsdom
/**
 * Text shown so that it can be checked — the UI package's `ExactText`, which the approval block
 * draws a command and a file's content with. jsdom lays nothing out, so the heights of the box and
 * of its rows are given.
 *
 * - Given a text that runs past its box, then the line under it says how many rows are below, fewer
 *   as the box is scrolled, and opening it whole takes the box's limit away.
 * - Given a text that fits, then no such line stands under it.
 * - Given a text longer than is drawn at once, then what is not drawn is counted too, and opening
 *   it draws every line.
 * - Given marks, then they are told apart from the text's own characters, and a tab keeps its width.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { ExactText } from "../src/index";
import type { ExactLine } from "../src/index";
import { button, click, hasButton, mount, unmountAll } from "./helpers/dom";

/** A row as a theme with its own spacing sets it: the box may not take it for 20 px. */
const ROW = 22.4;
/** What the box measures, in rows. */
const rows = { full: 1, shown: 1 };
const sheet = document.createElement("style");
sheet.textContent = `[role="region"] { line-height: ${ROW}px }`;

beforeAll(() => {
  document.head.append(sheet);
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get: () => Math.round(rows.full * ROW),
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => Math.round(rows.shown * ROW),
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

const numbered = (count: number): ExactLine[] =>
  Array.from({ length: count }, (_, i) => [`line ${i + 1}`]);

const show = (lines: readonly ExactLine[]) => mount(h(ExactText, { lines, label: "cmd" }));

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

  it("counts the lines it has not drawn yet, and draws them when opened", async () => {
    Object.assign(rows, { full: 1000, shown: 16 });
    const { container } = await show(numbered(1200));
    expect(container.textContent).not.toContain("line 1200");
    expect(container.textContent).toContain("1184 more lines below");
    await click(button("Show all"));
    expect(container.textContent).toContain("line 1200");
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
