/**
 * The input gate on its own (input-gate.ts) over a recording link: the user's input is blocked
 * with the ignore switch, and every agent input event to a blocked page reaches it with the switch
 * off — lifted before the event goes, back on once the burst is over or the action settles. Once
 * the user holds a tab, the agent's next input event to it is refused (a release excepted).
 */
import { afterEach, describe, expect, it } from "vitest";
import type { DesktopBrowserCommand } from "@prismshadow/penguin-server/api";
import { InputGate, gatedLink } from "../../src/server/input-gate.js";
import type { BrowserLink } from "../../src/server/link.js";

const gates: InputGate[] = [];
afterEach(() => {
  for (const gate of gates.splice(0)) gate.dispose();
});

/** What reached the page, in order: the switch as `ignore:on`/`ignore:off`, input by its type. */
function rig(restoreMs = 20, userHolds?: (tabId: number) => boolean) {
  const seen: string[] = [];
  const record = (command: DesktopBrowserCommand) => {
    if (command.op !== "cdp") return;
    if (command.method === "Input.setIgnoreInputEvents") {
      seen.push(`ignore:${(command.params as { ignore: boolean }).ignore ? "on" : "off"}`);
    } else {
      const type = (command.params as { type?: string } | undefined)?.type;
      seen.push(type === undefined ? command.method : `${command.method}:${type}`);
    }
  };
  const link = {
    backend: "builtin",
    capabilities: {},
    downReason: null,
    connected: true,
    request: async (command: DesktopBrowserCommand) => {
      record(command);
      return {};
    },
  } as unknown as BrowserLink;
  const gate = new InputGate({
    send: async (tabId, ignore) => {
      record({ op: "cdp", tabId, method: "Input.setIgnoreInputEvents", params: { ignore } });
    },
    log: () => {},
    restoreMs,
  });
  gates.push(gate);
  const driver = gatedLink(link, gate, userHolds);
  const input = (tabId: number, type: string) =>
    driver.request({ op: "cdp", tabId, method: "Input.dispatchMouseEvent", params: { type } });
  return { seen, gate, driver, input };
}

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the input gate", () => {
  it("passes an unblocked page's input straight through", async () => {
    const { seen, input } = rig();
    await input(3, "mousePressed");
    expect(seen).toEqual(["Input.dispatchMouseEvent:mousePressed"]);
  });

  it("lifts the switch around an agent burst on a blocked page, and puts it back after", async () => {
    const { seen, gate, input } = rig();
    gate.block(3);
    await input(3, "mouseMoved");
    await input(3, "mousePressed");
    await input(3, "mouseReleased");
    await later(40);
    expect(seen).toEqual([
      "ignore:on",
      "ignore:off",
      "Input.dispatchMouseEvent:mouseMoved",
      "Input.dispatchMouseEvent:mousePressed",
      "Input.dispatchMouseEvent:mouseReleased",
      "ignore:on",
    ]);
  });

  it("puts the switch back at once when the action settles", async () => {
    const { seen, gate, input } = rig(10_000);
    gate.block(3);
    await input(3, "mousePressed");
    gate.settle(3);
    expect(seen.at(-1)).toBe("ignore:on");
  });

  it("leaves text insertion and other commands alone, which the switch does not drop", async () => {
    const { seen, gate, driver } = rig();
    gate.block(3);
    await driver.request({
      op: "cdp",
      tabId: 3,
      method: "Input.insertText",
      params: { text: "hi" },
    });
    await driver.request({ op: "cdp", tabId: 3, method: "Runtime.evaluate", params: {} });
    expect(seen).toEqual(["ignore:on", "Input.insertText", "Runtime.evaluate"]);
  });

  it("sends the switch again on reassert, but not in the middle of a burst", async () => {
    const { seen, gate } = rig();
    gate.block(3);
    await gate.reassert(3);
    await gate.reassert(4);
    expect(seen).toEqual(["ignore:on", "ignore:on"]);
  });

  it("stops an agent burst under way at its next event once the user holds the tab, but lets a release finish a press", async () => {
    const held = new Set<number>();
    const { seen, gate, input } = rig(20, (tabId) => held.has(tabId));
    gate.block(3);
    await input(3, "mouseMoved");
    await input(3, "mousePressed");
    // The user takes control in the middle of the click.
    held.add(3);
    gate.unblock(3);
    await expect(input(3, "mouseMoved")).rejects.toThrow("user_in_control");
    await input(3, "mouseReleased");
    await expect(input(3, "mousePressed")).rejects.toThrow("user_in_control");
    // Another tab the agent still drives is untouched.
    await input(4, "mousePressed");
    expect(seen.filter((s) => s.startsWith("Input."))).toEqual([
      "Input.dispatchMouseEvent:mouseMoved",
      "Input.dispatchMouseEvent:mousePressed",
      "Input.dispatchMouseEvent:mouseReleased",
      "Input.dispatchMouseEvent:mousePressed",
    ]);
  });

  it("lets the user's input through on unblock, and forgets a gone tab", async () => {
    const { seen, gate, input } = rig();
    gate.block(3);
    gate.unblock(3);
    gate.unblock(3);
    await input(3, "mousePressed");
    gate.block(4);
    gate.forget(4);
    await gate.reassert(4);
    expect(seen).toEqual([
      "ignore:on",
      "ignore:off",
      "Input.dispatchMouseEvent:mousePressed",
      "ignore:on",
    ]);
  });
});
