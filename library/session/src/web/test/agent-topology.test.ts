/**
 * agent-topology.ts unit tests: latest-Task extraction (spawns, deep spawns, dedupe on a
 * repolled child, the task boundary at a new user message), the historical-Task variant
 * (extractTopologyForChild slicing around an older chip's child), per-node elapsed-time
 * sources (live wall-clock stamps vs. message timestamps across a history replay), identity
 * resolution (session_meta capture vs. the run_subagent agent_id argument, agent_state path
 * parsing), the pending-approval subtree predicate, and layered-tree layout
 * determinism/geometry.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/amsp";
import { buildBackgroundTaskDoneMessage } from "@prismshadow/amsp/markers";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/amsp";
import {
  approvalKey,
  createStreamModel,
  hasPendingWithinOrigin,
  pushMessage,
  type StreamModel,
} from "@prismshadow/penguin-web/internal";

import {
  extractTopology,
  extractTopologyForChild,
  latestTaskHasSubagent,
  modelAtOrigin,
  modelTaskStartCount,
  resolveAgentLabel,
  subagentsByParent,
  taskStartCount,
} from "@prismshadow/penguin-library-session/web/chat/agent-topology";

function meta(sessionId: string, agentState = "/a"): AmspRecord<SessionMetaPayload> {
  return sessionMeta({
    session_id: sessionId,
    model_id: "m",
    provider: "custom",
    model_context_window: 200000,
    system_prompt: "",
    agent_state: agentState,
    workspace: "/w",
    source: "subagent",
  });
}

/** Spawn a child bound to a run_subagent card: card + allow + first child-origin message. */
function spawnChild(m: StreamModel, toolCallId: string, sessionId: string, args = "{}"): void {
  pushMessage(m, toolCall({ name: "run_subagent", arguments: args, toolCallId }));
  pushMessage(m, approvalDecision("allow", toolCallId));
  pushMessage(m, withOrigin(meta(sessionId), sessionId));
}

/** A Task record of the Session at the end of `origin`, as that Session writes it to the stream. */
function task(record: AmspRecord, origin: string[]): AmspRecord {
  return { ...record, origin };
}

/** The child at `origin` starts a Task (its own task_begin): it runs until something closes it. */
function beginTask(m: StreamModel, ...origin: string[]): void {
  pushMessage(m, task(taskBegin(), origin));
}

/** The child at `origin` ends its Task (its own task_end). */
function endTask(m: StreamModel, ...origin: string[]): void {
  pushMessage(m, task(taskEnd(), origin));
}

/** Override a message timestamp (the builders default to the current time). */
function at<M extends AmspRecord>(msg: M, ts: string): M {
  return { ...msg, timestamp: ts };
}

describe("how a node's run ended", () => {
  const outcomes = (m: StreamModel, running = false) =>
    Object.fromEntries(extractTopology(m, "root", running).map((n) => [n.sessionId, n.outcome]));

  it("tells a failed and a stopped child apart from their parent, which finished", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    for (const [id, end] of [
      ["refused", requestEnd("fatal", { errorCode: "auth", errorMessage: "No." })],
      ["given-up", requestEnd("retryable", { errorCode: "network" })],
      ["cut-off", abortEvent()],
      ["fine", requestEnd("completed")],
    ] as const) {
      spawnChild(m, `call-${id}`, id);
      pushMessage(m, withOrigin(userText("work"), id));
      pushMessage(m, withOrigin(assistantText("Looking."), id));
      pushMessage(m, withOrigin(end, id));
      pushMessage(
        m,
        toolCallOutput({ output: "over", toolCallId: `call-${id}`, status: "completed" }),
      );
    }
    pushMessage(m, assistantText("Two of them did not finish."));
    pushMessage(m, requestEnd("completed"));
    expect(outcomes(m)).toEqual({
      root: undefined,
      refused: "failed",
      "given-up": "failed",
      "cut-off": "stopped",
      fine: undefined,
    });
  });
});

