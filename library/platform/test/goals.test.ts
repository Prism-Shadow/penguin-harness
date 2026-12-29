/**
 * Goal mode on the server: SessionManager.startGoal and the goal events it derives.
 *
 * On a fake Session (the goal plugin's start answered in its place, no scripts, no LLM):
 * - A goal run maps its round inputs and the goal hook's answers to goal_round and
 *   goal_finished events.
 * - The recorded objective leaves the attached images out, so the display copy stays path-free.
 * - A background completion notice inside a round is not a round boundary.
 * - A second goal while one runs is a 409.
 * - An Agent without the goal hook package is a 409 goal_plugin_not_installed before its
 *   Session is loaded; with the package on disk but no goal start hook in the Session, the
 *   same 409 comes after the load.
 * - A start hook that fails (the sandbox refusing its script included) is a 409
 *   goal_start_failed naming the reason; the Session stays idle and takes the next Task.
 * - A throw after the terminal event publishes no contradicting outcome; a stream that ends
 *   without the terminal event closes the goal as aborted.
 *
 * On a real core Session running the installed scripts against a loopback model, with a
 * hand-written every-prompt package beside the goal package (both for the package the library
 * ships and for one installed before user_prompt ran on every Prompt):
 * - A goal start runs the goal's start by name, and the other package's context rides round 1
 *   without counting as a round.
 * - An ordinary Task starts no goal; only the other package's hook runs for it.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { DatabaseSync } from "node:sqlite";
import {
  assistantText,
  buildSkillsMessage,
  hookEvent,
  hooksDir,
  imageUrlMessage,
  inlineData,
  tokenUsage,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, TokenCounts } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionManager } from "../src/session-manager.js";
import type { RuntimeSession } from "../src/session-manager.js";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { fakeSession } from "./fixtures/session.js";
import { makeTempRoot, removeTempRoot, waitFor } from "./helpers.js";

const ROW: SessionRow = {
  sessionId: "session-1",
  projectId: "p1",
  agentId: "a1",
  modelId: "m1",
  provider: "custom",
  workspace: "/tmp/w",
  approvalMode: "allow-all",
  title: null,
  createdAt: "2026-07-06T00:00:00.000Z",
  lastActiveAt: "2026-07-06T00:00:00.000Z",
};

function usage(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: 0, total };
}

/** A goal round's injected input, as the host records it: plain protocol text, stamped `sender: "harness"`. */
function roundInput(round: number): AmspRecord {
  return userText(`goal round ${round} protocol lines`, "harness");
}

/** The goal hook's answer, as core records it: the file's state after the decision. */
function goalHook(
  decision: "continue" | "stop",
  status: string,
  round: number,
  tokensUsed: number,
  budget = -1,
): AmspRecord {
  return hookEvent({
    hook: "stop",
    name: "goal",
    decision,
    output: { status, round, tokens_used: tokensUsed, budget },
  });
}

function serverEvents(events: ChannelEvent[]) {
  return events
    .filter((e) => e.event === "server_event")
    .map((e) => JSON.parse(e.data) as { type: string; [k: string]: unknown });
}

