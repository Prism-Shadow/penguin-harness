// @vitest-environment jsdom
/**
 * AgentTopologyView (chat/agent-topology-view.tsx): a Task's subagents as a tree, and
 * as one line with a menu where the panel is low (chat/agents-low-bar.tsx).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentTopologyView, type TopologyNode } from "@prismshadow/penguin-library-session/web";
import { AgentsLowBar } from "../chat/agents-low-bar";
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
      nodes.map((node) => [node.dataset.status, node.getAttribute("aria-label")?.split(" · ")[1]]),
    ).toEqual(ends.map(({ mark, word }) => [mark, word]));
  });

  it("leaves the name's room empty while the Agents are read, never an id", async () => {
    await mount(
      h(AgentTopologyView, {
        nodes: [ROOT, CHILD_1],
        selectedId: null,
        labelFor: (n) => n.agentId ?? n.sessionId,
        nameComing: () => true,
        avatarFor: () => undefined,
        onSelect: () => {},
      }),
    );
    for (const row of rows()) expect(part(row, "agent-name-coming")).not.toBeNull();
    expect(tree()!.textContent).not.toContain(ROOT.agentId);
    expect(tree()!.textContent).not.toContain(CHILD_1.agentId);
    expect(tree()!.textContent).toContain(CHILD_1.description);
  });
});

describe("AgentsLowBar", () => {
  const line = () => document.querySelector<HTMLElement>('[data-testid="agents-low-bar"] button')!;
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  const open = async (props: Partial<Parameters<typeof AgentsLowBar>[0]>) => {
    await mount(
      h(AgentsLowBar, {
        nodes: [ROOT, CHILD_1],
        shown: CHILD_1,
        labelFor: () => "General Agent",
        avatarFor: () => undefined,
        waitingOf: () => 0,
        onSelect: () => {},
        ...props,
      }),
    );
    await click(line());
  };

  it("says what each was started to do, as the tree does", async () => {
    await open({});
    expect(line().textContent).toBe(`General Agent${CHILD_1.description}`);
    const [root, child] = items();
    expect(root!.textContent).toBe(`General Agent${en.subagentPanel.nodeRunning}`);
    expect(child!.textContent).toBe(
      `General Agent${CHILD_1.description}${en.subagentPanel.nodeDone}`,
    );
  });

  it("names those of one Agent by their tasks, each said once", async () => {
    await open({ nodes: [ROOT, CHILD_1, CHILD_2] });
    expect(items().map((item) => item.textContent)).toEqual([
      `General Agent${en.subagentPanel.nodeRunning}`,
      `${CHILD_1.description}${en.subagentPanel.nodeDone}`,
      `${CHILD_2.description}${en.subagentPanel.nodeRunning}`,
    ]);
  });

  it("shows no id while the Agents are read", async () => {
    await open({ labelFor: (n) => n.agentId ?? n.sessionId, nameComing: () => true });
    expect(line().querySelector('[data-slot="agent-name-coming"]')).not.toBeNull();
    expect(line().textContent).toBe(CHILD_1.description);
    expect(line().getAttribute("aria-label")).not.toContain(CHILD_1.agentId);
    expect(items()[1]!.textContent).toBe(`${CHILD_1.description}${en.subagentPanel.nodeDone}`);
  });
});
