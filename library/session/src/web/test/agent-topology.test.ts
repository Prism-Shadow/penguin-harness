/**
 * agent-topology.ts unit tests: latest-Task extraction (spawns, deep spawns, dedupe on a
 * repolled child, the task boundary at a new user message), the historical-Task variant
 * (extractTopologyForChild slicing around an older chip's child), per-node elapsed-time
 * sources (live wall-clock stamps vs. message timestamps across a history replay), identity
 * resolution (session_meta capture vs. the run_subagent agent_id argument, agent_state path
 * parsing), the pending-approval subtree predicate, and layered-tree layout
 * determinism/geometry.
 *
 * Which call a child belongs to (its node shows that call's description and thinking level):
 * - Given three run_subagent calls running at once, when their children start and finish in
 *   another order than the calls were made, then each child shows its own call's description
 *   and thinking level — live, and rebuilt from history alike.
 * - Given two calls with the same prompt to different agents, when the second agent's child
 *   speaks first, then each child stays on the call that named its agent.
 * - Given an inherited and an explicit agent or model share a prompt, when either child
 *   starts first, then their descriptions and thinking levels stay with their own calls.
 * - Given the parent metadata is missing and same-prompt calls have different selectors,
 *   when a child's prompt arrives, then an ambiguous match does not move it to another card.
 * - Given two background launches whose cards finish before their children's prompts arrive,
 *   then each child still lands on its own launch.
 * - Given a denied call carrying the same prompt as a child with no open call, then the denied
 *   call never takes the child.
 *
 * - Given an earlier child is still running, when a later task spawns another child,
 *   then the default panel keeps both visible with their own conversations.
 * - Given two children are spawned during one task, when both continue streaming,
 *   then neither node nor conversation replaces the other.
 * - Given an explicit historical task selection, when another task has a running child,
 *   then the historical graph stays scoped to the requested task.
 * - Given a background subagent is spawned in one task and the user sends messages before it
 *   finishes, when its completion notice or an input_subagent follow-up lands in a later
 *   task, then both extractTopology and extractTopologyForChild reflect its latest state.
 * - Given a foreground run_subagent call is promoted at its soft deadline, detached by the
 *   user, or finishes idle and is later revived by input_subagent, then its node tracks
 *   running and settled transitions across subagent-prefixed, suffix, and full-session-id
 *   handles without being fooled by unrelated tool output quoting a handle.
 * - Given a run was stopped, or its request failed for good, then its node says so until it runs
 *   again, the parent's and each child's by itself.
 */
import { describe, expect, it, vi } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  imageUrlMessage,
  requestEnd,
  sessionMeta,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/amsp";
import { buildBackgroundTaskDoneMessage } from "@prismshadow/amsp/markers";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/amsp";
import {
  agentIdFromStatePath,
  approvalKey,
  createStreamModel,
  hasPendingWithinOrigin,
  pushMessage,
  type StreamModel,
  type SubagentItem,
} from "@prismshadow/penguin-web/internal";

import {
  agentIdFromRunSubagentArgs,
  extractTopology,
  extractTopologyForChild,
  GAP_X,
  GAP_Y,
  latestTaskHasSubagent,
  latestTaskStart,
  layoutTopology,
  modelAtOrigin,
  modelTaskStartCount,
  NODE_H,
  NODE_W,
  PAD,
  resolveAgentLabel,
  shortSessionId,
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

  it("tells the parent's own end, until it goes on", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "call", "child");
    pushMessage(m, withOrigin(assistantText("Found it."), "child"));
    pushMessage(m, toolCallOutput({ output: "over", toolCallId: "call", status: "completed" }));
    pushMessage(m, abortEvent());
    expect(outcomes(m)).toEqual({ root: "stopped", child: undefined });
    pushMessage(m, assistantText("Here it is."));
    pushMessage(m, requestEnd("completed"));
    expect(outcomes(m)).toEqual({ root: undefined, child: undefined });
  });

  it("keeps a stopped Task's mark when a later message pins its graph", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "call", "child");
    pushMessage(m, withOrigin(abortEvent(), "child"));
    pushMessage(m, abortEvent());
    pushMessage(m, userText("thanks"));
    pushMessage(m, assistantText("Any time."));
    expect(outcomes(m, true)).toEqual({ root: "stopped", child: "stopped" });
  });
});

