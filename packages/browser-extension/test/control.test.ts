/**
 * Take control over the extension's wire: the server tells the extension who operates a tab
 * (`control`), and the extension tells the server when the user took control or handed it back
 * from the popup (the `control` event).
 *
 * - Given the server's word on a tab, the extension accepts it: the agent holds it (with or without
 *   the user's input allowed), the user holds it, or no lease does any more.
 * - Given a malformed one, the server hears `bad_command` rather than a half-applied block.
 * - Given the user's switch from the popup, it reaches the server as a control event.
 */
import { describe, expect, it } from "vitest";
import { parseCommandMessage, parseEventMessage } from "../src/wire.js";

const message = (command: unknown) => ({ type: "desktop-browser-command", id: "c1", command });

describe("the server's control command", () => {
  it("is accepted for each holder", () => {
    for (const control of ["agent", "user", "none"] as const) {
      expect(
        parseCommandMessage(
          message({ op: "control", tabId: 7, control, allowWhileDriving: control === "none" }),
        ),
      ).toEqual({
        id: "c1",
        command: { op: "control", tabId: 7, control, allowWhileDriving: control === "none" },
      });
    }
  });

  it("is refused when malformed", () => {
    for (const command of [
      { op: "control", tabId: 7, control: "someone", allowWhileDriving: false },
      { op: "control", tabId: 7, control: "agent" },
      { op: "control", tabId: "7", control: "agent", allowWhileDriving: false },
    ]) {
      expect(parseCommandMessage(message(command))).toEqual({ id: "c1", error: "bad_command" });
    }
  });
});

describe("the user's control event", () => {
  it("names the tab and who holds it now", () => {
    expect(
      parseEventMessage({
        type: "desktop-browser-event",
        event: { kind: "control", tabId: 7, to: "user" },
      }),
    ).toEqual({ kind: "control", tabId: 7, to: "user" });
    expect(
      parseEventMessage({
        type: "desktop-browser-event",
        event: { kind: "control", tabId: 7, to: "none" },
      }),
    ).toBeNull();
  });
});
