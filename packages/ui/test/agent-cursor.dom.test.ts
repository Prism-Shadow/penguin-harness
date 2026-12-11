// @vitest-environment jsdom
/**
 * The agent's cursor (components/feedback/agent-cursor), placed the way a frame loop places it.
 *
 * - Given a point in the box it is drawn in, the arrow's tip lands on that point.
 * - Given a click, its ring shows; on the next placement without one, it goes.
 * - Given a label too wide for the room right of the arrow, the label moves to the arrow's left;
 *   with room again, it comes back.
 * - The label names who is acting, and what it is doing once there is an action.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  AGENT_CURSOR_TIP,
  AgentCursor,
  placeAgentCursor,
} from "../src/components/feedback/agent-cursor/agent-cursor";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const cursor = () => document.querySelector<HTMLElement>('[data-testid="agent-cursor"]')!;

/** jsdom lays nothing out: the label is given the width a browser would measure. */
function labelWidth(px: number): void {
  const label = cursor().querySelector<HTMLElement>(".ui-agent-cursor-label")!;
  Object.defineProperty(label, "offsetWidth", { configurable: true, value: px });
}

describe("the agent's cursor", () => {
  it("puts the arrow's tip on the point", async () => {
    await mount(createElement(AgentCursor, { name: "Agent" }));
    placeAgentCursor(cursor(), { x: 300, y: 200, pressed: false }, 1_000);
    expect(cursor().style.transform).toBe(
      `translate(${300 - AGENT_CURSOR_TIP.x}px, ${200 - AGENT_CURSOR_TIP.y}px)`,
    );
  });

  it("shows a click's ring, and drops it on the next placement", async () => {
    await mount(createElement(AgentCursor, { name: "Agent", action: "clicking" }));
    placeAgentCursor(cursor(), { x: 10, y: 10, pressed: true }, 1_000);
    expect(cursor().dataset.pressed).toBe("true");
    placeAgentCursor(cursor(), { x: 12, y: 10, pressed: false }, 1_000);
    expect(cursor().dataset.pressed).toBe("false");
  });

  it("moves its label to the arrow's left where it would not fit on the right", async () => {
    await mount(createElement(AgentCursor, { name: "Agent", action: "clicking" }));
    labelWidth(120);
    placeAgentCursor(cursor(), { x: 900, y: 10, pressed: false }, 1_000);
    expect(cursor().dataset.flip).toBe("true");
    placeAgentCursor(cursor(), { x: 100, y: 10, pressed: false }, 1_000);
    expect(cursor().dataset.flip).toBe("false");
  });

  it("names who is acting, then what it is doing", async () => {
    const ui = await mount(createElement(AgentCursor, { name: "Agent" }));
    expect(cursor().textContent).toBe("Agent");
    await ui.rerender(createElement(AgentCursor, { name: "Agent", action: "clicking" }));
    expect(cursor().textContent).toBe("Agentclicking");
  });
});
