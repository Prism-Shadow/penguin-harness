// @vitest-environment jsdom
/**
 * The signs that a subagent waits, and where a press on them goes: a low Agents panel's line with
 * its list (chat/agents-low-bar.tsx) and the panel button in the toolbar (chat/dock-toggles.tsx).
 * Which of line and graph is drawn is the panel's height to say, in CSS, and a browser test's.
 *
 * - Given two subagents of which one waits, when the list is opened, then that one alone is marked
 *   and says how many calls wait.
 * - Given the open list, when a subagent is chosen, then it is told and the list closes.
 * - Given nobody waits elsewhere, then the sign keeps its room and cannot be reached.
 * - Given a subagent waits and the panel is closed, then its button wears the mark, says so in its
 *   name, and a press goes to the question; with none waiting it wears nothing.
 */
import { createElement as h } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import type { TopologyNode } from "@prismshadow/penguin-library-session/web";
import {
  AgentsLowBar,
  WaitingSign,
} from "@prismshadow/penguin-library-session/web/chat/agents-low-bar";
import { DockToggles } from "@prismshadow/penguin-library-session/web/chat/dock-toggles";
import { click, mount, unmountAll, waitForMotion } from "@prismshadow/penguin-web/test-helpers/dom";

const node = (sessionId: string, description: string, depth = 1): TopologyNode => ({
  sessionId,
  agentId: "default_agent",
  description: depth === 0 ? null : description,
  origin: depth === 0 ? [] : [sessionId],
  parentId: depth === 0 ? null : "root",
  spawnThinkingLevel: null,
  depth,
  running: true,
});
const NODES = [node("root", "", 0), node("a", "Read the notes"), node("b", "Run the tests")];

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const entries = () => all('[role="menuitemradio"]');
const entry = (words: string) => entries().find((el) => el.textContent!.includes(words))!;

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

describe("a low panel's line", () => {
  const onSelect = vi.fn();
  const open = async () => {
    onSelect.mockClear();
    await mount(
      h(AgentsLowBar, {
        nodes: NODES,
        shown: NODES[2]!,
        labelFor: () => "General Agent",
        avatarFor: () => undefined,
        waitingOf: (of) => (of.sessionId === "b" ? 2 : 0),
        onSelect,
      }),
    );
    await click(all('[data-testid="agents-low-bar"] button')[0]!);
    await waitForMotion(() => entries().length === NODES.length);
  };

  it("marks the subagent that waits in its list, in words too", async () => {
    await open();
    expect(entries().filter((el) => el.hasAttribute("data-waiting"))).toEqual([
      entry("Run the tests"),
    ]);
    expect(entry("Run the tests").textContent).toContain(en.chat.pendingApprovals(2));
  });

  it("closes the list with a choice", async () => {
    await open();
    await click(entry("Read the notes"));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(NODES[1]);
    await waitForMotion(() => entries().length === 0);
    expect(entries()).toEqual([]);
  });

  it("keeps the sign's room while nobody waits elsewhere", async () => {
    const view = await mount(h(WaitingSign, { count: 0, onShow: () => undefined }));
    const sign = () => all('[data-testid="agents-waiting-sign"]')[0]!;
    expect(sign().hasAttribute("inert")).toBe(true);
    await view.rerender(h(WaitingSign, { count: 1, onShow: () => undefined }));
    expect(sign().hasAttribute("inert")).toBe(false);
    expect(sign().getAttribute("aria-label")).toContain(en.chat.pendingApprovals(1));
  });
});

describe("the closed panel's button", () => {
  const marked = () => all("button:has([data-slot='corner-mark'] [data-status='pending'])");

  it("wears the mark of a subagent that waits, and goes to its question", async () => {
    const onShow = vi.fn();
    await mount(h(DockToggles, { agents: { count: 1, onShow } }));
    expect(marked()).toHaveLength(1);
    expect(marked()[0]!.getAttribute("aria-label")).toContain(en.dock.launcherPending);
    await click(marked()[0]!);
    expect(onShow).toHaveBeenCalledOnce();
  });

  it("wears nothing while none waits", async () => {
    await mount(h(DockToggles, { agents: null }));
    expect(all("button").length).toBeGreaterThan(0);
    expect(marked()).toEqual([]);
  });
});
