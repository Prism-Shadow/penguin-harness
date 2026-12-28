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
 *   protocol.
 * - Given a message sent between two rounds, the next round takes it in, and the goal keeps it.
 */
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hooksDir } from "@prismshadow/penguin-core";
import { waitFor } from "./helpers.js";
import { EVALUATION, GoalSession, OBJECTIVE, REVIEW, call, command } from "./goal-session.js";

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
      const deadline = () => Date.parse(goal.states.at(-1)?.persistent?.deadline ?? "");
      const evaluateB = "echo 83% > B";
      const refused = [
        () => command(evaluateB, { run_in_background: true }),
        () => command(evaluateB),
        () => call("run_subagent", { prompt: `${REVIEW} B`, run_in_background: true }),
        () => call("input_subagent", { subagent_id: handle("subagent_id"), prompt: "Now B." }),
        () => call("input_command", { process_id: handle("process_id"), chars: "B\n" }),
      ];
      const past = async () =>
        void (Number.isNaN(deadline()) || (await waitFor(() => Date.now() > deadline(), 20_000)));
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

  it("a message sent into the round survives a compaction before the round ends", async () => {
    goal = await GoalSession.open({ compactAfterTurns: 3 });
    const constraint = "The candidate must use no more tokens than the baseline.";
    goal.script.push(
      { reply: command("while [ ! -f release ]; do sleep 0.02; done") },
      { reply: command("echo second") },
      { reply: command("echo third") },
      { reply: "Kept within the baseline.", status: "complete" },
    );
    await goal.start();
    await waitFor(() => goal.requests.length === 1, 20_000);
    await goal.say(constraint);
    await goal.release();
    await goal.ended();
    expect(goal.compactions).toBe(1);
    const opening = goal.requests[3]!;
    expect(opening).not.toContain("echo second");
    expect(opening).toContain(OBJECTIVE);
    expect(opening).toContain(`1. ${constraint}`);
    expect(opening).toContain("to `resting` when nothing is left to do");
    // Three requests and the compaction's own.
    expect(opening).toContain(`Tokens used: ${4 * COST}.`);
    expect((await goal.record()).updates).toMatchObject([{ text: constraint }]);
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