describe("extractTopology", () => {
  it("keeps an earlier running child visible beside the latest task's children", () => {
    const m = createStreamModel();
    pushMessage(m, userText("write the paper"));
    spawnChild(m, "paper-call", "paper", '{"description":"Write version 9"}');
    beginTask(m, "paper");
    pushMessage(m, withOrigin(assistantText("Working on version 9"), "paper"));
    pushMessage(
      m,
      toolCallOutput({ output: "yielded", toolCallId: "paper-call", status: "completed" }),
    );
    pushMessage(m, userText("check the references"));
    spawnChild(m, "references-call", "references");
    beginTask(m, "references");
    const nodes = extractTopology(m, "root", true);
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "references", "paper"]);
    expect(nodes.filter((n) => n.depth > 0).every((n) => n.running)).toBe(true);
    expect(nodes.find((n) => n.sessionId === "paper")).toMatchObject({
      description: "Write version 9",
      running: true,
      origin: ["paper"],
      parentId: "root",
    });
    expect(modelAtOrigin(m, nodes.find((n) => n.sessionId === "paper")!.origin)?.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ text: "Working on version 9" })]),
    );
    // A settled older child no longer crowds the current graph.
    endTask(m, "paper");
    expect(extractTopology(m, "root", true).map((n) => n.sessionId)).toEqual([
      "root",
      "references",
    ]);
  });

  it("pins the most recent subagent-bearing Task: a plain user message does not wipe the graph", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1");
    pushMessage(m, toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }));
    pushMessage(m, assistantText("answered"));

    // Two plain follow-up messages with no spawns: the panel keeps showing child1's Task —
    // its root reads as ended (the next user message closed that Task).
    pushMessage(m, userText("thanks"));
    pushMessage(m, assistantText("np"));
    pushMessage(m, userText("one more question"));
    let nodes = extractTopology(m, "root", true);
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "child1"]);
    expect(nodes[0]!.running).toBe(false);

    // The moment a new Task spawns its own child, it takes the panel over.
    spawnChild(m, "t2", "child2");
    nodes = extractTopology(m, "root", true);
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "child2"]);
  });

  it("marks a child running only while its own last Task is open (issue #274)", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1");
    beginTask(m, "child1");
    endTask(m, "child1");
    pushMessage(m, toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }));
    expect(extractTopology(m, "root", true)[1]!.running).toBe(false);

    // The card completed long ago, but the child starts another Task (an input_subagent
    // revival or a panel-started round): it runs again.
    beginTask(m, "child1");
    expect(extractTopology(m, "root", false)[1]!.running).toBe(true);

    // A restart's abort closes that Task with no task_end behind it: the node settles.
    pushMessage(m, task(abortEvent("server_shutdown"), ["child1"]));
    expect(extractTopology(m, "root", false)[1]!.running).toBe(false);
  });

  it("lets the child's records decide over the listing, which answers only for a child with none here", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1");
    beginTask(m, "child1");
    endTask(m, "child1");
    // The records say done: a listing read earlier, still saying running, does not override.
    expect(extractTopology(m, "root", false, new Map([["child1", true]]))[1]!.running).toBe(false);

    // A child whose Task records this page does not hold (its opening records cut off): the
    // listing, derived from its Trace by the same rule, answers.
    spawnChild(m, "t2", "child2");
    expect(extractTopology(m, "root", false, new Map([["child2", true]]))[2]!.running).toBe(true);
    expect(extractTopology(m, "root", false)[2]!.running).toBe(false);
  });

  it("recurses into a child's own items for deeper spawns (bound grandchild: depth 2, full origin chain)", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1");
    // The child spawns its own subagent: run_subagent card + allow + first grandchild message, all inside child1.
    pushMessage(
      m,
      withOrigin(toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "s1" }), "child1"),
    );
    pushMessage(m, withOrigin(approvalDecision("allow", "s1"), "child1"));
    pushMessage(m, withOrigin(withOrigin(assistantText("gc reply"), "gc1"), "child1"));
    // Each Session's own Task records land on its own nested model, at any depth.
    beginTask(m, "child1");
    beginTask(m, "child1", "gc1");

    const nodes = extractTopology(m, "root", true);
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "child1", "gc1"]);
    expect(nodes[2]).toMatchObject({
      depth: 2,
      origin: ["child1", "gc1"],
      parentId: "child1",
      running: true,
    });
  });
});