describe("extractTopology", () => {
  it("keeps an earlier running child visible beside the latest task's children", () => {
    const m = createStreamModel();
    pushMessage(m, userText("write the paper"));
    spawnChild(m, "paper-call", "paper", '{"description":"Write version 9"}');
    pushMessage(m, withOrigin(assistantText("Working on version 9"), "paper"));
    pushMessage(
      m,
      toolCallOutput({ output: "yielded", toolCallId: "paper-call", status: "completed" }),
    );
    pushMessage(m, userText("check the references"));
    spawnChild(m, "references-call", "references");
    const live = new Map([
      ["paper", true],
      ["references", true],
    ]);
    const nodes = extractTopology(m, "root", true, live);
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
    live.set("paper", false);
    expect(extractTopology(m, "root", true, live).map((n) => n.sessionId)).toEqual([
      "root",
      "references",
    ]);
  });

  it("keeps both running children and their conversations during the same task", () => {
    const m = createStreamModel();
    pushMessage(m, userText("write the paper and check its references"));
    spawnChild(m, "paper-call", "paper", '{"description":"Write version 9"}');
    pushMessage(m, withOrigin(assistantText("Writing the paper"), "paper"));
    pushMessage(
      m,
      toolCallOutput({ output: "yielded", toolCallId: "paper-call", status: "completed" }),
    );
    spawnChild(m, "references-call", "references", '{"description":"Check references"}');
    pushMessage(m, withOrigin(assistantText("Checking references"), "references"));
    pushMessage(m, withOrigin(assistantText("Paper progress"), "paper"));

    const nodes = extractTopology(
      m,
      "root",
      true,
      new Map([
        ["paper", true],
        ["references", true],
      ]),
    );
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "paper", "references"]);
    expect(nodes.slice(1).map((n) => [n.description, n.running])).toEqual([
      ["Write version 9", true],
      ["Check references", true],
    ]);
    for (const node of nodes.slice(1)) {
      const texts = modelAtOrigin(m, node.origin)?.items.flatMap((item) =>
        item.kind === "assistant_text" ? [item.text] : [],
      );
      expect(texts).toEqual(
        node.sessionId === "paper"
          ? ["Writing the paper", "Paper progress"]
          : ["Checking references"],
      );
    }
  });

  it("returns only the root (with the Task's running state) when nothing is spawned", () => {
    const m = createStreamModel();
    pushMessage(m, userText("hello"));
    const nodes = extractTopology(m, "root", true);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({
      sessionId: "root",
      depth: 0,
      origin: [],
      parentId: null,
      running: true,
      agentId: null,
    });
    expect(extractTopology(m, "root", false)[0]!.running).toBe(false);
  });

  it("collects a bound spawn with agent_id from the call arguments; running follows the card's output state", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1", '{"prompt": "count", "agent_id": "researcher"}');
    let nodes = extractTopology(m, "root", true);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]).toMatchObject({
      sessionId: "child1",
      agentId: "researcher",
      running: true,
      depth: 1,
      origin: ["child1"],
      parentId: "root",
    });

    pushMessage(m, toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }));
    nodes = extractTopology(m, "root", false);
    expect(nodes[1]!.running).toBe(false);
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

  it("server liveness overrides the text heuristics whenever it knows the child (issue #274)", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnChild(m, "t1", "child1");
    // The card completed long ago — the heuristic reads done — but the runtime reports the
    // child running again (an input_subagent revival or a panel-started round).
    pushMessage(m, toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }));
    const live = new Map([["child1", true]]);
    expect(extractTopology(m, "root", false, live)[1]!.running).toBe(true);

    // The reverse: a card that still looks running settles the moment the server says idle.
    const idle = new Map([["child1", false]]);
    expect(extractTopology(m, "root", true, idle)[1]!.running).toBe(false);

    // A child the server does not know (dead runtime, old server) keeps the heuristic.
    expect(extractTopology(m, "root", false, new Map())[1]!.running).toBe(false);
  });

  it("prefers the child's own session_meta capture (agent_state path) over the call-argument agent id", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    pushMessage(
      m,
      toolCall({ name: "run_subagent", arguments: '{"agent_id": "arg_agent"}', toolCallId: "t1" }),
    );
    pushMessage(m, approvalDecision("allow", "t1"));
    pushMessage(
      m,
      withOrigin(meta("child1", "/data/proj/agents/meta_agent/agent_state"), "child1"),
    );
    const nodes = extractTopology(m, "root", true);
    expect(nodes[1]!.agentId).toBe("meta_agent");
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

    const nodes = extractTopology(m, "root", true);
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "child1", "gc1"]);
    expect(nodes[2]).toMatchObject({
      depth: 2,
      origin: ["child1", "gc1"],
      parentId: "child1",
      running: true,
    });
  });

  it("collects a standalone SubagentItem (no bindable card) as a done node and dedupes a second reference to the same child", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    // Denied card never binds -> the child lands as a standalone item.
    pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, approvalDecision("deny", "t1"));
    pushMessage(m, withOrigin(meta("childX"), "childX"));
    const standalone = m.items.find((i) => i.kind === "subagent") as SubagentItem;
    // A repoll referencing the same child again (defensive: extraction must not duplicate the node).
    m.items.push({ kind: "subagent", id: 999, sessionId: "childX", model: standalone.model });

    const nodes = extractTopology(m, "root", true);
    expect(nodes.filter((n) => n.sessionId === "childX")).toHaveLength(1);
    expect(nodes[1]).toMatchObject({ sessionId: "childX", running: false, parentId: "root" });
  });

  it("a new user message keeps the previous subagent Task pinned until its own spawn takes over", () => {
    const m = createStreamModel();
    pushMessage(m, userText("task 1"));
    spawnChild(m, "t1", "child1");
    pushMessage(m, toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }));

    // Task 2 starts with no spawns of its own: the panel stays on Task 1's graph (root ended).
    pushMessage(m, userText("task 2"));
    const pinned = extractTopology(m, "root", true);
    expect(pinned.map((n) => n.sessionId)).toEqual(["root", "child1"]);
    expect(pinned[0]!.running).toBe(false);

    spawnChild(m, "t2", "child2");
    expect(extractTopology(m, "root", true).map((n) => n.sessionId)).toEqual(["root", "child2"]);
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
  const childReply = (call: Call): AmspRecord =>
    withOrigin(assistantText(`${call.child} done`), call.child);
  const output = (call: Call, text = "done"): AmspRecord =>
    toolCallOutput({ output: text, toolCallId: call.toolCallId, status: "completed" });

  const shown = (m: StreamModel) =>
    Object.fromEntries(
      extractTopology(m, "root", false)
        .slice(1)
        .map((n) => [n.sessionId, [n.description, n.spawnThinkingLevel]]),
    );
  const OWN_CALLS = {
    "child-a": ["Collect the pricing pages", null],
    "child-b": ["Compare the plans", "high"],
    "child-c": ["Draft the summary table", null],
  };

  const build = (messages: AmspRecord[]): StreamModel => {
    const m = createStreamModel();
    for (const msg of messages) pushMessage(m, msg);
    return m;
  };

  it("live: children starting and finishing out of call order each show their own call", () => {
    const m = build([
      userText("go"),
      ...card(A),
      ...card(B),
      ...card(C),
      // B and C start before A, both session_metas ahead of either prompt.
      childMeta(B),
      childMeta(C),
      childPrompt(C),
      childMeta(A),
      childPrompt(B),
      childPrompt(A),
      childReply(C),
      output(C),
      childReply(A),
      output(A),
      childReply(B),
      output(B),
    ]);
    expect(shown(m)).toEqual(OWN_CALLS);
  });

  it("history: the same run rebuilt from its Trace (each child's Trace spliced at its start) shows the same", () => {
    const spliced = (call: Call): AmspRecord[] => [
      childMeta(call),
      childPrompt(call),
      childReply(call),
    ];
    const m = build([
      userText("go"),
      ...card(A),
      ...card(B),
      ...card(C),
      ...spliced(B),
      ...spliced(C),
      ...spliced(A),
      output(C),
      output(A),
      output(B),
    ]);
    expect(shown(m)).toEqual(OWN_CALLS);
  });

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

  it.each(
    [
      {
        name: "agent",
        agent: "reviewer",
        model: "m",
        provider: "custom",
        args: { agent_id: "reviewer" },
      },
      {
        name: "model",
        agent: "parent",
        model: "other",
        provider: "custom",
        args: { model_id: "other", provider: "custom" },
      },
      {
        name: "provider",
        agent: "parent",
        model: "m",
        provider: "other",
        args: { model_id: "m", provider: "other" },
      },
    ].flatMap((variant) => [true, false].map((explicitFirst) => ({ ...variant, explicitFirst }))),
  )(
    "inherits the parent's $name when omitted (explicit child first: $explicitFirst)",
    (variant) => {
      const inherited: Call = {
        toolCallId: "inherited-call",
        child: "inherited-child",
        agent: "parent",
        args: {
          prompt: "Review this change",
          description: "Inherited settings",
          thinking_level: "low",
        },
      };
      const explicit: Call = {
        toolCallId: "explicit-call",
        child: "explicit-child",
        agent: variant.agent,
        args: {
          ...variant.args,
          prompt: inherited.args.prompt,
          description: "Explicit settings",
          thinking_level: "high",
        },
      };
      const explicitMeta = meta(explicit.child, `/data/p/agents/${explicit.agent}/agent_state`);
      const first = variant.explicitFirst ? explicit : inherited;
      const second = variant.explicitFirst ? inherited : explicit;
      const records = new Map([
        [inherited.child, childMeta(inherited)],
        [
          explicit.child,
          withOrigin(
            {
              ...explicitMeta,
              payload: {
                ...explicitMeta.payload,
                model_id: variant.model,
                provider: variant.provider,
              },
            },
            explicit.child,
          ),
        ],
      ]);
      const m = build([
        meta("root", "/data/p/agents/parent/agent_state"),
        userText("go"),
        ...card(inherited),
        ...card(explicit),
        records.get(first.child)!,
        records.get(second.child)!,
        childPrompt(first),
        childPrompt(second),
      ]);
      expect(shown(m)).toEqual({
        "inherited-child": ["Inherited settings", "low"],
        "explicit-child": ["Explicit settings", "high"],
      });
    },
  );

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
    const live = new Map([["child2", true]]);
    expect(
      extractTopologyForChild(m, "root", true, "child1", live)!.map((n) => n.sessionId),
    ).toEqual(["root", "child1"]);
  });

  it("anchoring on a latest-Task child returns the live latest slice (root keeps the running state)", () => {
    const latest = extractTopologyForChild(twoTasks(), "root", true, "child2")!;
    expect(latest.map((n) => n.sessionId)).toEqual(["root", "child2"]);
    expect(latest[0]!.running).toBe(true);
    expect(latest[1]!.running).toBe(true);
  });

  it("an unreferenced anchor gives null — the caller falls back to the latest Task", () => {
    expect(extractTopologyForChild(twoTasks(), "root", true, "ghost")).toBeNull();
  });

  it("anchors on a standalone SubagentItem; a mid-stream join with no leading user item slices from the start, bounded by the next Task", () => {
    const m = createStreamModel();
    // Mid-stream join: the child appears before any user item (no bindable card either).
    pushMessage(m, withOrigin(meta("childX"), "childX"));
    pushMessage(m, userText("next task"));
    spawnChild(m, "t9", "childY");
    const nodes = extractTopologyForChild(m, "root", true, "childX")!;
    // The slice runs from the stream start to the next user item: childY never leaks in.
    expect(nodes.map((n) => n.sessionId)).toEqual(["root", "childX"]);
    expect(nodes[0]!.running).toBe(false);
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

  it("counts a standalone SubagentItem (unbindable spawn) too", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    pushMessage(m, withOrigin(meta("childX"), "childX")); // no bindable card -> standalone item
    expect(latestTaskHasSubagent(m)).toBe(true);
  });
});

