/**
 * Persistent goals (PRFC-0032) while a round runs: limits, compaction and the user's messages, on
 * a real core Session with the shipped plugin and a scripted model (goal-session.ts).
 *
 * - Given a Token budget used up in the middle of a round, the Task is told to wrap up, with what
 *   has been used and behind the result it was waiting for, and the goal ends as `budget_limited`
 *   with that Task: no other round runs.
 * - Given a deadline that passes in the middle of a round and a model that goes on regardless, the
 *   Task is cut off after ten more requests, the goal ends as `time_limited`, and nothing is
 *   requested afterwards.
 * - Given a limit reached while an evaluation and a subagent are at work, under an approval mode
 *   that allows everything, the model starts nothing new any more: no command, no subagent, and no
 *   further work for the one that runs, not even in the reply during which the deadline passes. The
 *   evaluation still finishes and reports, a file can still be written, and once the goal has
 *   ended a message of the user's can have the refused work done.
 * - Given a budget used up as a round ends, one wrap-up round runs, and a model that asks to rest
 *   in it does not get to, whatever still runs.
 * - Given a message sent into a round whose context is compacted before the round ends, the first
 *   request on the new context carries the objective, the message, the usage so far and the goal's
 *   protocol. With a limit reached by the reply before the compaction, by the compaction's own
 *   request or while that runs, it is the wrap-up's request, and carries the same.
 * - Given a message that comes in just when a compaction at a round's end is over, the round goes on
 *   to answer it with the objective, the updates and the work that runs in front of it.
 * - Given a request that the provider refuses, so that the turn is sent again on a new context, that
 *   request carries the goal and every message the user has sent, however many followed.
 * - Given a message sent between two rounds, the next round takes it in, and the goal keeps it.
 */
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hooksDir } from "@prismshadow/penguin-core";
import { waitFor } from "./helpers.js";
import {
  CONSTRAINT,
  EVALUATION,
  GoalSession,
  OBJECTIVE,
  REVIEW,
  call,
  command,
} from "./goal-session.js";

/** What one request of the scripted model costs (live-session.ts). */
const COST = 45;
const WRAP_UP = "Do not start new substantive work";