describe("which call a child belongs to", () => {
  interface Call {
    toolCallId: string;
    child: string;
    agent: string;
    args: Record<string, unknown>;
  }

  const CALLS: Call[] = [
    {
      toolCallId: "call-a",
      child: "child-a",
      agent: "web_scout",
      args: {
        description: "Collect the pricing pages",
        prompt: "Task A: collect the pricing pages of the three vendors.",
        agent_id: "web_scout",
      },
    },
    {
      toolCallId: "call-b",
      child: "child-b",
      agent: "data_analyst",
      args: {
        description: "Compare the plans",
        prompt: "Task B: compare the plans and flag per-seat billing.",
        agent_id: "data_analyst",
        thinking_level: "high",
      },
    },
    {
      toolCallId: "call-c",
      child: "child-c",
      agent: "default_agent",
      args: { description: "Draft the summary table", prompt: "Task C: draft the summary table." },
    },
  ];
  const [A, B, C] = CALLS as [Call, Call, Call];

  const card = (call: Call): AmspRecord[] => [
    toolCall({
      name: "run_subagent",
      arguments: JSON.stringify(call.args),
      toolCallId: call.toolCallId,
    }),
    approvalDecision("allow", call.toolCallId),
  ];
  const childMeta = (call: Call): AmspRecord =>
    withOrigin(meta(call.child, `/data/p/agents/${call.agent}/agent_state`), call.child);
  const childPrompt = (call: Call): AmspRecord =>
    withOrigin(userText(call.args.prompt as string, "parent_agent"), call.child);
  const output = (call: Call, text = "done"): AmspRecord =>
    toolCallOutput({ output: text, toolCallId: call.toolCallId, status: "completed" });

  const shown = (m: StreamModel) =>
    Object.fromEntries(
      extractTopology(m, "root", false)
        .slice(1)
        .map((n) => [n.sessionId, [n.description, n.spawnThinkingLevel]]),
    );

  const build = (messages: AmspRecord[]): StreamModel => {
    const m = createStreamModel();
    for (const msg of messages) pushMessage(m, msg);
    return m;
  };

  it("the same prompt to two agents: each child stays on the call that named its agent", () => {
    const ask = (toolCallId: string, child: string, agent: string, description: string): Call => ({
      toolCallId,
      child,
      agent,
      args: { description, prompt: "Which plan is cheapest for ten seats?", agent_id: agent },
    });
    const scout = ask("call-1", "child-1", "web_scout", "Ask the scout");
    const analyst = ask("call-2", "child-2", "data_analyst", "Ask the analyst");
    const m = build([
      userText("go"),
      ...card(scout),
      ...card(analyst),
      childMeta(analyst),
      childMeta(scout),
      childPrompt(analyst),
      childPrompt(scout),
    ]);
    expect(shown(m)).toEqual({
      "child-1": ["Ask the scout", null],
      "child-2": ["Ask the analyst", null],
    });
  });

  it("keeps a positional binding when missing parent metadata leaves the same prompt ambiguous", () => {
    const inherited: Call = {
      ...C,
      args: { prompt: "Review this change", description: "Self review" },
    };
    const explicit: Call = {
      ...A,
      args: { prompt: inherited.args.prompt, agent_id: A.agent, description: "Scout review" },
    };
    const m = build([
      userText("go"),
      ...card(inherited),
      ...card(explicit),
      childMeta(explicit),
      childMeta(inherited),
      childPrompt(explicit),
      childPrompt(inherited),
    ]);
    expect(shown(m)).toEqual({
      "child-c": ["Self review", null],
      "child-a": ["Scout review", null],
    });
  });

  it("background launches: a card that finished before its child's prompt arrived still gets that child", () => {
    const launch = (call: Call): Call => ({
      ...call,
      args: { ...call.args, run_in_background: true },
    });
    const [bgA, bgB] = [launch(A), launch(B)];
    const m = build([
      userText("go"),
      ...card(bgA),
      ...card(bgB),
      childMeta(bgA),
      childMeta(bgB),
      output(bgA, "[subagent running in background with subagent_id subagent-aaaa1111]"),
      output(bgB, "[subagent running in background with subagent_id subagent-bbbb2222]"),
      childPrompt(bgA),
      childPrompt(bgB),
    ]);
    expect(shown(m)).toEqual({
      "child-a": ["Collect the pricing pages", null],
      "child-b": ["Compare the plans", "high"],
    });
  });

  it("a denied call carrying the child's prompt never takes the child", () => {
    const m = build([
      userText("go"),
      toolCall({ name: "run_subagent", arguments: JSON.stringify(A.args), toolCallId: "denied" }),
      approvalDecision("deny", "denied"),
      childMeta(A),
      childPrompt(A),
    ]);
    expect(shown(m)).toEqual({ "child-a": [null, null] });
  });
});

