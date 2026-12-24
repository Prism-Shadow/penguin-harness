import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, SKILL, SLOW, TASK, above, elsewhere, onStage, sends, stage } from "./play";
import { type Chat, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

describe("stopping", () => {
  /** The first round is a gain, but too small a one to stop at. */
  const HELPED: Script = { ...BETTER, rounds: [9, 12] };
  /** A run up to the point where the first round is under way. */
  const midway = (script = BETTER) => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.current().phase === "optimize", script);
    return chat;
  };

  it("the turn that works on the run ends the run, and the Agent is as before", () => {
    const before = stage.bytes();
    const chat = midway(HELPED);
    const again = () => chat.started.filter((title) => title === "Confirm the gain").length > 2;
    chat.onStart = () => void (chat.cut ||= again());
    chat.until(() => chat.current().status !== "running", HELPED);
    expect(chat.current().status).toBe("stopped");
    expect(stage.bytes()).toEqual(before);
    // He has cut the turn off; the better result there is comes with the next one.
    chat.sendPlain("What happened?");
    chat.endTurn("Let me see.");
    expect(chat.said.at(-1)).toContain("best result so far");
    expect(chat.event).toMatchObject({ status: "stopped" });
    // The Agent is free for the next one.
    stage.session("s2").evolve(TASK, BETTER);
    expect(stage.version()).toBe(5);
  });

  it("the answer to something else leaves the run going", () => {
    const chat = midway();
    chat.send("Tell me a long story");
    chat.endTurn("Once upon", "abort");
    expect(chat.current().status).toBe("running");
  });

  it("one of its subagents ends the run instead of starting the subagent again", () => {
    const chat = midway();
    chat.stopByHand([...chat.working.keys()].slice(0, 1));
    expect(chat.current().status).toBe("stopped");
    expect(chat.event).toMatchObject({ status: "stopped" });
  });

  type Run = Record<string, any>;
  const STAGES: [string, (run: Run) => boolean, RegExp, Script?][] = [
    ["before there is a result", () => true, /^You stopped the run before there was a result/],
    [
      "while the first result is scored",
      (r) => r.told.includes("result"),
      /the first result stands/,
    ],
    ["during the first round", (r) => r.phase === "optimize", /the first result stands/],
    [
      "while the score of the first round is still missing",
      (r) =>
        r.jobs.some(
          (j: Run) => j.step === "round-1" && fs.existsSync(path.join(j.dir, "passed.json")),
        ),
      /the first result stands/,
    ],
    [
      "while the first gain is being confirmed",
      (r) => r.cases[0].asking,
      /the first result stands/,
    ],
    [
      "while it goes on from a gain too small to stop at",
      (r) => r.cases[0].rounds?.length > 1,
      /quality 9 improved[^]*best result so far \(71 points, the first one had 67; the gain is not confirmed\)/,
      HELPED,
    ],
    ["while the lesson is being tried", (r) => r.handover?.shown, /^You stopped the run; you keep/],
  ];
  it.each(
    STAGES.flatMap(([when, is, says, script = BETTER]) => [
      [when, "one", is, says, script] as const,
      [when, "all", is, says, script] as const,
    ]),
  )(
    "%s, %s of its subagents by hand hands over the best result so far, and the user can go on",
    (_, many, is, says, script) => {
      const before = stage.bytes();
      const chat = stage.session();
      chat.send(TASK);
      chat.start();
      chat.until(() => is(chat.current()), script);
      const ids = [...chat.working.keys()];
      chat.stopByHand(many === "one" ? ids.slice(-1) : ids);
      const { status, outcome } = chat.current();
      expect([status, outcome]).toEqual(
        says.source.includes("keep") ? ["done", "rolled_back"] : ["stopped", undefined],
      );
      expect(chat.said.at(-1)).toMatch(says);
      expect(stage.bytes()).toEqual(before);
      const told = chat.said.length;
      // What still ends by itself is no news any more.
      chat.play(BETTER);
      expect(chat.said).toHaveLength(told);

      chat.send(sends(chat.said.at(-1)!, "Keep improving"));
      chat.goOn();
      chat.play(BETTER);
      expect(chat.event).toMatchObject({ outcome: "improved" });
      expect(chat.said.filter((text) => text.includes('phase="verify"'))).toHaveLength(1);
      expect(stage.version()).toBe(5);
    },
  );

  it("leaves nothing to say about the subagents that still end", () => {
    const chat = midway();
    chat.send("Stop the evolution");
    expect(chat.run("stop")).toMatch(/one short sentence/);
    chat.endTurn("I have stopped it.");
    const told = chat.said.length;
    expect(chat.said.slice(-2)[0]).toBe("I have stopped it.");
    chat.play(BETTER);
    expect(chat.said).toHaveLength(told);
  });

  it.each([
    ["on", (chat: Chat) => chat.send("That is enough, no more of this")],
    ["off", (chat: Chat) => chat.sendPlain("That is enough, no more of this")],
  ])("on the user's word ends the run, with the mode %s", (_, send) => {
    const chat = midway();
    expect(send(chat)).toMatch(/`\S+\/evolve\/evolve stop`/);
    chat.run("stop");
    expect(chat.current().status).toBe("stopped");
  });

  it("by a main Agent that stops the subagents itself hands over the best result, and starts nobody again", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.current().cases[0].rounds?.length > 1, HELPED);
    const started = chat.started.length;
    chat.sendPlain("That is enough, no more of this");
    chat.stopAll();
    chat.endTurn("Stopped.");
    expect(chat.said.at(-1)).toMatch(/quality 9 improved[^]*best result so far/);
    expect(chat.started).toHaveLength(started);
    expect(chat.event).toMatchObject({ status: "stopped" });
  });
});

