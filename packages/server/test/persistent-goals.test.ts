/**
 * Persistent goals (PRFC-0032) between runs, on a real core Session with the shipped plugin and a
 * scripted model (goal-session.ts). What happens inside a round is persistent-goal-rounds.test.ts's.
 *
 * - Given a goal that rests on a background evaluation, the run ends, the goal reads `resting`
 *   with what it waits for, and no model request is made until the evaluation reports; the
 *   report starts the next round.
 * - Given a resting goal, a user message is answered by one Task, the goal rests again, the
 *   round does not move, and the message is restated in the round the report starts.
 * - Given a command that merely outlived its foreground window, the goal can rest on it, and its
 *   end wakes the goal.
 * - Given a goal that rests twice on the same subagent (the second time after sending it a
 *   follow-up), each of its reports wakes a new round.
 * - Given a goal that rests on a subagent the user stops, the goal goes on, told that the
 *   outcome is unknown.
 * - Given a resting goal the user stops, it ends as `cancelled` without a model request, and the
 *   evaluation finishing later starts nothing, also when the user had just stopped the
 *   evaluation as well.
 * - Given a resting goal whose evaluation did not survive a restart, the user's next message
 *   ends it as `aborted` and runs as an ordinary Task, and the message after that does not
 *   revive it.
 * - Given a Session that asks before every tool call, a persistent goal's tool call waits for
 *   the person like any other, and a denied one does not run.
 * - Given a background command the model polls until it exits, its outcome reaches the model
 *   once: no report follows the poll's result.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor } from "./helpers.js";
import { EVALUATION, GoalSession, REVIEW, call, command } from "./goal-session.js";

describe("persistent goals between runs", { timeout: 30_000 }, () => {
  let goal: GoalSession;
  beforeEach(async () => {
    goal = await GoalSession.open();
  });
  afterEach(() => goal.close());

  const processes = () => goal.manager.listProcesses(goal.row.sessionId);
  const evaluationOver = () => waitFor(() => !processes().some((p) => p.running), 20_000);
  /** The handle a tool result named (`with subagent_id X`), from the requests so far. */
  const handle = (kind: "subagent_id" | "process_id"): string => {
    const found = new RegExp(`with ${kind} ([\\w-]+)`).exec(goal.requests.join("\n"));
    if (!found) throw new Error(`no ${kind} in the requests so far`);
    return found[1]!;
  };
  const review = call("run_subagent", {
    prompt: `${REVIEW}: review candidate A`,
    run_in_background: true,
  });

  it("rests with no model request until the evaluation reports, and the report starts the next round", async () => {
    await goal.rest();
    expect(goal.requests).toHaveLength(2);
    expect(goal.states.at(-1)?.persistent?.awaiting).toEqual([
      expect.stringContaining("while [ ! -f release ]"),
    ]);

    goal.script.push({ reply: "Candidate A verified; done.", status: "complete" });
    await goal.release();
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    // The woken round: the report, then the goal's message.
    expect(goal.requests[2]).toMatch(
      /\[background_task_done\][\s\S]*accuracy 85%[\s\S]*has reported/,
    );
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });

  it("answers a message during the rest without moving the round, rests again, and restates it", async () => {
    await goal.rest();
    const constraint = "Also: the candidate must use no more tokens than the baseline.";
    goal.script.push({ reply: "Still running; noted." });
    await goal.say(constraint);
    await goal.idle();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain("The persistent goal is resting");
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });

    goal.script.push({ reply: "Rejecting A.", status: "complete" });
    await goal.release();
    await goal.ended();
    expect(goal.requests[3]).toContain(`1. ${constraint}`);
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });

  it("rests on a command that outlived its foreground window, and its end wakes the goal", async () => {
    await goal.rest(command(EVALUATION, { yield_time_ms: 250 }));
    goal.script.push({ reply: "Verified.", status: "complete" });
    await goal.release();
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain("accuracy 85%");
  });

  it("a subagent sent a follow-up wakes the goal again when it reports a second time", async () => {
    await goal.rest(review);
    goal.script.push(
      {
        reply: () =>
          call("input_subagent", { subagent_id: handle("subagent_id"), prompt: "Check it again." }),
      },
      { reply: "Waiting for the second review.", status: "resting" },
    );
    goal.answerReview(0);
    await waitFor(() => goal.states.at(-1)?.status === "resting" && !goal.busy, 20_000);
    await waitFor(() => goal.states.at(-1)?.rounds === 2 && !goal.busy, 20_000);
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 2 });

    // The same subagent id reports a new outcome.
    goal.script.push({ reply: "Both reviews agree; done.", status: "complete" });
    goal.answerReview(1);
    await goal.ended();
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 3 });
  });

  it("goes on when the user stops the subagent it rests on", async () => {
    await goal.rest(review);
    goal.script.push({ reply: "Reviewed it myself.", status: "complete" });
    const [child] = goal.manager.subagentsOf(goal.row.sessionId);
    await waitFor(() => goal.manager.abortTask(child!.sessionId), 20_000);
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain("ended without a report, so its outcome is");
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });

  it("a stop during the rest cancels without a model request, and the late result starts nothing", async () => {
    await goal.rest();
    await expect(goal.manager.stopGoal(goal.row.sessionId)).resolves.toEqual({ stopped: true });
    expect(goal.states.at(-1)).toMatchObject({ status: "cancelled" });
    await goal.release();
    await evaluationOver();
    await goal.idle();
    expect(goal.requests).toHaveLength(2);
    expect(await goal.record()).toMatchObject({ status: "cancelled", ended: true });
    await expect(goal.manager.stopGoal(goal.row.sessionId)).resolves.toEqual({ stopped: false });
  });

  it("a stop of the goal right after its evaluation's holds too, though that one is still ending", async () => {
    await goal.rest(
      command("trap '' TERM; while :; do sleep 0.05; done", { run_in_background: true }),
    );
    const [{ processId, pid }] = processes() as [ReturnType<typeof processes>[number]];
    expect(goal.manager.killProcess(goal.row.sessionId, processId)).toBe(true);
    await expect(goal.manager.stopGoal(goal.row.sessionId)).resolves.toEqual({ stopped: true });
    await waitFor(() => {
      try {
        process.kill(pid!, 0);
        return false;
      } catch {
        return true;
      }
    }, 20_000);
    await new Promise((r) => setTimeout(r, 200));
    await goal.idle();
    expect(goal.requests).toHaveLength(2);
    expect(goal.states.at(-1)).toMatchObject({ status: "cancelled" });
  });

  it("a rest that lost its evaluation in a restart ends as aborted at the next message, which runs as an ordinary Task", async () => {
    await goal.rest();
    await goal.restart();
    expect(await goal.manager.persistentGoal(goal.row.sessionId)).toMatchObject({
      status: "aborted",
    });
    await goal.say("hello");
    await goal.ended();
    expect(goal.states.at(-1)).toMatchObject({ status: "aborted", rounds: 1 });
    // The goal's own message is behind the objective and the first round only.
    const told = (text: string) => text.split("sent automatically by goal mode").length - 1;
    expect(told(goal.requests[2]!)).toBe(1);

    await goal.say("are you there?");
    await goal.idle();
    expect(goal.requests).toHaveLength(4);
    expect(told(goal.requests[3]!)).toBe(1);
    expect(await goal.record()).toMatchObject({ status: "aborted", round: 1 });
  });

  it("a tool call waits for approval under always-ask, and a denied one does not run", async () => {
    // The mode is read from the row at every decision.
    goal.sessions.updateApprovalMode(goal.row.sessionId, "always-ask");
    goal.script.push(
      { reply: command(EVALUATION, { run_in_background: true }) },
      { reply: "Not allowed; stopping.", status: "blocked" },
    );
    await goal.start();
    await waitFor(() => goal.manager.pendingApprovals(goal.row.sessionId).length === 1, 20_000);
    expect(processes()).toEqual([]);
    const [pending] = goal.manager.pendingApprovals(goal.row.sessionId);
    const callId = pending!.toolCall.payload.tool_call_id;
    goal.manager.decideApproval(goal.row.sessionId, callId, "deny");
    await goal.ended();
    expect(processes()).toEqual([]);
    expect(goal.states.at(-1)).toMatchObject({ status: "blocked" });
  });

  it("a command the model polls until it exits reaches the model once", async () => {
    goal.script.push(
      { reply: command("read go; echo accuracy 88%", { run_in_background: true }) },
      {
        reply: () =>
          call("input_command", {
            process_id: handle("process_id"),
            chars: "go\n",
            yield_time_ms: 10_000,
          }),
      },
      { reply: "Candidate B verified; done.", status: "complete" },
    );
    await goal.start();
    await goal.ended();
    await evaluationOver();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain("accuracy 88%");
    expect(goal.requests.join("\n")).not.toContain("[background_task_done]");
  });
});
