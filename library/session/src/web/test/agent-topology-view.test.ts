// @vitest-environment jsdom
/**
 * AgentTopologyView (chat/agent-topology-view.tsx): a Task's subagents as a tree.
 *
 * - Given only the main session, then the bar stands alone, without a tree.
 * - Given subagents at two levels, then every row is on screen under the one that started it, named
 *   by itself alone, with no chevron, and a press or Enter shows that one and folds nothing.
 * - Given subagents of one Agent, then the task is the name of their rows.
 * - Given two running children of which one waits for an approval, then that row alone says so, and
 *   its name says how many calls wait.
 * - Given runs that failed, were stopped, finished and still run, then each row's mark and name
 *   say which; a run at work again shows nothing of its last end.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentTopologyView, type TopologyNode } from "@prismshadow/penguin-library-session/web";
import { click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const ROOT: TopologyNode = {
  sessionId: "root",
  agentId: "main_agent",
  description: null,
  origin: [],
  parentId: null,
  spawnThinkingLevel: null,
  depth: 0,
  running: true,
};

const CHILD_1: TopologyNode = {
  sessionId: "session-2026-07-14-09-05-11-child001",
  agentId: "researcher",
  description: "Survey existing canvas implementations",
  origin: ["session-2026-07-14-09-05-11-child001"],
  parentId: "root",
  spawnThinkingLevel: null,
  depth: 1,
  running: false,
  elapsedMs: 4200,
};

const CHILD_2: TopologyNode = {
  sessionId: "session-2026-07-14-09-05-12-child002",
  agentId: "coder",
  description: "Implement pan and zoom",
  origin: ["session-2026-07-14-09-05-11-child001", "session-2026-07-14-09-05-12-child002"],
  parentId: "session-2026-07-14-09-05-11-child001",
  spawnThinkingLevel: null,
  depth: 2,
  running: true,
  startedMs: 1_000,
};

function tree(): HTMLElement | null {
  return document.querySelector(`[role="tree"][aria-label="${en.subagentPanel.topologyLabel}"]`);
}

function rows(): HTMLElement[] {
  return [...(tree()?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
}

const part = (row: HTMLElement, slot: string) =>
  row.querySelector<HTMLElement>(`[data-slot="${slot}"]`);

beforeAll(() => {
  setActiveStrings(en);
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
});

describe("AgentTopologyView", () => {
  it("shows the bar alone while only the main session is there", async () => {
    await mount(
      h(AgentTopologyView, {
        nodes: [ROOT],
        selectedId: null,
        labelFor: (n) => n.agentId ?? n.sessionId,
        avatarFor: () => undefined,
        onSelect: () => {},
        pager: h("span", { "data-testid": "turn-pager" }, "Page 2"),
      }),
    );
    expect(tree()).toBeNull();
    expect(document.querySelector('[data-testid="turn-pager"]')?.textContent).toBe("Page 2");
  });

  it("shows every level open, and a press or Enter shows that one and folds nothing", async () => {
    const onSelect = vi.fn();
    await mount(
      h(AgentTopologyView, {
        nodes: [ROOT, CHILD_1, CHILD_2],
        selectedId: CHILD_1.sessionId,
        labelFor: (n) => n.agentId ?? n.sessionId,
        avatarFor: () => undefined,
        onSelect,
      }),
    );
    const [root, first, second] = rows();
    expect(rows()).toHaveLength(3);
    expect(first!.contains(second!)).toBe(true);
    expect(rows().filter((row) => row.getAttribute("aria-selected") === "true")).toEqual([first]);
    // Each is named by itself, not by those under it.
    expect(root!.getAttribute("aria-label")).toBe("main_agent · running");
    expect(first!.getAttribute("aria-label")).toBe(`researcher · done · ${CHILD_1.sessionId}`);
    expect(part(first!, "subagent-chip-description")!.textContent).toBe(CHILD_1.description);
    expect(part(first!, "subagent-tree-meta")!.textContent).toBe("4.2s");
    expect(part(root!, "subagent-tree-meta")!.textContent).toBe("");

    expect(root!.hasAttribute("aria-expanded")).toBe(false);
    await click(part(root!, "subagent-tree-row")!);
    expect(onSelect).toHaveBeenLastCalledWith(ROOT);
    expect(rows()).toHaveLength(3);
    await run(() =>
      second!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      ),
    );
    expect(onSelect).toHaveBeenLastCalledWith(CHILD_2);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("names the subagents of one Agent by their task", async () => {
    const twin = { ...CHILD_1, sessionId: "twin", description: "Fix buoy 4", origin: ["twin"] };
    await mount(
      h(AgentTopologyView, {
        nodes: [ROOT, CHILD_1, twin],
        selectedId: null,
        labelFor: (n) => n.agentId ?? n.sessionId,
        avatarFor: () => undefined,
        onSelect: () => {},
      }),
    );
    const named = rows().slice(1);
    expect(named.map((row) => part(row, "subagent-chip-name")!.textContent)).toEqual([
      CHILD_1.description,
      "Fix buoy 4",
    ]);
    expect(named.map((row) => part(row, "subagent-chip-description"))).toEqual([null, null]);
    expect(named[1]!.getAttribute("aria-label")).toBe("Fix buoy 4 · researcher · done · twin");
  });

  it("marks the child that waits for the person", async () => {
    setActiveStrings(en);
    const child = (n: number): TopologyNode => ({
      ...CHILD_1,
      sessionId: `session-2026-07-14-09-05-11-waits00${n}`,
      description: `Task ${n}`,
      origin: [`session-2026-07-14-09-05-11-waits00${n}`],
      running: true,
      startedMs: 1_000,
    });
    const asking = child(2);
    await mount(
      h(AgentTopologyView, {
        nodes: [ROOT, child(1), asking],
        selectedId: null,
        labelFor: (n) => n.description ?? n.sessionId,
        avatarFor: () => undefined,
        waitingOf: (n) => (n.sessionId === asking.sessionId ? 1 : 0),
        onSelect: () => {},
      }),
    );
    const words = en.chat.pendingApprovals(1);
    const nodes = rows();
    const marked = nodes.filter((node) => node.getAttribute("aria-label")?.includes(words));
    expect(marked).toHaveLength(1);
    expect(marked[0]!.getAttribute("aria-label")).toContain("Task 2");
    expect(nodes.filter((node) => node.dataset.status === "waiting")).toEqual(marked);
  });

  it("marks how each run ended, in words and by the shape of its mark", async () => {
    setActiveStrings(en);
    const ends = [
      { running: false, outcome: "failed", mark: "error", word: en.subagentPanel.nodeFailed },
      { running: false, outcome: "stopped", mark: "stopped", word: en.subagentPanel.nodeStopped },
      { running: false, outcome: undefined, mark: "done", word: en.subagentPanel.nodeDone },
      { running: true, outcome: "failed", mark: "running", word: en.subagentPanel.nodeRunning },
    ] as const;
    await mount(
      h(AgentTopologyView, {
        nodes: [
          ROOT,
          ...ends.map(({ running, outcome }, i) => ({
            ...CHILD_1,
            sessionId: `child-${i}`,
            description: `Task ${i}`,
            origin: [`child-${i}`],
            running,
            outcome,
          })),
        ],
        selectedId: null,
        labelFor: (n) => n.description ?? n.sessionId,
        avatarFor: () => undefined,
        onSelect: () => {},
      }),
    );
    const nodes = rows().slice(1);
    expect(
      nodes.map((node) => [
        node.dataset.status,
        node.getAttribute("aria-label")?.split(" · ")[1],
      ]),
    ).toEqual(ends.map(({ mark, word }) => [mark, word]));
  });
});