describe("extractTopologyForChild (historical Task slice)", () => {
  /** Task 1 spawns child1 (finished), then Task 2 spawns child2 (still running). */
  const twoTasks = (): StreamModel => {
    const m = createStreamModel();
    pushMessage(m, userText("task 1"));
    spawnChild(m, "t1", "child1");
    pushMessage(m, toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }));
    pushMessage(m, userText("task 2"));
    spawnChild(m, "t2", "child2");
    return m;
  };

  it("a chip from an older Task yields THAT Task's tree while the default extraction stays on the latest", () => {
    const m = twoTasks();
    expect(extractTopology(m, "root", true).map((n) => n.sessionId)).toEqual(["root", "child2"]);
    const historical = extractTopologyForChild(m, "root", true, "child1")!;
    expect(historical.map((n) => n.sessionId)).toEqual(["root", "child1"]);
    // An older Task has ended by definition (the next user message closed it): its root reads
    // done even while the LATEST Task is running.
    expect(historical[0]!.running).toBe(false);
    expect(historical[1]!.running).toBe(false);
    beginTask(m, "child2");
    expect(extractTopologyForChild(m, "root", true, "child1")!.map((n) => n.sessionId)).toEqual([
      "root",
      "child1",
    ]);
  });

  it("an unreferenced anchor gives null — the caller falls back to the latest Task", () => {
    expect(extractTopologyForChild(twoTasks(), "root", true, "ghost")).toBeNull();
  });
});

describe("latestTaskHasSubagent (auto-open trigger)", () => {
  it("true only while the LATEST Task references a spawn; a plain follow-up Task resets it", () => {
    const m = createStreamModel();
    pushMessage(m, userText("task 1"));
    expect(latestTaskHasSubagent(m)).toBe(false);
    spawnChild(m, "t1", "child1");
    expect(latestTaskHasSubagent(m)).toBe(true);
    // A new Task without spawns: the earlier child must not keep the trigger armed.
    pushMessage(m, userText("task 2, no spawns"));
    expect(latestTaskHasSubagent(m)).toBe(false);
  });
});