describe("per-node elapsed time (wall clock of the spawn, never a sum of items)", () => {
  const T0 = Date.parse("2026-07-25T10:00:00.000Z");
  const iso = (offsetMs: number): string => new Date(T0 + offsetMs).toISOString();

  it("live: a running child ticks from its first message timestamp; done freezes at its last activity", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("go"), iso(0)), 1_000);
    pushMessage(
      m,
      at(toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }), iso(1_000)),
      2_000,
    );
    pushMessage(m, at(approvalDecision("allow", "t1"), iso(1_500)), 2_500);
    pushMessage(m, at(withOrigin(meta("child1"), "child1"), iso(2_000)), 3_000);
    let node = extractTopology(m, "root", true)[1]!;
    expect(node.running).toBe(true);
    expect(node.startedMs).toBe(T0 + 2_000);

    pushMessage(m, at(withOrigin(assistantText("report"), "child1"), iso(9_000)), 10_000);
    pushMessage(
      m,
      at(toolCallOutput({ output: "done", toolCallId: "t1", status: "completed" }), iso(9_500)),
      10_500,
    );
    node = extractTopology(m, "root", false)[1]!;
    expect(node.running).toBe(false);
    expect(node.elapsedMs).toBe(7_000); // child first appeared at +2s, last acted at +9s
    // The live wall-clock stamps recorded the same lifecycle in local time.
    const sub = m.subagents.get("child1")!;
    expect(sub.firstSeenLocalMs).toBe(3_000);
    expect(sub.lastActivityLocalMs).toBe(10_000);
  });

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

  it("unparseable timestamps fall back to the local wall-clock pair; the root never carries a duration", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("go"), "not-a-date"), 1_000);
    pushMessage(
      m,
      at(toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }), "not-a-date"),
      1_100,
    );
    pushMessage(m, at(approvalDecision("allow", "t1"), "not-a-date"), 1_200);
    pushMessage(m, at(withOrigin(meta("child1"), "child1"), "not-a-date"), 2_000);
    pushMessage(m, at(withOrigin(assistantText("r"), "child1"), "not-a-date"), 6_000);
    const nodes = extractTopology(m, "root", true);
    expect(nodes[0]!.startedMs).toBeUndefined();
    expect(nodes[0]!.elapsedMs).toBeUndefined();
    expect(nodes[1]!.startedMs).toBe(2_000); // firstSeenLocalMs fallback
    expect(nodes[1]!.elapsedMs).toBe(4_000); // local pair span
  });
});

