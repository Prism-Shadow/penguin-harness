// @vitest-environment jsdom
/**
 * Whose groups a search opens, and which line stands for the reader's when they fold.
 *
 * - Given a search of one conversation, one that comes on screen after it has its groups open from
 *   its first render; one that was there before keeps them folded, and so does another kind of
 *   region. When the search ends, all of them are folded.
 * - A region is told ahead of every change where the reader is.
 * - Given a line saved inside an open group, a row drawn with the group folded gives the group's
 *   head, at the place it had; a row drawn with it open gives the line itself; a row that no
 *   longer has it gives nothing.
 * - A reply that has left out some of its elements for now gives the line that was meant, or nothing
 *   when it is one of those.
 * - Given a line deep in a long group that folds, what stands after the group keeps its place in
 *   every frame, until the group's head has come to where it was seen; from then on the head does.
 *   A group that ends below the screen holds nothing: the view goes to its head at once.
 */
import { act, createElement as h, useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { revealCollapsedIn, useRegionRevealed } from "../src/lib/find-expand";
import {
  driftOf,
  lineAgain,
  readingLine,
  saveLine,
} from "@prismshadow/penguin-library-session/web/chat/reading-line";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await act(async () => revealCollapsedIn([]));
  await unmountAll();
});

const seen: Record<string, (string | null)[]> = {};
const told: (Element | null)[] = [];
function Region({ name, kind }: { name: string; kind: string }) {
  const ref = useRef<HTMLDivElement>(null);
  (seen[name] ??= []).push(useRegionRevealed(ref, kind, (at) => told.push(at)));
  return h("div", { ref, id: name, "data-find-region": kind });
}

describe("a search of a conversation", () => {
  it("goes on in the next one from its first render", async () => {
    await mount(h(Region, { name: "one", kind: "conversation" }));
    await mount(h(Region, { name: "beside", kind: "conversation" }));
    const one = document.getElementById("one")!;
    await act(async () => revealCollapsedIn([one], one));
    expect(told).toEqual([one, one]);
    await mount(h(Region, { name: "two", kind: "conversation" }));
    await mount(h(Region, { name: "files", kind: "files" }));
    expect(seen).toEqual({ one: [null, "all"], beside: [null], two: ["drawn"], files: [null] });

    const two = document.getElementById("two")!;
    await act(async () => revealCollapsedIn([two]));
    expect([seen["one"]!.at(-1), seen["two"]!.at(-1)]).toEqual([null, "all"]);
    await act(async () => revealCollapsedIn([]));
    expect(Object.values(seen).map((renders) => renders.at(-1))).toEqual([null, null, null, null]);
  });
});

describe("the line a reader was at", () => {
  const row = (body: string) => {
    const el = document.createElement("div");
    el.innerHTML = `<p>Prompt</p><div data-slot="trace-collapsible"><button
      data-slot="trace-collapsible-trigger" aria-expanded="${body !== ""}"></button>${body}</div>`;
    return el;
  };
  const steps = "<div><p>First step</p><p>Second step</p></div>";

  it("is found again in its row, or stands at its group's head", () => {
    const open = row(steps);
    const line = open.querySelectorAll("div p")[1]!;
    const saved = saveLine(open, {
      line,
      top: 40,
      groups: [
        { fold: open.lastElementChild!, head: open.querySelector("button")!, top: 5, bottom: 90 },
      ],
    });
    expect(lineAgain(open, saved)).toMatchObject({ line, top: 40 });
    const folded = row("");
    expect(lineAgain(folded, saved)).toMatchObject({
      line: folded.querySelector("button"),
      top: 5,
    });
    expect(lineAgain(document.createElement("div"), saved)).toBeNull();
  });

  it("is found among elements that a long reply has left out, by their number", () => {
    const reply = (inside: string) => {
      const el = document.createElement("div");
      el.innerHTML = `<div data-slot="markdown">${inside}</div>`;
      return el;
    };
    const whole = reply("<p>1</p><p>2</p><p>3</p><p>4</p><p>5</p>");
    const inPart = reply('<div data-reply-spacer="3"></div><p>4</p><p>5</p>');
    const fourth = (row: Element) =>
      [...row.querySelectorAll("p")].find((p) => p.textContent === "4")!;
    const save = (row: Element) => saveLine(row, { line: fourth(row), top: 40, groups: [] });
    expect(lineAgain(inPart, save(whole))?.line).toBe(fourth(inPart));
    expect(lineAgain(whole, save(inPart))?.line).toBe(fourth(whole));
    const second = saveLine(whole, { line: whole.querySelectorAll("p")[1]!, top: 40, groups: [] });
    expect(lineAgain(inPart, second), "a line that is left out").toBeNull();
  });

  it("stays while its group folds, and its head stands for it at the end", () => {
    const scroller = row(steps);
    document.body.append(scroller);
    const fold = scroller.lastElementChild!;
    const head = fold.querySelector("button")!;
    const line = fold.querySelectorAll("p")[1]!;
    let scrolled = 2000;
    let height = 2100;
    const at = (el: Element, box: () => [number, number]) => {
      el.getBoundingClientRect = () => new DOMRect(0, box()[0], 100, box()[1]);
    };
    at(scroller, () => [0, 500]);
    at(fold, () => [-scrolled, height]);
    at(head, () => [-scrolled, 20]);
    // Open, the head sticks at the top; the group ends 100 further down, or below the screen.
    at(line, () => [60, 20]);
    const held = readingLine(scroller, line)!;
    expect(held.groups).toMatchObject([{ top: 0, bottom: 100 }]);
    height = 2600;
    const long = readingLine(scroller, line)!;
    head.setAttribute("aria-expanded", "false");
    expect(driftOf(scroller, long)).toBe(-2000);
    const ends = [2100, 2060, 1200, 300, 100, 60, 20].map((now) => {
      height = now;
      scrolled += driftOf(scroller, held)!;
      return [height - scrolled, 0 - scrolled];
    });
    expect(ends).toEqual([
      [100, -2000],
      [100, -1960],
      [100, -1100],
      [100, -200],
      [100, 0],
      [60, 0],
      [20, 0],
    ]);
    scroller.remove();
  });
});