describe("per-node elapsed time (wall clock of the spawn, never a sum of items)", () => {
  const T0 = Date.parse("2026-07-25T10:00:00.000Z");
  const iso = (offsetMs: number): string => new Date(T0 + offsetMs).toISOString();

  it("history replay: local stamps collapse to the load instant, so the span comes from message timestamps", () => {
    // One synchronous replay: every push shares the same local `now` (pushMessages evaluates it once).
    const LOAD = 5_000_000;
    const m = createStreamModel();
    pushMessage(m, at(userText("go"), iso(0)), LOAD);
    pushMessage(
      m,
      at(toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }), iso(1_000)),
      LOAD,
    );
    pushMessage(m, at(approvalDecision("allow", "t1"), iso(1_500)), LOAD);
    pushMessage(m, at(withOrigin(meta("child1"), "child1"), iso(2_000)), LOAD);
    pushMessage(m, at(withOrigin(assistantText("report"), "child1"), iso(60_000)), LOAD);
    pushMessage(
      m,
      at(toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }), iso(61_000)),
      LOAD,
    );

    // The trap this design avoids: after a replay the local pair spans ~0 (load-relative).
    const sub = m.subagents.get("child1")!;
    expect(sub.lastActivityLocalMs! - sub.firstSeenLocalMs!).toBe(0);
    const node = extractTopology(m, "root", false)[1]!;
    expect(node.elapsedMs).toBe(58_000); // +2s → +60s in message time, reproduced after reload
    expect(node.startedMs).toBe(T0 + 2_000);
  });
});

describe("identity helpers", () => {
  it("modelAtOrigin walks the nested chain; a missing hop or an empty chain gives null", () => {
    const m = createStreamModel();
    pushMessage(m, withOrigin(withOrigin(assistantText("deep"), "gc1"), "c1"));
    expect(modelAtOrigin(m, ["c1"])).toBe(m.subagents.get("c1"));
    expect(modelAtOrigin(m, ["c1", "gc1"])).toBe(m.subagents.get("c1")!.subagents.get("gc1"));
    expect(modelAtOrigin(m, ["c1", "nope"])).toBeNull();
    expect(modelAtOrigin(m, [])).toBeNull();
  });

  it("hasPendingWithinOrigin matches keys at or below the chain, never the main session's own keys", () => {
    const keys = [
      approvalKey([], "t-main"),
      approvalKey(["c1"], "t-child"),
      approvalKey(["c1", "gc1"], "t-deep"),
    ];
    expect(hasPendingWithinOrigin(keys, ["c1"])).toBe(true);
    expect(hasPendingWithinOrigin(keys, ["c1", "gc1"])).toBe(true);
    expect(hasPendingWithinOrigin(keys, ["c2"])).toBe(false);
    expect(hasPendingWithinOrigin([approvalKey([], "t-main")], ["c1"])).toBe(false);
  });

  it("resolveAgentLabel: agents list name -> bare agent id -> session row's agent -> session title -> null", () => {
    const agents = [
      { agentId: "researcher", name: "Researcher" },
      { agentId: "plain" },
      { agentId: "unnamed", name: "" },
    ];
    const sessions = [
      { sessionId: "s1", agentId: "researcher", title: "Row title" },
      { sessionId: "s2", agentId: "ghost" },
    ];
    expect(resolveAgentLabel({ sessionId: "x", agentId: "researcher" }, agents, sessions)).toBe(
      "Researcher",
    );
    expect(resolveAgentLabel({ sessionId: "x", agentId: "plain" }, agents, sessions)).toBe("plain");
    // An empty display name counts as missing, not as a real (blank) label.
    expect(resolveAgentLabel({ sessionId: "x", agentId: "unnamed" }, agents, sessions)).toBe(
      "unnamed",
    );
    // Agent unknown to the list: the id itself still beats nothing.
    expect(resolveAgentLabel({ sessionId: "x", agentId: "mystery" }, agents, sessions)).toBe(
      "mystery",
    );
    // No agent id on the node: the session row supplies it.
    expect(resolveAgentLabel({ sessionId: "s1", agentId: null }, agents, sessions)).toBe(
      "Researcher",
    );
    expect(resolveAgentLabel({ sessionId: "s2", agentId: null }, agents, sessions)).toBe("ghost");
    expect(resolveAgentLabel({ sessionId: "gone", agentId: null }, agents, sessions)).toBeNull();
  });
});

