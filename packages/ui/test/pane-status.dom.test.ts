// @vitest-environment jsdom
/**
 * A pane's status (components/feedback/pane-status/pane-status.tsx), on a real page.
 *
 * - The region is there, empty, before there is anything to say, so what comes is announced.
 * - Given focus on a press in the status, when that press leaves as the words change, focus goes
 *   to the status's first press; when the status goes, focus goes where the pane says.
 */
import { act, createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { PaneStatus } from "../src/components/feedback/pane-status/pane-status";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const press = (label: string) => createElement("button", { key: label, type: "button" }, label);
const named = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;
const region = () => document.querySelector<HTMLElement>('[data-slot="pane-status"]')!;

function pane(status: ReactNode) {
  return createElement(
    "div",
    null,
    createElement("button", { type: "button" }, "tree"),
    createElement(PaneStatus, { returnFocus: () => named("tree") }, status),
  );
}

describe("PaneStatus", () => {
  it("is a status region before it says anything, and mends focus as its words change and go", async () => {
    const view = await mount(pane(null));
    expect(region().getAttribute("role")).toBe("status");
    expect(region().textContent).toBe("");

    await view.rerender(
      pane(createElement("span", null, press("Retry now"), press("Stop retrying"))),
    );
    await act(async () => named("Stop retrying").focus());
    await view.rerender(pane(createElement("span", null, press("Retry"), press("Go to Machines"))));
    expect(document.activeElement).toBe(named("Retry"));

    await view.rerender(pane(null));
    expect(document.activeElement).toBe(named("tree"));
  });
});