describe("the limit of a run", () => {
  /** A run whose first gain is refused, with so many Tokens to use; how many rounds it had. */
  const rounds = (tokens: number) =>
    elsewhere((chat) => {
      chat.send(TASK);
      chat.start();
      const file = path.join(chat.scratchpad, "EVOLVE.json");
      const run = JSON.parse(fs.readFileSync(file, "utf8"));
      fs.writeFileSync(file, JSON.stringify({ ...run, limit: { minutes: 600, tokens } }));
      chat.play({ ...BETTER, rounds: [12, 14], confirms: [0, -10, 0, 0] });
      return chat.current().cases[0].rounds.length;
    });

  it("leaves room for the lesson and its trial: a further round begins only if all of it still fits", () => {
    // As a rule a round takes 330,000 of them, and the lesson with its trial 290,000.
    expect(rounds(700_000)).toBe(2);
    expect(rounds(500_000)).toBe(1);
  });
});

describe("a crash", () => {
  it("while an accepted lesson is being written is put back at the next start", () => {
    stage.session().evolve(TASK, BETTER);
    const [record] = stage.records();
    // As if the process had died after the Skill and before the version.
    const file = path.join(stage.snapshots, `evolve-${record!.run}.json`);
    fs.writeFileSync(file, JSON.stringify({ ...record, state: "applying" }));
    stage.write("system_config.yaml", "name: tester\nversion: 4\n");

    const chat = stage.session("s2");
    chat.send("Another task");
    chat.begin();
    expect(stage.read("skills/refund-dates/SKILL.md")).toBeNull();
    expect(stage.version()).toBe(4);
  });

  it("after a lesson was accepted does not accept it a second time", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    let last = "";
    chat.until(
      () => stage.version() !== 4,
      BETTER,
      () => (last = JSON.stringify(chat.current())),
    );
    // The Agent has the new version; the run's own state was lost before it said so.
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), last);
    fs.writeFileSync(
      path.join(stage.agentDir, "evolve.lock"),
      JSON.stringify({ run: JSON.parse(last).run }),
    );
    chat.send("Is it done?");
    chat.endTurn("Let me see.");
    chat.play(BETTER);
    expect(chat.said.at(-1)).toContain('outcome="improved"');
    expect(stage.version()).toBe(5);
    expect(stage.records()).toHaveLength(1);
  });
});

describe("the Agent belongs to one run at a time", () => {
  it("a second conversation is told so and changes nothing", () => {
    const first = stage.session("s1");
    first.send(TASK);
    first.start();
    const second = stage.session("s2");
    second.send("Another task");
    const printed = second.begin();
    expect(printed).toContain("another conversation is evolving this Agent");
    expect(second.working.size).toBe(0);
    first.play(BETTER);
    expect(stage.version()).toBe(5);
  });

  it("a Skill of the same name that appeared during the run is not overwritten", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: (job) => {
        // While the lesson is being tried out on the other task.
        if (job.kind === "judge" && job.task > 0)
          stage.write("skills/refund-dates/SKILL.md", "written by the user");
      },
    });
    expect(stage.read("skills/refund-dates/SKILL.md")).toBe("written by the user");
    expect(stage.version()).toBe(4);
    expect(above(chat.said.at(-1)!)).toContain(
      "files were changed during the run and not overwritten",
    );
  });

  // Root may write anywhere, so there is nothing to refuse.
  it.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
    "an Agent State that cannot be written is said before any work starts",
    () => {
      fs.chmodSync(stage.state, 0o555);
      const chat = stage.session();
      chat.send(TASK);
      const printed = chat.begin();
      expect(printed).toContain("cannot be written");
      expect(chat.working.size).toBe(0);
    },
  );
});
