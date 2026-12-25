// @vitest-environment jsdom
/**
 * The away cover (components/feedback/away-cover/away-cover.tsx) over a pane, on a real page:
 * what stands over a dock's panels while the conversation's machine is out of reach.
 *
 * - Given a pane holding typed text with focus in it, when a cover comes, then the pane is still
 *   the same mounted node holding the same text, neither drawn nor reachable, the cover's words
 *   stand in the pane's status region, and focus moves to the cover's first press; when the
 *   cover goes, the pane is itself again and focus is back where it was.
 * - The words in each state: a title, the live status with its presses, and the muted note only
 *   when one is given — the reconnecting countdown, the stopped Retry, the job in progress, and
 *   the "being read afresh" line all lay out the same way.
 * - Given focus in the cover, when the press it was on leaves as the words change, focus goes to
 *   the cover's first press rather than to the page.
 * - Given focus elsewhere on the page, a cover coming and going never takes it.
 * - With no cover, the status region is empty and the pane is drawn and reachable.
 */
import { act, createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { AwayCover, CoveredPane } from "../src/components/feedback/away-cover/away-cover";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const press = (label: string) => createElement("button", { key: label, type: "button" }, label);
const words = (title: string, presses: string[], note?: string) =>
  createElement(AwayCover, {
    title,
    status: createElement("span", null, ...presses.map((label) => press(label))),
    ...(note === undefined ? {} : { note }),
  });
const pane = (covered: ReactNode = null) =>
  createElement(CoveredPane, {
    cover: covered,
    className: "min-h-0 flex-1",
    children: createElement("textarea", { defaultValue: "tail -f build.log" }),
  });

const field = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const region = () => document.querySelector<HTMLElement>('[data-slot="cover"]')!;
const named = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;

describe("a pane under the away cover", () => {
  it("stands over the pane it keeps, and hands focus over and back", async () => {
    const ui = await mount(pane());
    const kept = field();
    act(() => kept.focus());
    expect(region().getAttribute("role")).toBe("status");
    expect(region().textContent).toBe("");

    await ui.rerender(
      pane(
        words(
          "Can't reach Office right now",
          ["Retry now", "Stop retrying"],
          "The panels resume once it's back.",
        ),
      ),
    );
    expect(field()).toBe(kept);
    expect(kept.value).toBe("tail -f build.log");
    expect(kept.closest(".invisible")).not.toBeNull();
    expect(kept.closest("[inert]")).not.toBeNull();
    expect(region().textContent).toContain("Can't reach Office right now");
    expect(document.activeElement).toBe(named("Retry now"));

    await ui.rerender(pane());
    expect(field()).toBe(kept);
    expect(document.activeElement).toBe(kept);
    expect(kept.closest(".invisible")).toBeNull();
    expect(kept.closest("[inert]")).toBeNull();
    expect(region().textContent).toBe("");
  });

  it("lays out every state's words the same way: title, status, and a note only when given", async () => {
    const ui = await mount(
      pane(
        words(
          "Can't reach Office right now",
          ["Retry now", "Stop retrying"],
          "The panels resume once it's back.",
        ),
      ),
    );
    const lines = () => [...region().querySelectorAll("p")].map((p) => p.textContent);
    expect(lines()).toEqual(["Can't reach Office right now", "The panels resume once it's back."]);
    expect(named("Stop retrying")).toBeDefined();

    await ui.rerender(
      pane(
        words(
          "Can't reach Office",
          ["Retry", "Go to Machines"],
          "The panels resume once it's back.",
        ),
      ),
    );
    expect(lines()).toEqual(["Can't reach Office", "The panels resume once it's back."]);
    expect(named("Go to Machines")).toBeDefined();

    await ui.rerender(pane(words("Restarting the server on Office", ["Go to Machines"])));
    expect(lines()).toEqual(["Restarting the server on Office"]);

    await ui.rerender(pane(words("Office is back. Updating the conversation", [])));
    expect(lines()).toEqual(["Office is back. Updating the conversation"]);
  });

  it("keeps focus in the cover when the press it was on leaves", async () => {
    const ui = await mount(
      pane(words("Can't reach Office right now", ["Retry now", "Stop retrying"])),
    );
    act(() => named("Stop retrying").focus());
    await ui.rerender(pane(words("Can't reach Office", ["Retry", "Go to Machines"])));
    expect(document.activeElement).toBe(named("Retry"));
  });

  it("never takes focus that is elsewhere on the page", async () => {
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    const ui = await mount(pane());
    act(() => outside.focus());
    await ui.rerender(pane(words("Can't reach Office right now", ["Retry now"])));
    expect(document.activeElement).toBe(outside);
    await ui.rerender(pane());
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