describe("identity helpers", () => {
  it("latestTaskStart finds the last user_text/user_image and falls back to 0 (user items only — steering never starts a Task)", () => {
    const m = createStreamModel();
    pushMessage(m, assistantText("orphan"));
    expect(latestTaskStart(m.items)).toBe(0);
    pushMessage(m, userText("t1"));
    expect(latestTaskStart(m.items)).toBe(1);
  });

  it("taskStartCount counts Task-starting user items (text and image); steering messages never count", () => {
    const m = createStreamModel();
    expect(taskStartCount(m.items)).toBe(0);
    pushMessage(m, userText("t1"));
    pushMessage(m, assistantText("r1"));
    // Mid-run steering renders as a user_steering item — inside the running Task, not a new one.
    pushMessage(m, userText("[user_steering]\nnudge\n[/user_steering]"));
    expect(taskStartCount(m.items)).toBe(1);
    // An image sent WITH that steering message follows it directly and joins it, so it
    // starts nothing either; the assistant reply then closes the message's collection window.
    pushMessage(m, imageUrlMessage("data:image/png;base64,steered"));
    expect(taskStartCount(m.items)).toBe(1);
    pushMessage(m, assistantText("r2"));
    // A standalone Prompt image (no steering message in front of it) still starts a Task.
    pushMessage(m, imageUrlMessage("data:image/png;base64,xx"));
    expect(taskStartCount(m.items)).toBe(2);
    pushMessage(m, userText("t3"));
    expect(taskStartCount(m.items)).toBe(3);
  });

  it("agentIdFromStatePath takes the parent directory name; degenerate paths give null", () => {
    expect(agentIdFromStatePath("/data/proj/agents/researcher/agent_state")).toBe("researcher");
    expect(agentIdFromStatePath("C:\\data\\proj\\agents\\win_agent\\agent_state")).toBe(
      "win_agent",
    );
    expect(agentIdFromStatePath("agent_state")).toBeNull();
    expect(agentIdFromStatePath("")).toBeNull();
  });

  it("agentIdFromRunSubagentArgs reads agent_id from complete JSON only", () => {
    expect(agentIdFromRunSubagentArgs('{"prompt": "x", "agent_id": "helper"}')).toBe("helper");
    expect(agentIdFromRunSubagentArgs('{"prompt": "x"}')).toBeNull();
    expect(agentIdFromRunSubagentArgs('{"agent_id": "hel')).toBeNull();
    expect(agentIdFromRunSubagentArgs("")).toBeNull();
  });

  it("session_meta capture lands on the nested model (agent/provider/model/source), never on the main model", () => {
    const m = createStreamModel();
    pushMessage(m, meta("main", "/data/proj/agents/main_agent/agent_state"));
    expect(m.meta).toBeNull();
    pushMessage(m, withOrigin(meta("c1", "/data/proj/agents/child_agent/agent_state"), "c1"));
    expect(m.subagents.get("c1")!.meta).toEqual({
      agentId: "child_agent",
      provider: "custom",
      modelId: "m",
      source: "subagent",
    });
  });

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

  it("shortSessionId keeps the distinctive tail", () => {
    expect(shortSessionId("session-2026-07-14-09-05-11-1a2b3c01")).toBe("1a2b3c01");
    expect(shortSessionId("short")).toBe("short");
  });
});

