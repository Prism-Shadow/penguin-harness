import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, SLOW, TASK, onStage, prop, stage, total } from "./play";
import { RUNS, standard } from "./program";
import { factual, lessonMeta, skillLesson, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

describe("the main Agent's part in a run", () => {
  it("is to speak once for every new score, with whatever else has happened by then", () => {
    const chat = stage.session();
    const told: string[] = [];
    chat.words = (input) => {
      const news = /^Tell the user[^\n]*\n(.*)$/m.exec(input)?.[1];
      if (news) told.push(news);
      return news ?? "";
    };
    chat.evolve(TASK, { ...BETTER, first: 4, rounds: [4, 12] });
    expect(told).toEqual([
      expect.stringMatching(/^The first result scored 50 of 100(?!.*Round)/),
      expect.stringContaining("Round 1 brought no gain"),
      expect.stringContaining("Round 2: 50 → 83 points."),
    ]);
  });

  const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
  const facts: Script = {
    ...BETTER,
    key: [found, found],
    checkKey: [found, found],
    concludes: () => "60",
  };
  /**
   * The start, the first result, its score, the rounds, the better result, what became of the
   * version. A first round that is a gain is told as the better result. Once more it is only to
   * start whoever judges the tries at the other task: more than eight at once have no room.
   */
  it.each<[string, number, Script, object?]>([
    ["is judged", 1, BETTER],
    ["has a key conclusion", 1, facts, { context: "", criteria: factual }],
    [
      "has a key conclusion and its first gain refused",
      2,
      { ...facts, rounds: [12, 14], confirms: [0, -10, 0, 0] },
      { context: "", criteria: factual },
    ],
    ["has no second of its kind", 1, { ...BETTER, alone: true }],
    ["needs three rounds", 3, { ...BETTER, first: 4, rounds: [4, 4, 12] }],
    ["has its first gain refused", 2, { ...BETTER, rounds: [12, 14], confirms: [0, -10, 0, 0] }],
  ])("is called for no more than its messages when a task %s", (_, rounds, script, setup) => {
    const chat = stage.session();
    const report = chat.evolve(TASK, script, setup);
    expect(prop(report, "outcome")).toBe("improved");
    expect(total(report)).toHaveLength(rounds + 1);
    const messages = rounds === 1 ? 5 : 5 + rounds;
    expect(chat.said).toHaveLength(messages);
    expect(chat.asked).toBeLessThanOrEqual(messages);
  });

  it("is not needed to pass a job on: whoever waits for it hears of it by himself", async () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const { asked } = chat;
    const workers = [...chat.working.values()];
    const waits = workers.find((w) => w.waits)!.waits!;
    const heard = new Promise<string>((done) => {
      const waiting = spawn(waits);
      let out = "";
      waiting.stdout.on("data", (text) => (out += text));
      waiting.on("close", () => done(out));
    });
    const base = workers.find((w) => !w.waits)!;
    stage.perform(base.dir, BETTER);
    chat.childSays(base.dir, stage.answer);
    chat.childEnds(base.session);
    const brief = /written here: (.*)/.exec(await heard)![1]!;
    expect(fs.readFileSync(brief, "utf8")).toContain(TASK);
    expect(chat.asked).toBe(asked);
  });

  it("begins with telling the user how long it may take and that he can go on talking or stop it", () => {
    const chat = stage.session();
    chat.send(TASK);
    expect(chat.begin()).toMatch(/more than half an hour\. You can keep talking, or stop it/);
  });

  it.each([
    [TASK, "Do the task"],
    ["顾客退三件商品，一共退多少钱？", "完成任务"],
  ])("is to start subagents the user can tell apart, in his language: %s", (task, name) => {
    const chat = stage.session();
    chat.evolve(task, BETTER);
    expect(chat.started[0]).toBe(name);
  });

  it("gives whoever does the task the user's own words for a message, as with the mode off", () => {
    const chat = stage.session();
    chat.evolve(TASK, BETTER);
    expect(chat.briefed[0]!.startsWith(TASK)).toBe(true);
  });

  it("has him read very long words in their file, so that nobody copies them", () => {
    const task = `${TASK}\n${"One more line of the order. ".repeat(200)}`;
    const chat = stage.session();
    chat.evolve(task, BETTER);
    expect(chat.briefed[0]!.length).toBeLessThan(400);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("does the task over when the main Agent gave him other words than the user's", () => {
    const chat = stage.session();
    let changed = 0;
    chat.retells = (prompt) =>
      prompt.startsWith(TASK) && changed++ === 0
        ? prompt.replace(TASK, "Work out a refund.")
        : prompt;
    chat.evolve(TASK, BETTER);
    const tries = chat.current().jobs.filter((j: { step: string }) => j.step === "base");
    expect(tries.map((j: { state: string }) => j.state)).toEqual(["void", "done"]);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("names each subagent for the user by its part, but does not tell a judge which result is new", () => {
    const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
    const chat = stage.session();
    chat.evolve(
      TASK,
      { ...BETTER, rounds: [8, 12], key: [found, found], concludes: () => "60" },
      { context: "", criteria: factual },
    );
    expect(chat.started).toEqual(
      expect.arrayContaining([
        "Score the first answer",
        "Round 2: improve the answer",
        "Round 2: score the answer",
        "Confirm the gain",
        "Try a task the new way",
      ]),
    );
    const judges = chat.briefed.filter((_, i) => /score|gain|new way/i.test(chat.started[i]!));
    expect(judges.join()).not.toMatch(/Round|Confirm|new way/);
  });

  it("is to answer another message at once; that starts no second run and does not hold up the first", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const first = chat.current().run;
    const context = chat.send("What is the capital of France?");
    expect(context).toContain("answer the message now");
    expect(context).not.toContain(" begin ");
    chat.endTurn("Paris.");
    expect(chat.said.at(-1)).toBe("Paris.");
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ run: first, outcome: "improved" });
  });

  it("is nothing for a message that is no task", () => {
    const chat = stage.session();
    chat.send("Thanks!");
    expect(chat.endTurn("You are welcome.")).toBeNull();
    expect(fs.existsSync(path.join(chat.scratchpad, "EVOLVE.json"))).toBe(false);
  });

  it("goes on when the harness has forgotten what it was keeping back", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(
      () => chat.event !== null,
      BETTER,
      () => chat.restartHarness(),
    );
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("lets those who only wait go home before its last message, which stops nobody but who is at work", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => Boolean(chat.current().cases[0].first), BETTER);
    const waiting = chat.reallyWait();
    expect(waiting.length).toBeGreaterThan(0);
    chat.sendPlain("Enough now");
    chat.heard = "";
    chat.run("stop");
    chat.endTurn("Stopped.");
    const busy = chat
      .current()
      .crew.filter((w: { over?: boolean }) => !w.over)
      .map((w: { subagent: string }) => w.subagent);
    for (const id of waiting) expect(chat.heard).not.toMatch(new RegExp(`${id}\\b`));
    for (const id of busy) expect(chat.heard).toMatch(new RegExp(`${id}\\b`));
  });

  it("has others started for those who waited when the server went down", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.loseThoseWhoWait();
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("shows nothing of a turn that only starts subagents, however much the model likes to talk", () => {
    const talk = "More checks are running; I'll report back.";
    const chat = stage.session();
    const { words } = chat;
    chat.words = (input) => words(input) || talk;
    const report = chat.evolve(TASK, { ...RUNS, alone: false }, standard);
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.heard).toContain("Write nothing to the user");
    expect(chat.said).not.toContain(talk);
  });

  it("starts subagents one by one if it must", () => {
    const chat = stage.session();
    chat.slow = true;
    expect(prop(chat.evolve(TASK, BETTER), "outcome")).toBe("improved");
  });

  it("is asked for again when it did not start the subagents, and then given up", () => {
    const chat = stage.session();
    chat.deaf = true;
    chat.send(TASK);
    chat.start();
    expect(chat.event).toMatchObject({ status: "stopped" });
    expect(chat.current().reason).toContain("could not be started");
    expect(chat.asked).toBeLessThan(6);
  });
});

