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
 */
import { act, createElement as h, useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { revealCollapsedIn, useRegionRevealed } from "../src/lib/find-expand";
import { lineAgain, saveLine } from "@prismshadow/penguin-library-session/web/chat/reading-line";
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
      groups: [{ head: open.querySelector("button")!, top: 5 }],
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
});