describe("subagentsByParent", () => {
  it("puts each subagent under the one that started it, in order, and a stray one under the root", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1");
    pushMessage(
      m,
      withOrigin(toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "s1" }), "child1"),
    );
    pushMessage(m, withOrigin(approvalDecision("allow", "s1"), "child1"));
    pushMessage(m, withOrigin(withOrigin(assistantText("gc"), "gc1"), "child1"));
    spawnChild(m, "t2", "child2");
    const nodes = extractTopology(m, "root", true);
    const ids = (from: typeof nodes, id: string) =>
      subagentsByParent(from)
        .get(id)
        ?.map((node) => node.sessionId);
    expect(ids(nodes, "root")).toEqual(["child1", "child2"]);
    expect(ids(nodes, "child1")).toEqual(["gc1"]);
    expect(ids(nodes, "gc1")).toBeUndefined();
    const stray = nodes.filter((node) => node.sessionId !== "child1");
    expect(ids(stray, "root")).toEqual(["gc1", "child2"]);
  });
});

describe("background subagents in the topology", () => {
  const LAUNCH = (id: string) =>
    `[subagent running in background with subagent_id ${id}; its completion will arrive as a user message — no need to poll. Use input_subagent to interact or kill_subagent to stop it]`;
  const DONE = (id: string) =>
    buildBackgroundTaskDoneMessage(
      { kind: "subagent", id, status: "completed", detail: "" },
      "Background subagent finished",
    );

  /** A run_in_background spawn: meta forwarded at launch, then the card completes immediately with the launch note. */
  function spawnBackground(m: StreamModel, toolCallId: string, sessionId: string, id: string) {
    pushMessage(m, toolCall({ name: "run_subagent", arguments: '{"prompt":"bg"}', toolCallId }));
    pushMessage(m, approvalDecision("allow", toolCallId));
    pushMessage(m, withOrigin(meta(sessionId), sessionId));
    pushMessage(m, toolCallOutput({ output: LAUNCH(id), toolCallId, status: "completed" }));
  }

  it("reads running while its own Task is open, and stays in the panel scope after its completion notice", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnBackground(m, "t1", "session-child-12ab34cd", "subagent-12ab34cd");
    beginTask(m, "session-child-12ab34cd");
    let nodes = extractTopology(m, "root", false);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]).toMatchObject({ sessionId: "session-child-12ab34cd", running: true });

    // The harness notice starts a chat Task but not a panel scope: the child stays in the
    // slice, and reads settled: its Task closed before the notice was sent.
    endTask(m, "session-child-12ab34cd");
    pushMessage(m, userText(DONE("subagent-12ab34cd")));
    nodes = extractTopology(m, "root", false);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]!.running).toBe(false);
  });

  it("a steered notice settles the child too, and counts as a task start nowhere", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnBackground(m, "t1", "session-child-55cc66dd", "subagent-55cc66dd");
    // The engine-injected form: delivery: steering on the block, arriving mid-run.
    pushMessage(
      m,
      userText(
        buildBackgroundTaskDoneMessage(
          {
            kind: "subagent",
            id: "subagent-55cc66dd",
            status: "completed",
            detail: "",
            delivery: "steering",
          },
          "Background subagent finished",
        ),
        "harness",
      ),
    );
    // The reducer keeps it inside the Task as its own item kind; the terminal-state scan
    // still reads the handle off it, so the node settles.
    expect(m.items.some((i) => i.kind === "background_notice")).toBe(true);
    const nodes = extractTopology(m, "root", false);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]!.running).toBe(false);
    // Steered delivery starts nothing: not a panel scope, and not a reducer Task either —
    // modelTaskStartCount stays 1:1 with the reducer's startTask calls by not counting it.
    expect(taskStartCount(m.items)).toBe(1);
    expect(modelTaskStartCount(m.items)).toBe(1);
  });
});