describe("the figures of the report", () => {
  const evolve = (retell: (text: string, nth: number) => string) => {
    const chat = stage.session();
    let nth = 0;
    const words = chat.words;
    chat.words = (input) => {
      const said = words(input);
      return said.includes("<Evolution") || input.includes("in your last message")
        ? retell(said || (/<Evolution[^]*?\n\/>/.exec(input)?.[0] ?? input), ++nth)
        : said;
    };
    chat.evolve(TASK, BETTER);
    return { chat, nth };
  };

  it("are right when the main Agent passes them on in other words around them", () => {
    const { chat, nth } = evolve((text) => `Here it is!\n\n${text}\n\nAnything else?`);
    expect(nth).toBe(2);
    expect(chat.current().handover.check).toBe("right");
    expect(chat.current().report_check).toBe("right");
  });

  it("are not asked for again because of a word that came out differently", () => {
    const { chat, nth } = evolve((text) =>
      text.replace("worked out step by step", "calculated step by step"),
    );
    expect(nth).toBe(2);
    expect(chat.current().handover.check).toBe("right");
  });

  it("are asked for once more when it changed one, and the run is over with the right ones", () => {
    const { chat, nth } = evolve((text, n) =>
      n === 1 ? text.replace("[67,83]", "[67,99]") : text,
    );
    expect(nth).toBe(3);
    expect(chat.said.at(-2)).toContain("[67,83]");
    expect(chat.current().handover.check).toBe("corrected");
  });

  it("are asked for only once; what is still wrong then stands in the run's record", () => {
    const { chat, nth } = evolve((text) =>
      text.replace("[67,83]", "[67,99]").replace('"to":5', '"to":6'),
    );
    expect(nth).toBe(4);
    expect(chat.current().handover.check).toBe("wrong");
    expect(chat.current().report_check).toBe("wrong");
  });
});

describe("what weaker models get wrong", () => {
  it("is mended where it is only the form: a fence, a comma, a line break or quotes in a string", () => {
    const report = stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "lesson") return;
        const { meta, text } = skillLesson();
        const json = JSON.stringify(JSON.parse(lessonMeta(dir, meta)), null, 2)
          .replace("Work out dates with a command.", 'Work out "due" dates\nwith a command.')
          .replace(/\n\}$/, ",\n}");
        fs.writeFileSync(path.join(dir, "lesson.json"), `\`\`\`json\n${json}\n\`\`\`\n`);
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        expect(stage.check(dir).text).toContain("OK");
        return true;
      },
    });
    expect(prop(report, "lesson").summary).toBe('Work out "due" dates\nwith a command.');
  });
});
