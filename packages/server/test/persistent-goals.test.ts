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
 * - Given a goal the user stops while its subagent works, another goal can rest on that subagent,
 *   and its report wakes it.
 * - Given a resting goal whose answer to a message meets a provider that fails, the goal rests on,
 *   whoever wrote: the evaluation's report wakes it, and the message goes with it.
 * - Given a goal that rests on a subagent the user stops, the goal goes on, told that the user
 *   stopped it.
 * - Given a goal that rests on a subagent and a server, and answers a message, the next round
 *   starts when the subagent reports into that answer, and when the user stops it meanwhile: the
 *   goal does not rest on with the server alone.
 * - Given a server beside the work the model is about to wait for, that work can end while the
 *   model still replies that it waits: a command a foreground call left running, or a subagent the
 *   user stops. The goal is told all the same, and does not rest on with the server alone.
 * - Given a resting goal the user stops, it ends as `cancelled` without a model request, and the
 *   evaluation finishing later starts nothing, also when the user had just stopped the
 *   evaluation as well.
 * - Given a command launched before the goal, its report wakes the goal's rest like any other.
 *   Once the user has stopped the goal it still arrives, and starts an ordinary Task that is told
 *   the goal has ended; the goal's own evaluation starts nothing.
 * - Given a schedule's prompt that arrives during the rest and starts a command, the command still
 *   reports once the user has stopped the goal.
 * - Given an evaluation that ends while such an answer fails, its report wakes the goal, also when it
 *   had just reached the answer. Given a deadline that passes meanwhile, the goal wraps up.
 * - Given such an answer that the user sends again, its question stays the one update, though the
 *   context is compacted meanwhile.
 * - Given a message that is just being taken to the goal as the server goes down, the next Task once it
 *   is back has it.
 * - Given a schedule's job that comes just as the goal's deadline has passed, the job is done all
 *   the same, and the goal wraps up behind it.
 * - Given a schedule's job whose own command reports into it, what the job starts after that is not
 *   the goal's either, and still reports once the goal is over.
 * - Given a subagent from before the goal whose command waits for the user as the goal's deadline
 *   passes, the question is still there once the goal is over, and the command runs when allowed.
 * - Given a resting goal whose evaluation did not survive a restart, the user's next message
 *   ends it as `aborted` and runs as an ordinary Task that is told so, and the message after
 *   that does not revive it.
 * - Given a goal that ended as `blocked`, the user's answer runs as an ordinary Task that is told
 *   so. Whatever status the model writes from then on, the goal stays ended, and the evaluation it
 *   starts then still reports. If the context was compacted as the goal ended, or the model
 *   switched since, the Task is given the objective, the updates and the work that runs with it.
 * - Given a round that failed, or that the user stopped, and is sent again, the Task is told that the
 *   goal is over and does not wait for an evaluation that no longer reports.
 * - Given a goal that broke off and a word to go on that broke off as well, the model that takes over
 *   then is given the goal with the next message.
 * - Given a resting goal whose context the user compacts by hand, the wrap-up once its time has
 *   run out carries the updates and names the evaluation that runs.
 * - Given a Session that asks before every tool call, a persistent goal's tool call waits for
 *   the person like any other, and a denied one does not run.
 * - Given a background command the model polls until it exits, its outcome reaches the model
 *   once: no report follows the poll's result.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "./helpers.js";