describe("SessionManager.startGoal", () => {
  let db: DatabaseSync;
  let sessions: SessionsRepo;
  let channels: ChannelHub;

  beforeEach(() => {
    db = openDatabase(":memory:", [SESSION_SCHEMA]);
    sessions = wire(SessionsRepo, { db: db });
    sessions.insert(ROW);
    channels = new ChannelHub();
  });
  afterEach(() => {
    channels.dispose();
    db.close();
  });

  type RunOpts = Record<string, never>;

  /**
   * Fake session: `runUserPromptHook` answers the way the goal plugin's start script would
   * (round 1's protocol text, recorded with what it was asked), and `run` emits the goal
   * stream the way core would — the run's own initial input is NEVER yielded (startGoal
   * publishes it; the tap counts round 1 off the seeded input), later rounds'
   * harness-stamped injections and the goal hook's answers are (the hook loop is core's and
   * the decisions are the goal plugin's; both are tested where they live).
   */
  function goalFakeSession(stream: (input: AmspRecord[]) => AmspRecord[]): RuntimeSession & {
    runOpts: RunOpts[];
    runs: AmspRecord[][];
    starts: Array<{ name: string; prompt: string; extras: unknown }>;
  } {
    const runOpts: RunOpts[] = [];
    const runs: AmspRecord[][] = [];
    const starts: Array<{ name: string; prompt: string; extras: unknown }> = [];
    const session = fakeSession(ROW.sessionId, {
      async runUserPromptHook(name, prompt, extras) {
        starts.push({ name, prompt, extras });
        return { context: "goal round 1 protocol lines" };
      },
      async *run(input: AmspRecord[]) {
        runs.push(input);
        runOpts.push({});
        yield* stream(input);
      },
    });
    return Object.assign(session, { runOpts, runs, starts });
  }

  /** With `root`, the manager reads the Agent's hook packages off that data root before a load. */
  function makeManager(
    session: RuntimeSession,
    opts: { root?: string; loads?: { count: number } } = {},
  ): SessionManager {
    return new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: {
        load: async () => {
          if (opts.loads) opts.loads.count += 1;
          return session;
        },
      },
      recorder: { record: async () => {} },
      log: () => {},
      ...(opts.root !== undefined ? { root: opts.root } : {}),
    });
  }

  it("drives one goal-mode run, mapping the round inputs and the hook's answers to goal events", async () => {
    const text = buildSkillsMessage(["web-design"], "make it work");
    const session = goalFakeSession(() => [
      assistantText("round 1 work"),
      tokenUsage(usage(100), usage(100)),
      goalHook("continue", "active", 2, 100),
      roundInput(2),
      assistantText("round 2 work"),
      tokenUsage(usage(200), usage(200)),
      goalHook("stop", "complete", 2, 300),
    ]);
    const manager = makeManager(session);
    const events: ChannelEvent[] = [];
    channels.get(ROW.sessionId).subscribe((e) => events.push(e));

    await manager.startGoal(ROW.sessionId, {
      messages: [userText(text)],
      objective: "make it work",
      budget: -1,
    });
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");

    // The goal plugin's user_prompt hook is run with the objective and the budget, and one
    // run call carries the whole goal — the user's message then the hook's context stamped
    // as harness-injected, no extra run options: the plugin's stop hook drives the rounds
    // inside it, and the thinking level is the Session's own soft state rather than a
    // per-run parameter.
    expect(session.starts).toEqual([
      { name: "goal", prompt: "make it work", extras: { budget: -1 } },
    ]);
    expect(session.runs.map((run) => run.map((m) => m.payload))).toEqual([
      [userText(text).payload, roundInput(1).payload],
    ]);
    expect(session.runOpts).toEqual([{}]);

    const server = serverEvents(events);
    // The published objective is the one the route passed (the user's own text, markers stripped).
    expect(server.find((e) => e.type === "goal_started")).toMatchObject({
      objective: "make it work",
      budget: -1,
    });
    const rounds = server.filter((e) => e.type === "goal_round");
    expect(rounds).toHaveLength(2);
    // Round 2's `used` is what the hook recorded when it decided to continue.
    expect(rounds[0]).toMatchObject({ round: 1, used: 0 });
    expect(rounds[1]).toMatchObject({ round: 2, used: 100 });
    expect(server.find((e) => e.type === "goal_finished")).toMatchObject({
      outcome: "complete",
      rounds: 2,
      used: 300,
    });

    // The inputs were published on the message stream (no `event:` name) for live viewers —
    // round 1 echoed by the manager (core never yields a run's initial input, and a page
    // already subscribed would otherwise miss it until a reload), round 2 off the stream:
    // the user's own message verbatim — the [use_skills] block included — and both rounds'
    // harness-stamped protocol messages.
    const published = events
      .filter((e) => e.event === undefined)
      .map((e) => JSON.parse(e.data) as AmspRecord)
      .filter((m) => m.type === "model_msg" && (m.payload as { role?: string }).role === "user");
    expect(published).toHaveLength(3);
    expect((published[0]!.payload as { text: string }).text).toContain("[use_skills]");
    expect(published.map((m) => (m.payload as { sender?: string }).sender ?? "user")).toEqual([
      "user",
      "harness",
      "harness",
    ]);
  });

  it("names a goal's saved clip in the person's message, not in the protocol's", async () => {
    const session = goalFakeSession(() => [goalHook("stop", "complete", 1, 10)]);
    const saved = [
      userText("make it work\n\n[attached file: /scratch/upload-0000000a.wav]"),
      inlineData("user", "penguin-file:upload-0000000a.wav", "audio/wav"),
    ];
    const asked: AmspRecord[][] = [];
    session.saveAudioInput = async (input) => {
      asked.push(input);
      return saved;
    };
    const manager = makeManager(session);
    const events: ChannelEvent[] = [];
    channels.get(ROW.sessionId).subscribe((e) => events.push(e));
    const messages = [userText("make it work"), inlineData("user", "UklGRg==", "audio/wav")];
    await manager.startGoal(ROW.sessionId, { messages, objective: "make it work", budget: -1 });
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");

    expect(asked).toEqual([messages]);
    const sent = [...saved.map((m) => m.payload), roundInput(1).payload];
    expect(session.runs[0]!.map((m) => m.payload)).toEqual(sent);
    const published = events
      .filter((e) => e.event === undefined)
      .map((e) => JSON.parse(e.data) as AmspRecord)
      .filter((m) => (m.payload as { role?: string }).role === "user");
    expect(published.map((m) => m.payload)).toEqual(sent);
  });

  it("records the objective without the attached images: the display copy stays path-free", async () => {
    // Core folds the attached images into `[attached image: …]` lines inside the objective it
    // re-injects each round. The objective published here is the one shown to people — status
    // card, goal_started, title material — so it keeps the user's words only.
    const session = goalFakeSession(() => [goalHook("stop", "complete", 1, 10)]);
    const manager = makeManager(session);
    const events: ChannelEvent[] = [];
    channels.get(ROW.sessionId).subscribe((e) => events.push(e));

    await manager.startGoal(ROW.sessionId, {
      messages: [userText("Match this mockup"), imageUrlMessage("data:image/png;base64,aGk=")],
      objective: "Match this mockup",
      budget: -1,
    });
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");

    // The whole input reaches core (the images included, then the protocol message) — only
    // the published objective differs.
    expect(session.runs[0]).toHaveLength(3);
    expect(serverEvents(events).find((e) => e.type === "goal_started")?.objective).toBe(
      "Match this mockup",
    );
  });

  it("a background completion notice inside a round is not a round boundary", async () => {
    const notice = userText(
      "[background_task_done]\nkind: command\nid: proc-1\nstatus: completed\n[/background_task_done]\n\nBackground command finished",
      "harness",
    );
    const session = goalFakeSession(() => [
      assistantText("working"),
      notice,
      assistantText("absorbed"),
      goalHook("stop", "complete", 1, 10),
    ]);
    const manager = makeManager(session);
    const events: ChannelEvent[] = [];
    channels.get(ROW.sessionId).subscribe((e) => events.push(e));
    await manager.startGoal(ROW.sessionId, {
      messages: [userText("obj")],
      objective: "obj",
      budget: -1,
    });
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");
    const rounds = serverEvents(events).filter((e) => e.type === "goal_round");
    expect(rounds).toEqual([expect.objectContaining({ round: 1 })]);
  });

  it("409s while a goal is running (mutual exclusion)", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const session = goalFakeSession(() => [roundInput(1), goalHook("stop", "complete", 1, 0)]);
    const orig = session.run.bind(session);
    session.run = async function* (input, opts) {
      yield* orig(input, opts);
      await gate;
    };
    const manager = makeManager(session);
    await manager.startGoal(ROW.sessionId, {
      messages: [userText("obj")],
      objective: "obj",
      budget: -1,
    });
    await expect(manager.startTask(ROW.sessionId, [userText("x")])).rejects.toMatchObject({
      status: 409,
    });
    // A second goal is refused BEFORE its start hook runs: the hook rewrites the goal file
    // the running goal's stop hook reads, so the idle check has to come first.
    await expect(
      manager.startGoal(ROW.sessionId, { messages: [userText("y")], objective: "y", budget: -1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(session.starts).toHaveLength(1);
    release();
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");
  });

  it("refuses a goal before loading the Session when its Agent has no goal hook package", async () => {
    const root = await makeTempRoot();
    try {
      const session = goalFakeSession(() => []);
      const loads = { count: 0 };
      const manager = makeManager(session, { root, loads });
      await expect(
        manager.startGoal(ROW.sessionId, {
          messages: [userText("obj")],
          objective: "obj",
          budget: -1,
        }),
      ).rejects.toMatchObject({ status: 409, code: "goal_plugin_not_installed" });
      // Nothing was built for a request that was always going to be refused.
      expect(loads.count).toBe(0);
      expect(session.starts).toEqual([]);
      expect(manager.statusOf(ROW.sessionId)).toBe("idle");
    } finally {
      await removeTempRoot(root);
    }
  });

  it("409s goal_plugin_not_installed when the package is there but its Session has no goal user_prompt hook", async () => {
    const root = await makeTempRoot();
    try {
      const goalDir = path.join(hooksDir(root, ROW.projectId, ROW.agentId), "goal");
      await fs.mkdir(goalDir, { recursive: true });
      await fs.writeFile(path.join(goalDir, "hooks.json"), "{}\n");
      const session = goalFakeSession(() => []);
      session.runUserPromptHook = async () => null;
      const loads = { count: 0 };
      const manager = makeManager(session, { root, loads });
      await expect(
        manager.startGoal(ROW.sessionId, {
          messages: [userText("obj")],
          objective: "obj",
          budget: -1,
        }),
      ).rejects.toMatchObject({ status: 409, code: "goal_plugin_not_installed" });
      // The package on disk let the request through to the Session, whose hook said no.
      expect(loads.count).toBe(1);
      expect(manager.statusOf(ROW.sessionId)).toBe("idle");
    } finally {
      await removeTempRoot(root);
    }
  });

  it("a start hook that fails is a 409 goal_start_failed with its reason, and the Session stays usable", async () => {
    const session = goalFakeSession(() => []);
    // The WSL backend's refusal, as core reports a confiner that throws.
    session.runUserPromptHook = async () => {
      throw new Error("sandbox: penguin-wsl cannot run C:\\hooks\\goal\\start.mjs");
    };
    const manager = makeManager(session);
    const start = manager.startGoal(ROW.sessionId, {
      messages: [userText("obj")],
      objective: "obj",
      budget: -1,
    });
    await expect(start).rejects.toMatchObject({ status: 409, code: "goal_start_failed" });
    await expect(start).rejects.toThrow(
      "sandbox: penguin-wsl cannot run C:\\hooks\\goal\\start.mjs",
    );
    expect(manager.statusOf(ROW.sessionId)).toBe("idle");
    await manager.startTask(ROW.sessionId, [userText("x")]);
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");
    expect(session.runs).toHaveLength(1);
  });

  it("a goal its sender has given up by then is not started, and no goal file is written", async () => {
    const session = goalFakeSession(() => []);
    const manager = makeManager(session);
    const start = manager.startGoal(
      ROW.sessionId,
      {
        messages: [userText("obj")],
        objective: "obj",
        budget: -1,
      },
      () => {
        throw new HttpError(409, "given_up", "The caller gave this request up.");
      },
    );
    await expect(start).rejects.toMatchObject({ code: "given_up" });
    expect(session.starts).toEqual([]);
    expect(session.runs).toEqual([]);
    expect(manager.statusOf(ROW.sessionId)).toBe("idle");
  });

  it("a goal given up while its start hook runs is not started, and the hook's goal file goes", async () => {
    const session = goalFakeSession(() => []);
    const manager = makeManager(session);
    let takenBack = 0;
    const start = manager.startGoal(
      ROW.sessionId,
      {
        messages: [userText("obj")],
        objective: "obj",
        budget: -1,
      },
      () => {
        if (session.starts.length > 0)
          throw new HttpError(409, "given_up", "The caller gave this request up.");
      },
      async () => {
        takenBack += 1;
      },
    );
    await expect(start).rejects.toMatchObject({ code: "given_up" });
    expect(takenBack).toBe(1);
    expect(session.runs).toEqual([]);
    expect(manager.statusOf(ROW.sessionId)).toBe("idle");
  });

  it("a throw after the terminal event does not publish a contradicting outcome", async () => {
    const session = goalFakeSession(() => []);
    session.run = async function* () {
      yield goalHook("stop", "complete", 1, 42);
      throw new Error("post-terminal hiccup");
    };
    const manager = makeManager(session);
    const events: ChannelEvent[] = [];
    channels.get(ROW.sessionId).subscribe((e) => events.push(e));

    await manager.startGoal(ROW.sessionId, {
      messages: [userText("obj")],
      objective: "obj",
      budget: -1,
    });
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");

    const finished = serverEvents(events).filter((e) => e.type === "goal_finished");
    expect(finished).toEqual([expect.objectContaining({ outcome: "complete", used: 42 })]);
  });

  it("closes the goal as aborted when the stream ends without the hook's terminal event", async () => {
    // A cut-off run (infrastructure failure upstream) must not leave the banner active.
    const session = goalFakeSession(() => [
      assistantText("partial work"),
      tokenUsage(usage(50), usage(50)),
    ]);
    const manager = makeManager(session);
    const events: ChannelEvent[] = [];
    channels.get(ROW.sessionId).subscribe((e) => events.push(e));

    await manager.startGoal(ROW.sessionId, {
      messages: [userText("obj")],
      objective: "obj",
      budget: 1000,
    });
    await waitFor(() => manager.statusOf(ROW.sessionId) === "idle");

    expect(serverEvents(events).find((e) => e.type === "goal_finished")).toMatchObject({
      outcome: "aborted",
      rounds: 1,
      used: 0,
    });
  });
});