describe("layoutTopology", () => {
  const tree = () => {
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
    return extractTopology(m, "root", true); // root -> child1 -> gc1, root -> child2
  };

  it("is deterministic (same tree, same layout)", () => {
    // Frozen clock: the fixture's node stamps (startedMs/elapsedMs) come from the wall clock and
    // message timestamps, so two separately BUILT trees only match with time stopped — the
    // layout itself is a pure function of the nodes.
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-07-25T10:00:00.000Z"));
      expect(layoutTopology(tree())).toEqual(layoutTopology(tree()));
    } finally {
      vi.useRealTimers();
    }
  });

  it("columns follow depth, leaves take successive rows, and a parent centers on its children", () => {
    const layout = layoutTopology(tree());
    const at = (id: string) => layout.nodes.find((p) => p.node.sessionId === id)!;
    const colX = (depth: number) => PAD + depth * (NODE_W + GAP_X);
    expect(at("root").x).toBe(colX(0));
    expect(at("child1").x).toBe(colX(1));
    expect(at("child2").x).toBe(colX(1));
    expect(at("gc1").x).toBe(colX(2));
    // Leaves in DFS order: gc1 row 0, child2 row 1; child1 centers on its only child; root centers between its two children.
    expect(at("gc1").y).toBe(PAD);
    expect(at("child2").y).toBe(PAD + (NODE_H + GAP_Y));
    expect(at("child1").y).toBe(at("gc1").y);
    expect(at("root").y).toBe((at("child1").y + at("child2").y) / 2);
    // Canvas hugs the tree: 3 columns wide, 2 leaf rows tall.
    expect(layout.width).toBe(PAD * 2 + 3 * NODE_W + 2 * GAP_X);
    expect(layout.height).toBe(PAD * 2 + 2 * NODE_H + GAP_Y);
  });

  it("draws a straight edge between aligned nodes and an orthogonal elbow otherwise", () => {
    const layout = layoutTopology(tree());
    const edge = (to: string) => layout.edges.find((e) => e.toId === to)!;
    expect(layout.edges).toHaveLength(3);
    // child1 -> gc1 share a midline: single horizontal segment.
    expect(edge("gc1").path).toMatch(/^M \S+ \S+ H \S+$/);
    // root -> child2 offset rows: H mid, V to the child's midline, H into the box.
    expect(edge("child2").path).toMatch(/^M \S+ \S+ H \S+ V \S+ H \S+$/);
    expect(edge("child2").fromId).toBe("root");
  });

  it("lays out a lone root without edges", () => {
    const m = createStreamModel();
    pushMessage(m, userText("solo"));
    const layout = layoutTopology(extractTopology(m, "root", false));
    expect(layout.nodes).toHaveLength(1);
    expect(layout.edges).toHaveLength(0);
    expect(layout.height).toBe(PAD * 2 + NODE_H);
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

  it("stays running after its card completes, and settles on the completion notice without leaving the panel scope", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnBackground(m, "t1", "session-child-12ab34cd", "subagent-12ab34cd");
    let nodes = extractTopology(m, "root", false);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]).toMatchObject({ sessionId: "session-child-12ab34cd", running: true });

    // The harness notice starts a chat Task but not a panel scope: the child stays in the
    // slice and reads settled.
    pushMessage(m, userText(DONE("subagent-12ab34cd")));
    nodes = extractTopology(m, "root", false);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]!.running).toBe(false);
  });

  it("idle polls and kill notes settle it; a follow-up round's still-running note flips it back", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    spawnBackground(m, "t1", "session-child-99aa88bb", "subagent-99aa88bb");
    pushMessage(m, toolCall({ name: "input_subagent", arguments: "{}", toolCallId: "t2" }));
    pushMessage(m, approvalDecision("allow", "t2"));
    pushMessage(
      m,
      toolCallOutput({
        output:
          "[subagent idle with subagent_id subagent-99aa88bb; send a follow-up prompt to continue]",
        toolCallId: "t2",
        status: "completed",
      }),
    );
    expect(extractTopology(m, "root", false)[1]!.running).toBe(false);

    pushMessage(m, toolCall({ name: "input_subagent", arguments: "{}", toolCallId: "t3" }));
    pushMessage(m, approvalDecision("allow", "t3"));
    pushMessage(
      m,
      toolCallOutput({
        output: "[subagent still running with subagent_id subagent-99aa88bb]",
        toolCallId: "t3",
        status: "completed",
      }),
    );
    expect(extractTopology(m, "root", false)[1]!.running).toBe(true);

    // Legacy kill_subagent removal note settles the handle too.
    pushMessage(m, toolCall({ name: "kill_subagent", arguments: "{}", toolCallId: "t4" }));
    pushMessage(m, approvalDecision("allow", "t4"));
    pushMessage(
      m,
      toolCallOutput({
        output: "[subagent subagent-99aa88bb aborted and removed]",
        toolCallId: "t4",
        status: "completed",
      }),
    );
    expect(extractTopology(m, "root", false)[1]!.running).toBe(false);
  });

  it("taskStartCount and latestTaskStart ignore completion notices", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    pushMessage(m, userText(DONE("subagent-0011aabb")));
    expect(taskStartCount(m.items)).toBe(1);
    expect(latestTaskStart(m.items)).toBe(0);
    // The model's own count still sees both: the notice DID open a Task there (and zeroed the
    // per-Task usage buckets), which is what the header's cost fold keys on.
    expect(modelTaskStartCount(m.items)).toBe(2);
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

  it("settles and revives across later user tasks for both default and historical extraction", () => {
    const m = createStreamModel();
    const childId = "session-child-7b23214d";
    pushMessage(m, userText("set up the remote server in background"));
    spawnBackground(m, "t1", childId, "subagent-7b23214d");

    // The user sends a new message while the background child is still running.
    pushMessage(m, userText("what artifacts will this benchmark produce?"));
    expect(extractTopology(m, "root", false)[1]!.running).toBe(true);
    expect(extractTopologyForChild(m, "root", false, childId)![1]!.running).toBe(true);

    // Round 1 finishes after the user message; both extractions must see the completion.
    pushMessage(m, userText(DONE("subagent-7b23214d"), "harness"));
    expect(extractTopology(m, "root", false)[1]!.running).toBe(false);
    expect(extractTopologyForChild(m, "root", false, childId)![1]!.running).toBe(false);

    // A later task revives the same child via input_subagent and yields on timeout.
    pushMessage(m, userText("reboot and run the smoke test"));
    pushMessage(m, toolCall({ name: "input_subagent", arguments: "{}", toolCallId: "t2" }));
    pushMessage(m, approvalDecision("allow", "t2"));
    pushMessage(
      m,
      toolCallOutput({
        output: "[subagent still running with subagent_id subagent-7b23214d]",
        toolCallId: "t2",
        status: "completed",
      }),
    );
    expect(extractTopology(m, "root", false)[1]!.running).toBe(true);
    expect(extractTopologyForChild(m, "root", false, childId)![1]!.running).toBe(true);

    // Another user message arrives before Round 2's completion notice.
    pushMessage(m, userText("start the main adaptation once it finishes"));
    pushMessage(m, userText(DONE("subagent-7b23214d"), "harness"));
    expect(extractTopology(m, "root", false)[1]!.running).toBe(false);
    expect(extractTopologyForChild(m, "root", false, childId)![1]!.running).toBe(false);

    // An unrelated shell command quoting the running marker from a log must not flip it back.
    pushMessage(m, toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t3" }));
    pushMessage(m, approvalDecision("allow", "t3"));
    pushMessage(
      m,
      toolCallOutput({
        output: "[subagent still running with subagent_id subagent-7b23214d]",
        toolCallId: "t3",
        status: "completed",
      }),
    );
    expect(extractTopology(m, "root", false)[1]!.running).toBe(false);
    expect(extractTopologyForChild(m, "root", false, childId)![1]!.running).toBe(false);
  });

  it("tracks soft-deadline, user-detached, and foreground-idle spawns revived with prefixed or full-id handles", () => {
    const m = createStreamModel();
    pushMessage(m, userText("run three children"));

    // 1. Soft-deadline promotion (bare 8-char suffix).
    const softId = "session-child-1111aaaa";
    pushMessage(
      m,
      toolCall({ name: "run_subagent", arguments: '{"prompt":"p1"}', toolCallId: "c1" }),
    );
    pushMessage(m, approvalDecision("allow", "c1"));
    pushMessage(m, withOrigin(meta(softId), softId));
    pushMessage(
      m,
      toolCallOutput({
        output: `[subagent running with subagent_id 1111aaaa; use input_subagent to poll for progress. Session ID: ${softId}]`,
        toolCallId: "c1",
        status: "completed",
      }),
    );

    // 2. User-detached call.
    const detachedId = "session-child-2222bbbb";
    pushMessage(
      m,
      toolCall({ name: "run_subagent", arguments: '{"prompt":"p2"}', toolCallId: "c2" }),
    );
    pushMessage(m, approvalDecision("allow", "c2"));
    pushMessage(m, withOrigin(meta(detachedId), detachedId));
    pushMessage(
      m,
      toolCallOutput({
        output: `[moved to the background by the user with subagent_id 2222bbbb; leave it running unattended. Session ID: ${detachedId}]`,
        toolCallId: "c2",
        status: "completed",
      }),
    );

    // 3. Foreground call that finished inside its window (quoting another handle in its text), then revived via input_subagent.
    const idleId = "session-child-3333cccc";
    pushMessage(
      m,
      toolCall({ name: "run_subagent", arguments: '{"prompt":"p3"}', toolCallId: "c3" }),
    );
    pushMessage(m, approvalDecision("allow", "c3"));
    pushMessage(m, withOrigin(meta(idleId), idleId));
    pushMessage(
      m,
      toolCallOutput({
        output:
          `Quoted marker: [subagent running in background with subagent_id 9999zzzz]\n` +
          `[subagent idle with subagent_id 3333cccc; Session ID: ${idleId}]`,
        toolCallId: "c3",
        status: "completed",
      }),
    );

    let nodes = extractTopology(m, "root", false);
    expect(nodes.find((n) => n.sessionId === softId)?.running).toBe(true);
    expect(nodes.find((n) => n.sessionId === detachedId)?.running).toBe(true);
    expect(nodes.find((n) => n.sessionId === idleId)?.running).toBe(false);

    // Settle softId via a legacy-prefixed handle, detachedId via full sessionId, and revive idleId via prefixed handle.
    pushMessage(m, userText("follow up in next task"));
    pushMessage(m, userText(DONE("subagent-1111aaaa"), "harness"));
    pushMessage(m, userText(DONE(detachedId), "harness"));
    pushMessage(m, toolCall({ name: "input_subagent", arguments: "{}", toolCallId: "c4" }));
    pushMessage(m, approvalDecision("allow", "c4"));
    pushMessage(
      m,
      toolCallOutput({
        output: "[subagent still running with subagent_id subagent-3333cccc]",
        toolCallId: "c4",
        status: "completed",
      }),
    );

    nodes = extractTopologyForChild(m, "root", false, idleId)!;
    expect(nodes.find((n) => n.sessionId === softId)?.running).toBe(false);
    expect(nodes.find((n) => n.sessionId === detachedId)?.running).toBe(false);
    expect(nodes.find((n) => n.sessionId === idleId)?.running).toBe(true);

    // Settle the revived idleId via full sessionId.
    pushMessage(m, toolCall({ name: "input_subagent", arguments: "{}", toolCallId: "c5" }));
    pushMessage(m, approvalDecision("allow", "c5"));
    pushMessage(
      m,
      toolCallOutput({
        output: `[subagent idle with subagent_id ${idleId}; send a follow-up prompt to continue]`,
        toolCallId: "c5",
        status: "completed",
      }),
    );
    nodes = extractTopologyForChild(m, "root", false, idleId)!;
    expect(nodes.find((n) => n.sessionId === idleId)?.running).toBe(false);

    // Colliding 8-char suffixes: settling the bare-suffix handle does not settle the full-id sibling.
    const collide1 = "session-one-4444dddd";
    const collide2 = "session-two-4444dddd";
    spawnBackground(m, "c6", collide1, "4444dddd");
    spawnBackground(m, "c7", collide2, collide2);
    pushMessage(m, userText(DONE("4444dddd"), "harness"));
    nodes = extractTopologyForChild(m, "root", false, collide2)!;
    expect(nodes.find((n) => n.sessionId === collide1)?.running).toBe(false);
    expect(nodes.find((n) => n.sessionId === collide2)?.running).toBe(true);
  });
});