import { userText } from "@prismshadow/penguin-core";
import {
  CONSTRAINT,
  EVALUATION,
  GoalSession,
  OBJECTIVE,
  REVIEW,
  call,
  command,
} from "./goal-session.js";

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

  it("another goal rests on the subagent that a stopped one left at work, and its report wakes it", async () => {
    await goal.rest(review);
    await goal.manager.stopGoal(goal.row.sessionId);
    goal.script.push({ reply: "I wait for that review.", status: "resting" });
    await goal.start({ timeLimit: 3600 });
    await goal.idle();
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });
    goal.script.push({ reply: "It holds up; done.", status: "complete" });
    goal.answerReview(0);
    await goal.ended();
    expect(goal.requests).toHaveLength(4);
    expect(goal.requests[3]).toContain("The candidate holds up.");
  });

  it.each([
    ["the user's question", () => goal.say("How is it going?")],
    [
      "a schedule's prompt",
      () => goal.manager.startTask(goal.row.sessionId, [userText("How is it going?", "server")]),
    ],
  ])("%s that meets a failing provider leaves the goal at rest", async (_who, ask) => {
    await goal.rest();
    goal.script.push({ reply: { refuse: { message: "no credit left", status: 403 } } });
    await ask();
    await goal.idle();
    expect(goal.requests).toHaveLength(3);
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });
    goal.script.push({ reply: "85%; done.", status: "complete" });
    await goal.release();
    await goal.ended();
    expect(goal.requests[3]).toMatch(/How is it going\?[^]*accuracy 85%[^]*has reported/);
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });

  it("goes on when the user stops the subagent it rests on", async () => {
    await goal.rest(review);
    goal.script.push({ reply: "Reviewed it myself.", status: "complete" });
    const [child] = goal.manager.subagentsOf(goal.row.sessionId);
    await waitFor(() => goal.manager.abortTask(child!.sessionId), 20_000);
    await goal.ended();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[2]).toContain("review candidate A` (subagent_id");
    expect(goal.requests[2]).toContain("stopped by the user");
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });

  it.each([
    ["reports into the answer", "The candidate holds up."],
    ["is stopped during the answer", "stopped by the user"],
  ])("goes on when the subagent %s, though a server still runs", async (how, told) => {
    goal.script.push({ reply: command("sleep 600", { run_in_background: true }) });
    await goal.rest(review);
    goal.script.push(
      { reply: command("while [ ! -f go ]; do sleep 0.02; done") },
      { reply: "The review is still running." },
      { reply: "The review is over; done.", status: "complete" },
    );
    await goal.say("How is it going?");
    await waitFor(() => goal.requests.length === 4, 20_000);
    const running = () => goal.manager.subagentsOf(goal.row.sessionId).filter((s) => s.running);
    if (how.startsWith("reports")) goal.answerReview(0);
    else await waitFor(() => goal.manager.abortTask(running()[0]!.sessionId), 20_000);
    await waitFor(() => running().length === 0, 20_000);
    await fs.writeFile(path.join(goal.workspace, "go"), "");
    await goal.ended();
    expect(goal.requests).toHaveLength(6);
    expect(goal.requests[5]).toContain(told);
    expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
  });

  it.each([
    ["a command left running ends", "accuracy 85%"],
    ["the user stops the subagent", "stopped by the user"],
  ])("goes on when %s as the model says it waits, though a server runs", async (what, told) => {
    const left = what.startsWith("a command");
    const stop = () => {
      const [child] = goal.manager.subagentsOf(goal.row.sessionId);
      return waitFor(() => goal.manager.abortTask(child!.sessionId), 20_000);
    };
    const over = () =>
      waitFor(
        () =>
          !processes().some((p) => p.running && p.cmd.includes("release")) &&
          !goal.manager.subagentsOf(goal.row.sessionId).some((s) => s.running),
        20_000,
      );
    goal.script.push(
      { reply: command("sleep 600", { run_in_background: true }) },
      { reply: left ? command(EVALUATION, { yield_time_ms: 250 }) : review },
      {
        reply: "Waiting.",
        status: "resting",
        meanwhile: async () => {
          await (left ? goal.release() : stop());
          await over();
        },
      },
      { reply: "Noted; done.", status: "complete" },
    );
    await goal.start({ timeLimit: 3600 });
    await goal.ended();
    expect(goal.requests).toHaveLength(4);
    expect(goal.requests[3]).toContain(told);
    expect(goal.states.at(-1)).toMatchObject({ status: "complete" });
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

  /** An ordinary Task that leaves a background command running, for a goal to start beside. */
  async function earlierCommand(): Promise<void> {
    const wait = "until [ -f earlier ]; do sleep 0.02; done; echo earlier work is done";
    goal.script.push(
      { reply: command(wait, { run_in_background: true }) },
      { reply: "Running; I will hear of it." },
    );
    await goal.say("Run the earlier work in the background.");
    await goal.idle();
    expect(goal.requests).toHaveLength(2);
  }
  const earlierCommandEnds = () => fs.writeFile(path.join(goal.workspace, "earlier"), "");

  it("a command from before the goal still reports after the user's stop, and does not bring the goal back", async () => {
    await earlierCommand();
    await goal.rest();
    expect(goal.states.at(-1)?.persistent?.awaiting).toHaveLength(2);
    await goal.manager.stopGoal(goal.row.sessionId);
    // The goal's own evaluation ends first, and starts nothing.
    await goal.release();
    await waitFor(() => processes().filter((p) => p.running).length === 1, 20_000);
    await new Promise((r) => setTimeout(r, 200));
    expect(goal.requests).toHaveLength(4);

    await earlierCommandEnds();
    await waitFor(() => goal.requests.length === 5, 20_000);
    await goal.idle();
    expect(goal.requests[4]).toMatch(
      /\[background_task_done\][\s\S]*earlier work is done[\s\S]*The user stopped it at /,
    );
    expect(goal.requests[4]!.match(/Background command finished/g)).toHaveLength(1);
    expect(await goal.record()).toMatchObject({ status: "cancelled", round: 1 });
  });

  it("a command from before the goal wakes its rest like any other", async () => {
    await earlierCommand();
    await goal.rest();
    goal.script.push({ reply: "That is all I needed.", status: "complete" });
    await earlierCommandEnds();
    await goal.ended();
    expect(goal.requests).toHaveLength(5);
    expect(goal.requests[4]).toMatch(/earlier work is done[\s\S]*has reported/);
    await goal.release();
    await evaluationOver();
    await new Promise((r) => setTimeout(r, 200));
    await goal.idle();
    expect(goal.requests).toHaveLength(5);
    expect(await goal.record()).toMatchObject({ status: "complete", round: 2 });
  });

  it("a command a schedule's prompt started during the rest still reports after the user's stop", async () => {
    await goal.rest();
    const wait = "until [ -f earlier ]; do sleep 0.02; done; echo the refresh is done";
    goal.script.push(
      { reply: command(wait, { run_in_background: true }) },
      { reply: "Refreshing.", status: "resting" },
    );
    await goal.manager.startTask(goal.row.sessionId, [userText("Refresh the data.", "server")]);
    await goal.idle();
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });
    await goal.manager.stopGoal(goal.row.sessionId);
    const before = goal.requests.length;
    await goal.release();
    await waitFor(() => processes().filter((p) => p.running).length === 1, 20_000);
    await new Promise((r) => setTimeout(r, 200));
    expect(goal.requests).toHaveLength(before);
    await earlierCommandEnds();
    await waitFor(() => goal.requests.length === before + 1, 20_000);
    await goal.idle();
    expect(goal.requests.at(-1)).toContain("the refresh is done");
  });

  it.each([
    ["the request that fails", []],
    ["the one before it", [{ reply: command("sleep 0.2") }]],
  ])(
    "the evaluation that ends during %s still gets its result to the goal",
    async (_when, first) => {
      await goal.rest();
      const ends = async () => {
        await goal.release();
        const { sessionId } = goal.row;
        await waitFor(() => !goal.manager.listProcesses(sessionId).some((p) => p.running), 20_000);
      };
      const failing = [...first, { reply: { refuse: { message: "no credit left", status: 403 } } }];
      goal.script.push(
        ...failing.map((step, i) => (i === 0 ? { ...step, meanwhile: ends } : step)),
      );
      goal.script.push({ reply: "85%; done.", status: "complete" });
      await goal.say("How is it going?");
      await goal.ended();
      expect(goal.states.at(-1)).toMatchObject({ status: "complete", rounds: 2 });
      expect(goal.requests.at(-1)).toMatch(/How is it going\?[^]*accuracy 85%[^]*has reported/);
      expect(goal.requests.at(-1)).not.toContain("no report of it will come");
    },
  );

  it("a deadline that passes while an answer fails is met by the wrap-up", async () => {
    goal.script.push(
      { reply: command(EVALUATION, { run_in_background: true }) },
      { reply: "Waiting.", status: "resting" },
      {
        reply: { refuse: { message: "no credit left", status: 403 } },
        meanwhile: () => goal.pastDeadline(),
      },
      { reply: "The evaluation has not finished." },
    );
    await goal.start({ timeLimit: 3 });
    await waitFor(() => goal.states.at(-1)?.status === "resting" && !goal.busy, 20_000);
    await goal.say("How is it going?");
    await goal.ended();
    expect(goal.requests[3]).toContain("has reached its deadline");
    expect(goal.states.at(-1)).toMatchObject({ status: "time_limited", rounds: 2 });
  });

  it("an answer that failed and is sent again leaves its question as the one update, also with a compaction in it", async () => {
    await goal.close();
    goal = await GoalSession.open({ compactAfterTurns: 3 });
    await goal.rest();
    goal.script.push(
      { reply: { refuse: { message: "no credit left", status: 403 } } },
      { reply: command("cat log") },
      { reply: "Not yet." },
    );
    await goal.say("How is it going?");
    await goal.idle();
    await goal.manager.retryTask(goal.row.sessionId);
    await goal.idle();
    expect(goal.requests).toHaveLength(5);
    expect(goal.compactions).toBe(1);
    expect(goal.requests[4]).toContain(OBJECTIVE);
    expect(goal.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });
    expect((await goal.record()).updates).toEqual([
      { at: expect.any(String), text: "How is it going?" },
    ]);
  });

  it("a message that comes as the server goes down is there once it is back", async () => {
    await goal.rest();
    const sent = goal.say("How is it going?");
    await new Promise((r) => setTimeout(r, 30));
    await goal.restart();
    await sent;
    const before = goal.requests.length;
    await goal.say("Are you back?");
    await goal.idle();
    expect(goal.requests).toHaveLength(before + 1);
    expect(goal.requests.at(-1)).toMatch(/How is it going\?[^]*Are you back\?/);
  });

  it("a schedule's job that comes as the deadline has passed is done, and the goal wraps up behind it", async () => {
    await goal.rest();
    await goal.expire();
    goal.script.push(
      { reply: command("echo fresh > data") },
      { reply: "The data is fresh." },
      { reply: "The evaluation has not finished." },
    );
    await goal.manager.startTask(goal.row.sessionId, [userText("Refresh the data.", "server")]);
    await goal.ended();
    expect(await fs.readFile(path.join(goal.workspace, "data"), "utf8")).toBe("fresh\n");
    expect(goal.requests).toHaveLength(5);
    expect(goal.requests[3]).not.toContain("has reached its deadline");
    expect(goal.requests[4]).toContain("has reached its deadline");
    expect(goal.states.at(-1)).toMatchObject({ status: "time_limited", rounds: 2 });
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
    // Two messages of the goal's in the conversation: the first round's, and that it is over.
    const told = (text: string) => text.split("sent automatically by goal mode").length - 1;
    expect(told(goal.requests[2]!)).toBe(2);
    expect(goal.requests[2]).toContain("Its run was cut off.");

    await goal.say("are you there?");
    await goal.idle();
    expect(goal.requests).toHaveLength(4);
    expect(told(goal.requests[3]!)).toBe(2);
    expect(await goal.record()).toMatchObject({ status: "aborted", round: 1 });
  });

  it("a schedule's job whose own command reports into it stays apart from the goal", async () => {
    await goal.rest();
    goal.script.push(
      { reply: command("echo fetched", { run_in_background: true }) },
      { reply: command("sleep 0.5") },
      {
        reply: command("while [ ! -f imported ]; do sleep 0.02; done; echo 12 rows", {
          run_in_background: true,
        }),
      },
      { reply: "The import runs in the background." },
    );
    await goal.manager.startTask(goal.row.sessionId, [userText("Refresh the data.", "server")]);
    await waitFor(() => goal.requests.length === 6, 20_000);
    await goal.idle();
    expect(goal.requests[4]).toMatch(/\[background_task_done\][^]*fetched/);
    await goal.manager.stopGoal(goal.row.sessionId);
    await fs.writeFile(path.join(goal.workspace, "imported"), "");
    await waitFor(() => goal.requests.length === 7, 20_000);
    expect(goal.requests[6]).toContain("12 rows");
  });

  it.each(["failed", "was stopped"])(
    "a round that %s and is sent again is told that the goal is over",
    async (how) => {
      const failed = how === "failed";
      goal.script.push(
        { reply: command(EVALUATION, { run_in_background: true }) },
        {
          reply: failed
            ? { refuse: { message: "no credit left", status: 403 } }
            : command("sleep 30"),
        },
        { reply: "I check on the evaluation myself." },
      );
      await goal.start({ timeLimit: 3600 });
      await waitFor(() => goal.requests.length === 2, 20_000);
      if (!failed) await goal.manager.stopGoal(goal.row.sessionId);
      await goal.ended();
      await goal.manager.retryTask(goal.row.sessionId);
      await goal.idle();
      expect(goal.requests).toHaveLength(3);
      expect(goal.requests[2]).toMatch(
        /The persistent goal has ended as[^]*sent the unfinished turn above again: go on with it/,
      );
      expect(await goal.record()).toMatchObject({ status: failed ? "aborted" : "cancelled" });
    },
  );

  it("the answer to a blocked goal runs as an ordinary Task that is told so, and what it starts reports", async () => {
    goal.script.push(
      { reply: "May I evaluate candidate A again?", status: "blocked" },
      { reply: command(EVALUATION, { run_in_background: true }) },
      { reply: "Waiting.", status: "resting" },
      { reply: "Candidate A reaches 85%.", status: "complete" },
    );
    await goal.start();
    await goal.ended();
    await goal.say("Yes, please.");
    await goal.idle();
    expect(goal.requests).toHaveLength(3);
    expect(goal.requests[1]).toMatch(/Yes, please\.[\s\S]*has ended as\\n`blocked`/);

    await goal.release();
    await waitFor(() => goal.requests.length === 4, 20_000);
    await goal.idle();
    expect(goal.requests[3]).toContain("accuracy 85%, tokens 1200");
    expect(goal.requests[3]!.match(/has ended as/g)).toHaveLength(1);
    expect(await goal.record()).toMatchObject({ status: "blocked", round: 1 });
  });

  it.each([
    { replaced: "compacted", compactAfterTurns: 3 },
    { replaced: "handed over to another model", compactAfterTurns: undefined },
  ])(
    "the answer to a blocked goal whose context was $replaced meanwhile comes with what the goal was after",
    async ({ compactAfterTurns }) => {
      await goal.close();
      goal = await GoalSession.open({ compactAfterTurns });
      goal.script.push(
        { reply: command(EVALUATION) },
        { reply: command("sleep 30", { run_in_background: true }) },
        { reply: "May I use the GPU?", status: "blocked" },
        { reply: "On it." },
      );
      await goal.startAndSay([CONSTRAINT]);
      await goal.ended();
      if (!compactAfterTurns) await goal.switchModel();
      expect(goal.compactions).toBe(compactAfterTurns ? 1 : 0);
      await goal.say("Yes.");
      await goal.idle();
      expect(goal.requests).toHaveLength(4);
      const answer = goal.requests[3]!;
      expect(answer).toContain("The persistent goal has ended as");
      expect(answer).toContain(OBJECTIVE);
      expect(answer).toContain(`1. ${CONSTRAINT}`);
      expect(answer).toMatch(/Still running:\\n- command proc-\w+: sleep 30/);
    },
  );

  it("a model that takes over after a word to go on failed as well is given the goal", async () => {
    const reply = { refuse: { message: "no credit left", status: 403 } };
    goal.script.push({ reply: command(EVALUATION) }, { reply }, { reply }, { reply: "On it." });
    await goal.startAndSay([CONSTRAINT]);
    await goal.ended();
    await goal.say("Go on, please.");
    await goal.idle();
    await goal.switchModel();
    await goal.say("Go on.");
    await goal.idle();
    expect(goal.requests).toHaveLength(4);
    expect(goal.requests[2]).toContain("The persistent goal has ended as");
    expect(goal.requests[3]).toMatch(
      /Go on, please\.[^]*Go on\.[^]*The persistent goal has ended as/,
    );
    expect(goal.requests[3]).toContain(OBJECTIVE);
    expect(goal.requests[3]).toContain(`1. ${CONSTRAINT}`);
  });

  it("a rest whose context the user compacts by hand still wraps up with everything", async () => {
    await goal.rest(command("sleep 30", { run_in_background: true }));
    goal.script.push({ reply: "Noted." }, { reply: "The evaluation has not finished." });
    await goal.say(CONSTRAINT);
    await goal.idle();
    await goal.manager.startCompact(goal.row.sessionId);
    await goal.idle();
    await goal.expire();
    await goal.say("How is it going?");
    await goal.ended();
    expect(goal.compactions).toBe(1);
    expect(goal.requests).toHaveLength(4);
    const last = goal.requests[3]!;
    expect(last).toContain("reached its deadline");
    expect(last).toContain(OBJECTIVE);
    expect(last).toContain(`1. ${CONSTRAINT}`);
    expect(last).toMatch(/Still running:\\n- command proc-\w+: sleep 30/);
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

  it("a question of an earlier subagent's outlasts the goal's deadline, and its command runs when allowed", async () => {
    const migrated = () => fs.readFile(path.join(goal.workspace, "migrated"), "utf8");
    const pending = () => goal.manager.pendingApprovals(goal.row.sessionId);
    const allow = async () => {
      await waitFor(() => pending().length === 1, 20_000);
      const { tool_call_id } = pending()[0]!.toolCall.payload;
      expect(goal.manager.decideApproval(goal.row.sessionId, tool_call_id, "allow")).toBe(true);
    };
    goal.sessions.updateApprovalMode(goal.row.sessionId, "read-only");
    goal.reviewer.push(command("echo done > migrated"));
    goal.script.push(
      { reply: review },
      { reply: "It runs in the background." },
      { reply: call("read_file", { file_path: "." }), meanwhile: () => goal.pastDeadline() },
      { reply: "Out of time." },
    );
    await goal.say("Migrate the data.");
    await allow();
    await goal.idle();
    await waitFor(() => pending().length === 1, 20_000);
    await goal.start({ timeLimit: 1 });
    await goal.ended();
    expect(goal.states.at(-1)).toMatchObject({ status: "time_limited" });
    expect(pending()).toHaveLength(1);
    await allow();
    await vi.waitFor(async () => expect(await migrated()).toBe("done\n"), 20_000);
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
