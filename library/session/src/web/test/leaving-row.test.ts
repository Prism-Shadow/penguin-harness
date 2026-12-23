// @vitest-environment jsdom
/**
 * The focus when a row of the sidebar's list leaves by its own menu (session-list/leaving-row.ts).
 *
 * - Given the focus on the row, or on nothing, when the row leaves, then the row after it has the
 *   focus; the last one hands it to the row before.
 * - Given the focus somewhere else by then (the message box), then it stays there.
 * - Given the mouse in hand, then no other row gets it: Space would open that one.
 * - A whole folder leaves as one: the next row is one outside it.
 */
import { afterLeaving } from "@prismshadow/penguin-library-session/web/session-list/leaving-row";
import { beforeEach, describe, expect, it } from "vitest";

const at = (id: string) => document.getElementById(id)!;
const focused = () => document.activeElement!.id;

beforeEach(() => {
  const row = (id: string) => `<li><button data-sidebar="menu-button" id="${id}"></button></li>`;
  document.body.innerHTML = `
    <div data-sidebar="content">
      <div id="harbour">${row("harbour-head")}${row("tides")}${row("moorings")}</div>
      <div id="garden">${row("garden-head")}${row("seeds")}</div>
    </div>
    <textarea id="message"></textarea>`;
});

describe("the focus after a row has left", () => {
  it.each([
    ["tides", "moorings"],
    ["moorings", "garden-head"],
    ["seeds", "garden-head"],
  ])("goes from %s to %s", (leaving, next) => {
    at(leaving).focus();
    const settle = afterLeaving(at(leaving).closest("li"));
    settle();
    expect(focused()).toBe(next);
  });

  it("goes past the whole of a folder, also when nothing had it", () => {
    const settle = afterLeaving(at("harbour"));
    at("harbour").remove();
    settle();
    expect(focused()).toBe("garden-head");
  });

  it("goes on from what the row stood in, where a dialog left it", () => {
    const settle = afterLeaving(at("tides").closest("li"));
    at("tides").closest("li")!.remove();
    at("harbour").tabIndex = -1;
    at("harbour").focus();
    settle();
    expect(focused()).toBe("moorings");
  });

  it("goes to no other row with the mouse in hand", () => {
    at("tides").focus();
    at("tides").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    const settle = afterLeaving(at("tides").closest("li"));
    at("tides").closest("li")!.remove();
    settle();
    expect(document.activeElement).toBe(document.body);
    // A key on a control puts the mouse down again.
    at("moorings").dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  });

  it("stays with a person who writes", () => {
    const settle = afterLeaving(at("tides").closest("li"));
    at("message").focus();
    settle();
    expect(focused()).toBe("message");
  });
});