describe("persistent goals while a round runs", { timeout: 30_000 }, () => {
  let goal: GoalSession;
  afterEach(() => goal.close());

  it("a budget used up mid-round makes the rest of the Task the wrap-up", async () => {
    goal = await GoalSession.open();
    goal.script.push(
      { reply: command("echo first") },
      { reply: command("echo second") },
      { reply: "So far: two checks done, the evaluation remains." },
    );
    await goal.start({ budget: 2 * COST });
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests.map((text) => text.includes(WRAP_UP))).toEqual([false, false, true]);
    expect(goal.requests[2]).toContain("second");
    expect(goal.requests[2]).toContain(`Tokens used: ${2 * COST} / ${2 * COST}.`);
    expect(goal.states.at(-1)).toMatchObject({
      status: "budget_limited",
      rounds: 1,
      used: 3 * COST,
      persistent: { wrapUp: "budget" },
    });
  });

  it("a deadline that passes mid-round ends the goal, however long the model goes on", async () => {
    goal = await GoalSession.open();
    goal.script.push({ reply: command("sleep 1.05") });
    for (let i = 0; i < 30; i += 1) goal.script.push({ reply: call("read_file", { path: "." }) });
    await goal.start({ timeLimit: 1 });
    await goal.ended();
    expect(goal.requests).toHaveLength(11);
    expect(goal.requests[1]).toContain(WRAP_UP);
    expect(goal.states.at(-1)).toMatchObject({ status: "time_limited", rounds: 1 });
    expect(goal.busy).toBe(false);
  });

  it.each([
    { limits: { budget: 2 * COST }, reached: "token budget", status: "budget_limited" },
    { limits: { timeLimit: 3 }, reached: "deadline", status: "time_limited" },
  ])(
    "nothing new starts once the $reached is reached, and what runs finishes",
    async ({ limits, reached, status }) => {
      goal = await GoalSession.open();
      const handle = (kind: string) =>
        new RegExp(`with ${kind} ([\\w-]+)`).exec(goal.requests.join("\n"))![1]!;
      const processes = () => goal.manager.listProcesses(goal.row.sessionId);
      const evaluateB = "echo 83% > B";
      const refused = [
        () => command(evaluateB, { run_in_background: true }),
        () => command(evaluateB),
        () => call("run_subagent", { prompt: `${REVIEW} B`, run_in_background: true }),
        () => call("input_subagent", { subagent_id: handle("subagent_id"), prompt: "Now B." }),
        () => call("input_command", { process_id: handle("process_id"), chars: "B\n" }),
      ];
      const past = async () => {
        if (limits.timeLimit) await goal.pastDeadline();
      };
      goal.script.push(
        { reply: command(EVALUATION, { run_in_background: true }) },
        { reply: call("run_subagent", { prompt: `${REVIEW} A`, run_in_background: true }) },
        ...refused.map((reply, i) => ({ reply, ...(i === 0 ? { meanwhile: past } : {}) })),
        {
          reply: call("write_file", { file_path: "report.md", content: "B was not tried." }),
          meanwhile: async () => {
            await goal.release();
            await waitFor(() => !processes().some((p) => p.running), 20_000);
          },
        },
        {
          reply: () =>
            call("input_subagent", { subagent_id: handle("subagent_id"), yield_time_ms: 250 }),
        },
        { reply: "A reached 85%. B was not tried." },
      );
      await goal.start(limits);
      await goal.ended();
      expect(goal.states.at(-1)).toMatchObject({ status, rounds: 1 });
      const last = goal.requests.at(-1)!;
      expect(goal.requests).toHaveLength(goal.script.length);
      expect(last.split(`goal hook: the goal has reached its ${reached}`)).toHaveLength(
        refused.length + 1,
      );
      expect(last).toMatch(/\[background_task_done\][\s\S]*accuracy 85%/);
      expect(last).toContain("[subagent still running with subagent_id");
      expect(existsSync(path.join(goal.workspace, "report.md"))).toBe(true);
      expect(existsSync(path.join(goal.workspace, "B"))).toBe(false);
      expect(goal.manager.subagentsOf(goal.row.sessionId)).toHaveLength(1);
      expect(processes()).toHaveLength(1);

      goal.script.push({ reply: command(evaluateB) }, { reply: "B reached 83%." });
      await goal.say("Take B as well.");
      await goal.idle();
      expect(existsSync(path.join(goal.workspace, "B"))).toBe(true);
    },
  );

  it("a budget used up as a round ends gives one wrap-up round, which cannot rest", async () => {
    goal = await GoalSession.open();
    goal.script.push(
      { reply: command("sleep 30", { run_in_background: true }) },
      { reply: "Working." },
      { reply: "Waiting.", status: "resting" },
    );
    await goal.start({ budget: 2 * COST });
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain("reached its token budget");
    expect(goal.states.at(-1)).toMatchObject({ status: "budget_limited", rounds: 2 });
  });

  it.each<{ limit: string; budget?: number; timeLimit?: number }>([
    { limit: "no limit" },
    { limit: "the budget used up before it", budget: 3 * COST },
    { limit: "the budget used up by it", budget: 4 * COST },
    { limit: "the deadline passed in it", timeLimit: 3 },
  ])(
    "a message sent into the round survives its compaction, with $limit",
    async ({ budget, timeLimit }) => {
      goal = await GoalSession.open({ compactAfterTurns: 3 });
      goal.script.push(
        { reply: command(EVALUATION) },
        { reply: command("echo second") },
        { reply: command("echo third") },
        { reply: "Kept within the baseline.", status: "complete" },
      );
      if (timeLimit) goal.whileCompacting = () => goal.pastDeadline();
      await goal.startAndSay([CONSTRAINT], { budget, timeLimit });
      await goal.ended();
      expect(goal.compactions).toBe(1);
      expect(goal.requests).toHaveLength(4);
      const last = goal.requests.at(-1)!;
      expect(last).not.toContain("echo second");
      expect(last).toContain(OBJECTIVE);
      expect(last).toContain(`1. ${CONSTRAINT}`);
      // Three requests and the compaction's own.
      expect(last).toContain(`Tokens used: ${4 * COST}${budget ? ` / ${budget}` : ""}.`);
      const limited = budget !== undefined || timeLimit !== undefined;
      expect(last.split(WRAP_UP)).toHaveLength(limited ? 2 : 1);
      expect(last.includes("to `resting` when nothing is left to do")).toBe(!limited);
      expect((await goal.record()).updates).toMatchObject([{ text: CONSTRAINT }]);
    },
  );

  it("a message that comes in behind a compaction at the round's end is answered with the goal in view", async () => {
    goal = await GoalSession.open({ compactAfterTurns: 3 });
    const question = "How is it going?";
    goal.script.push(
      { reply: command(EVALUATION) },
      { reply: command("sleep 30", { run_in_background: true }) },
      { reply: "Waiting.", status: "resting" },
      { reply: "Still at it." },
    );
    goal.onCompacted = () => void goal.say(question);
    await goal.startAndSay([CONSTRAINT]);
    await waitFor(() => goal.requests.length === 4, 20_000);
    await goal.idle();
    const answer = goal.requests[3]!;
    // Into the round that was about to end, not as a Task of its own.
    expect(answer).toContain(`[user_steering]\\n${question}`);
    expect(answer).toContain(OBJECTIVE);
    expect(answer).toContain(`1. ${CONSTRAINT}`);
    expect(answer).toMatch(/still running:\\n- command proc-\w+: sleep 30/);
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });
  });

  it("a turn the provider refused is sent again with the goal, however much was said since", async () => {
    goal = await GoalSession.open();
    goal.script.push(
      { reply: command(EVALUATION) },
      { reply: command("echo second") },
      { reply: { refuse: { message: "prompt is too long" } } },
      { reply: "Kept within the baseline.", status: "complete" },
    );
    await goal.startAndSay([CONSTRAINT, "One.", "Two.", "Three."]);
    await goal.ended();
    expect(goal.requests).toHaveLength(4);
    expect(goal.requests[3]).toContain(OBJECTIVE);
    expect(goal.requests[3]).toContain(`1. ${CONSTRAINT}\\n2. One.\\n3. Two.\\n4. Three.`);
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 1 });
  });

  it("a message sent between two rounds is taken in by the next one", async () => {
    goal = await GoalSession.open();
    // A second stop hook, which holds the run between its Tasks until the test lets it go.
    const gate = path.join(hooksDir(goal.root, goal.row.projectId, goal.row.agentId), "gate");
    const [closed, reached] = [path.join(gate, "closed"), path.join(gate, "reached")];
    await fs.mkdir(gate, { recursive: true });
    await fs.writeFile(closed, "");
    await fs.writeFile(path.join(gate, "hooks.json"), '{"stop":[{"command":"gate.mjs"}]}');
    await fs.writeFile(
      path.join(gate, "gate.mjs"),
      `import fs from "node:fs";
fs.writeFileSync(${JSON.stringify(reached)}, "");
while (fs.existsSync(${JSON.stringify(closed)})) await new Promise((r) => setTimeout(r, 10));
`,
    );
    await goal.restart();
    goal.script.push(
      { reply: "First look done." },
      { reply: command("echo looking") },
      { reply: "Done.", status: "complete" },
    );
    await goal.start();
    await waitFor(() => existsSync(reached), 20_000);
    const constraint = "Use fewer tokens.";
    await goal.say(constraint);
    await fs.rm(closed);
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain(`[user_steering]\\n${constraint}`);
    expect((await goal.record()).updates).toMatchObject([{ text: constraint }]);
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });
});
