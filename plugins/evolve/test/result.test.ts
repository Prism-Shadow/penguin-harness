import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  BETTER,
  SKILL,
  SLOW,
  TASK,
  above,
  buttons,
  details,
  onStage,
  prop,
  stage,
  total,
} from "./play";
import { factual, skillLesson, type Chat, type Script } from "./stage";

vi.setConfig(SLOW);
onStage({ scored: true });

describe("a task whose result can be made better", () => {
  it("ends in the better result, a Skill that says how, and a version more", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);

    expect(report).toContain("The answer, quality 12 improved.");
    expect(report).toContain("Your result went from 67 to 83 of 100 points");
    expect(prop(report, "better")).toEqual([
      { what: "The sum", before: "missing", after: "worked out step by step" },
    ]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(prop(report, "agent")).toEqual({ from: 4, to: 5 });
    expect(total(report)).toEqual([67, 83]);
    expect(stage.version()).toBe(5);
    expect(stage.read(SKILL)).toContain("name: refund-dates");
    expect(stage.read("AGENTS.md")).toBe("# Notes\n");
    expect(fs.readdirSync(stage.snapshots)).toContain("v4.tar.gz");
    expect(chat.event).toMatchObject({ outcome: "improved", from: 4, to: 5 });
  });

  it("leaves the report beside the snapshot, and the task the lesson was tried on", () => {
    stage.session().evolve(TASK, BETTER);
    const [record] = stage.records();
    expect(record).toMatchObject({
      outcome: "improved",
      agent: { from: 4, to: 5 },
      exam: { title: "Another refund 1" },
      evolution: { outcome: "improved" },
    });
    expect(record!.report).toContain("<Evolution");
    expect(record!.tokens.subagents.requests).toBeGreaterThan(0);
  });

  it("changes nothing in the Agent before the lesson has been tried", () => {
    const chat = stage.session();
    const before = stage.bytes();
    chat.send(TASK);
    chat.start();
    chat.until(
      () => chat.current().status !== "running",
      BETTER,
      () => expect(stage.bytes()).toEqual(before),
    );
    expect(stage.version()).toBe(5);
  });

  it("goes on from the best result so far and shows every round, also one that brought nothing", () => {
    const from: string[] = [];
    const report = stage.session().evolve(TASK, {
      first: 4,
      rounds: [5, 3, 12],
      act: ({ kind, dir }) => {
        if (kind === "optimize") from.push(fs.readFileSync(path.join(dir, "answer.md"), "utf8"));
      },
    });
    expect(from.map((text) => /quality \d+/.exec(text)![0])).toEqual([
      "quality 4",
      "quality 5",
      "quality 5",
    ]);
    expect(total(report)).toEqual([50, 54.3, 40, 83]);
    expect(prop(report, "versions")).toEqual(["First try", "Round 1", "Round 2", "Round 3"]);
    expect(prop(report, "rejected")).toEqual([
      { version: "Round 2", reason: "Scored 40, against 54.3 before it" },
    ]);
  });

  it("is looked at by two fresh judges as soon as the first round is there, and by nobody before them", () => {
    const refused: string[] = [];
    const chat = stage.session();
    chat.evolve(TASK, {
      ...BETTER,
      rounds: [12, 14],
      confirms: [0, -10, 0, 0],
      act: ({ kind, dir }) => {
        if (kind === "optimize")
          refused.push(fs.readFileSync(path.join(dir, "answer.md"), "utf8").split("\n")[0]!);
      },
    });
    const steps = chat.current().jobs.map((j: { step: string }) => j.step);
    expect(steps).toEqual(expect.arrayContaining(["confirm-1-1", "confirm-1-2", "score-2-1"]));
    expect(steps).not.toContain("score-1-1");
    // One of the two saw less in it than in the first result, and on average it was worse.
    expect(refused[1]).toMatch(/quality 8/);
    expect(chat.current().cases[0].rounds[0]).toMatchObject({ helped: false, refuted: true });
  });

  it("has a gain found by both that was too small to stop at confirmed when nothing better comes", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...BETTER, rounds: [9, 4] });
    expect(prop(report, "outcome")).toBe("improved");
    expect(prop(report, "best")).toBe("Round 1");
    expect(report).toContain("Your result went from 67 to 71");
    // They have answered already and are not asked a second time.
    const { confirmations } = stage.records().at(-1)!;
    expect(confirmations.map((c: any) => [c.step, c.passed])).toEqual([["round-1", true]]);
  });

  it("is worked on in another way after every round that brought nothing", () => {
    const ways: string[] = [];
    stage.session().evolve(TASK, {
      first: 4,
      rounds: [4, 4, 4, 12],
      act: ({ kind, brief }) => {
        if (kind === "optimize") ways.push(/^4\. (.*)$/m.exec(brief)![1]!);
      },
    });
    expect(ways).toHaveLength(4);
    expect(new Set(ways).size).toBe(4);
  });

  it("does not count as better until two fresh judges say so; one of them is not enough", () => {
    const report = stage.session().evolve(TASK, { ...BETTER, confirms: [0, -6] });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(prop(report, "rejected")[0].reason).toBe("Two fresh judges did not both find it better");
    expect(report).toContain("two fresh judges did not both find it better");
    expect(stage.version()).toBe(4);
  });

  it("gives the reason against a round in the figures its chart has, whoever scored the round first", () => {
    // The two who confirm the gain see more in every improved result than the round's own judge.
    const report = stage
      .session()
      .evolve(TASK, { ...BETTER, rounds: [12, 9, 14], confirms: [2, -4, 2, 2] });
    expect(prop(report, "versions")).toEqual(["First try", "Round 1", "Round 2", "Round 3"]);
    const [, first, second] = total(report);
    const { reason } = prop(report, "rejected").find((r: any) => r.version === "Round 2");
    expect(reason).toBe(`Scored ${second}, against ${first} before it`);
  });

  it("gives a round as good as a perfect one that was refused two judges of its own", () => {
    const report = stage.session().evolve(TASK, {
      ...BETTER,
      rounds: [16, 16],
      files: (_, nth) => ({ "note.txt": `written ${nth}` }),
      confirms: [0, -10, 0, 0],
    });
    expect(prop(report, "outcome")).toBe("improved");
    expect(prop(report, "versions")).toEqual(["First try", "Round 1", "Round 2"]);
  });

  it("may be asked for three times in a run, and every answer stands in the report and the record", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, {
      ...BETTER,
      rounds: [16],
      files: (_, nth) => ({ "note.txt": `written ${nth}` }),
      confirms: [0, -10],
    });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(prop(report, "rejected")).toHaveLength(3);
    expect(report).toMatch(
      /looked into a gain 3 times in this run[^:]*: Round 1 was not confirmed \(\d[^]*Round 3 was not confirmed/,
    );
    const { confirmations } = stage.records().at(-1)!;
    expect(confirmations.map((c: any) => [c.step, c.passed])).toEqual([
      ["round-1", false],
      ["round-2", false],
      ["round-3", false],
    ]);
  });

  it("is not asked for again for a result that was refused, even when it is handed in anew", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...BETTER, rounds: [16], confirms: [0, -10, 0, 0] });
    expect(chat.heard).toContain("still the one the fresh judges did not confirm");
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(report).toContain("looked into a gain 1 time in this run");
  });

  it("writes a habit to the end of AGENTS.md and leaves what was there alone", () => {
    const { meta } = skillLesson();
    stage.session().evolve(TASK, {
      ...BETTER,
      lesson: {
        meta: { ...meta, kind: "agents_md", summary: "Check figures with a command." },
        text: "Before you answer, work out every figure again with a command.",
      },
    });
    const text = stage.read("AGENTS.md")!;
    expect(text.startsWith("# Notes\n")).toBe(true);
    expect(text).toContain("work out every figure again");
  });

  it("puts the better result's files in the Workspace, but not over a file the user has changed", () => {
    const chat = stage.session();
    fs.writeFileSync(path.join(stage.workspace, "mine.txt"), "old");
    chat.send(TASK);
    chat.start();
    fs.writeFileSync(path.join(stage.workspace, "mine.txt"), "the user's edit");
    fs.utimesSync(path.join(stage.workspace, "mine.txt"), new Date(), new Date(Date.now() + 5000));
    chat.play({ ...BETTER, files: (kind) => ({ "mine.txt": "theirs", "out/new.txt": kind }) });
    expect(fs.readFileSync(path.join(stage.workspace, "out/new.txt"), "utf8")).toBe("optimize");
    expect(fs.readFileSync(path.join(stage.workspace, "mine.txt"), "utf8")).toBe("the user's edit");
    const report = chat.report();
    expect(report).toContain("Not overwritten, because you changed them meanwhile: mine");
    // The card draws what follows its block without a break as its own.
    expect(report.indexOf("Not overwritten")).toBeLessThan(report.indexOf("<Evolution"));
  });
});

describe("the better result", () => {
  const LINES = /quality 12 improved[^]*went from 67 to 83 of 100 points/;
  /** A run up to the message with the better result; its last message. */
  const upToHandover = (chat: Chat, script = BETTER) => {
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.said.some((text) => text.includes('phase="verify"')), script);
    return chat.said.at(-1)!;
  };

  it("is the user's as soon as its gain is confirmed, while the lesson is still being tried", () => {
    const chat = stage.session();
    const message = upToHandover(chat, { ...BETTER, files: (kind) => ({ "note.txt": kind }) });
    expect(message).toMatch(LINES);
    expect(prop(message, "scores")).toBeDefined();
    expect(prop(message, "better")).toHaveLength(1);
    expect(prop(message, "agent")).toEqual({ from: 4, to: 4 });
    expect(prop(message, "outcome")).toBeUndefined();
    expect(buttons(message)).toEqual([]);
    expect(fs.readFileSync(path.join(stage.workspace, "note.txt"), "utf8")).toBe("optimize");
    expect(chat.current().status).toBe("running");
    expect(chat.current().check).toBeUndefined();
  });

  it("is followed by one message on the version, which does not say it all again", () => {
    const chat = stage.session();
    upToHandover(chat);
    const before = chat.said.length;
    chat.play(BETTER);
    expect(chat.said).toHaveLength(before + 1);
    const last = chat.said.at(-1)!;
    // The version and the check are in the card, so the sentence above it leaves them out.
    expect(above(last)).toMatch(/^New conversations use the new version from now on[^\n]*$/);
    expect(prop(last, "agent")).toEqual({ from: 4, to: 5 });
    expect(last).not.toMatch(/quality 12|scores=|better=/);
    expect(prop(last, "check")).toMatchObject({ from: 67, to: 83 });
    expect(prop(last, "lesson").name).toBe("refund-dates");
    expect(buttons(last)).toEqual(["Add to the standard", "Undo this upgrade"]);
  });

  it("stays as the user has changed it when the run ends later", () => {
    const chat = stage.session();
    const script = { ...BETTER, files: () => ({ "note.txt": "theirs" }) };
    upToHandover(chat, script);
    fs.writeFileSync(path.join(stage.workspace, "note.txt"), "his own");
    chat.play(script);
    expect(fs.readFileSync(path.join(stage.workspace, "note.txt"), "utf8")).toBe("his own");
    expect(chat.report()).not.toContain("Not overwritten");
  });

  it("does not get lost when the user writes in between or the server goes down", () => {
    const chat = stage.session();
    upToHandover(chat);
    chat.loseAll();
    chat.send("Thanks! What is the capital of France?");
    chat.endTurn("Paris.");
    chat.play(BETTER);
    expect(chat.said.filter((text) => text.includes('phase="verify"'))).toHaveLength(1);
    expect(prop(chat.report(), "outcome")).toBe("improved");
  });

  it.each([
    ["shown again when the model was out of reach", 1, 2],
    ["in the last message when it never got through", 9, 1],
  ])("is %s", (_, silent, messages) => {
    const chat = stage.session();
    let left = silent;
    const words = chat.words;
    chat.words = (input) => (input.includes('phase="verify"') && left-- > 0 ? "" : words(input));
    expect(chat.evolve(TASK, BETTER)).toMatch(LINES);
    expect(chat.said.filter((text) => text.includes("<Evolution"))).toHaveLength(messages);
  });

  it("is not written a second time when the message broke off before the card: only the rest is", () => {
    const chat = stage.session();
    let broke = false;
    const words = chat.words;
    chat.words = (input) => {
      const text = words(input);
      if (broke || !text.includes('phase="verify"')) return text;
      broke = true;
      return text.slice(0, text.indexOf("<Evolution"));
    };
    chat.evolve(TASK, BETTER);
    const [before, card] = chat.said.slice(-3);
    expect(before).toMatch(/quality 12 improved[^]*Your result went from 67 to 83/);
    expect(card).toMatch(/^<Evolution/);
    expect(chat.said.join("\n").match(/quality 12 improved/g)).toHaveLength(1);
    expect(chat.current().handover).toMatchObject({ shown: true, check: "right" });
  });

  it.each([
    ["stops the run", /^You stopped the run;/],
    ["loses the trial of its lesson", /^What worked here could not be tried to the end/],
  ])("is kept when the user %s after the gain", (what, why) => {
    const before = stage.bytes();
    const chat = stage.session();
    if (what === "stops the run") {
      upToHandover(chat);
      chat.send("Stop the evolution");
      expect(chat.run("stop")).toContain("comes with the next message");
      chat.endTurn("");
    } else chat.evolve(TASK, { ...BETTER, act: ({ kind, lesson }) => kind === "work" && !!lesson });
    const report = chat.report();
    expect(report).toMatch(LINES);
    expect(above(chat.said.at(-1)!)).toMatch(/^[^\n]*[Yy]ou keep the better result above\.$/);
    expect(above(chat.said.at(-1)!)).toMatch(why);
    expect(prop(report, "agent")).toEqual({ from: 4, to: 4 });
    expect(chat.event).toMatchObject({ outcome: "rolled_back" });
    expect(stage.bytes()).toEqual(before);
  });
});

describe("the scores told on the way", () => {
  const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
  const facts: Script = {
    ...BETTER,
    key: [found, found],
    checkKey: [found, found],
    concludes: () => "60",
  };
  /**
   * The start, the first result, its score, the rounds, the better result, what became of the
   * version. A first round that is a gain is told as the better result.
   */
  it.each<[string, number, Script, object?]>([
    ["is judged", 1, BETTER],
    [
      "has a key conclusion and its first gain refused",
      2,
      { ...facts, rounds: [12, 14], confirms: [0, -10, 0, 0] },
      { context: "", criteria: factual },
    ],
    ["needs three rounds", 3, { ...BETTER, first: 4, rounds: [4, 4, 12] }],
    ["has its first gain refused", 2, { ...BETTER, rounds: [12, 14], confirms: [0, -10, 0, 0] }],
  ])("have a message each and nothing beside them when a task %s", (_, rounds, script, setup) => {
    const chat = stage.session();
    const report = chat.evolve(TASK, script, setup);
    expect(prop(report, "outcome")).toBe("improved");
    expect(total(report)).toHaveLength(rounds + 1);
    const messages = rounds === 1 ? 5 : 5 + rounds;
    expect(chat.said).toHaveLength(messages);
    // Beside them it is only asked when there is somebody to start.
    expect(chat.asked - messages).toBeLessThanOrEqual(chat.started.length);
  });

  it("begin with the first one before anybody has finished working on the improvement", () => {
    const chat = stage.session();
    let done: string[] | undefined;
    chat.words = (input) => {
      if (input.includes("scored 67 of 100"))
        done ??= chat
          .current()
          .jobs.filter((j: { state: string }) => j.state === "done")
          .map((j: { step: string }) => j.step);
      return "";
    };
    chat.evolve(TASK, BETTER);
    expect(done).toContain("review-2");
    expect(done).not.toContain("round-1");
    expect(chat.heard).toMatch(/scored 67 of 100[^\n]*It is being improved now/);
  });

  it("do not say that the improving begins when a round of it is already told in the same breath", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    const told = [...chat.heard.matchAll(/Points were lost mainly because[^\n]*/g)].map(([m]) => m);
    expect(told).not.toEqual([]);
    for (const line of told)
      expect(line.includes("being improved now")).toBe(!line.includes("Round 1:"));
    // The judges who confirm a gain score every version anew.
    expect(details(report)).toContain("scored every version anew");
  });
});

describe("the first result", () => {
  it("is shown as soon as it is there, before anybody has scored it", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    // The one that does the task is through first; the others are still at it.
    chat.next = (ids) => ids.findIndex((id) => chat.kindOf(id) === "work");
    chat.step({ ...BETTER, key: [[], []] });
    expect(chat.said.at(-1)).toContain("The answer, quality 8.");
    expect(chat.said.join()).not.toMatch(/\b67\b/);
  });

  describe("that comes with files", () => {
    const inWorkspace = (name = "note.txt") => {
      const file = path.join(stage.workspace, name);
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    };
    const files = (kind: string): Record<string, string> =>
      kind === "optimize" ? { "note.txt": "better" } : { "note.txt": "first", "old.txt": "old" };
    const script: Script = {
      ...BETTER,
      files,
      opens: (dir, kind) => {
        if (kind === "optimize") fs.rmSync(path.join(dir, "files/old.txt"), { force: true });
      },
    };
    /** Plays a run until the user has the first result, then does something and plays on. */
    const play = (between: () => void = () => {}) => {
      const chat = stage.session();
      chat.send(TASK);
      chat.start();
      chat.until(() => chat.said.some((text) => text.includes("quality 8")), script);
      const { heard } = chat;
      const first = inWorkspace();
      between();
      chat.play(script);
      // Folders of the run are nothing for him.
      expect(chat.heard).not.toMatch(/Its files[^\n]*(scratchpad|evolve\/)/);
      return { chat, heard, first };
    };

    it("has them in the Workspace at once, called unchecked, until the final ones take their place", () => {
      const { heard, first } = play();
      expect(heard).toMatch(/in your Workspace already, just as unchecked: note\.txt, old\.txt/);
      expect(first).toBe("first");
      expect(inWorkspace()).toBe("better");
      // What only the first result had is no part of the final one.
      expect(inWorkspace("old.txt")).toBeNull();
    });

    it("leaves the user's own file of that name alone, and says when its files come", () => {
      fs.writeFileSync(path.join(stage.workspace, "note.txt"), "the user's");
      const { heard, first } = play();
      expect(heard).toContain("Its files come to your Workspace with the final result.");
      expect(first).toBe("the user's");
    });

    it("keeps what the user has made of them meanwhile, and tells him so", () => {
      const change = (text: string) => () =>
        ["note.txt", "old.txt"].forEach((name) =>
          fs.writeFileSync(path.join(stage.workspace, name), text),
        );
      const { chat } = play(change("mine"));
      expect([inWorkspace(), inWorkspace("old.txt")]).toEqual(["mine", "mine"]);
      expect(chat.report()).toMatch(/Not overwritten[^\n]*note\.txt/);
    });

    it("does the work of anybody over who read them there and should not know them", () => {
      const lines = Array.from(
        { length: 8 },
        (_, i) => `a long line of the first result, no. ${i}`,
      );
      const long = lines.join("\n");
      const chat = stage.session();
      chat.send(TASK);
      chat.start();
      const task = { ...script, files: () => ({ "note.txt": long }) };
      chat.until(() => inWorkspace() !== null, task);
      const jobs = (): Record<string, string>[] => chat.current().jobs;
      const at = () => jobs().find((j) => j.kind === "work" && j.state === "started");
      chat.until(() => at() !== undefined, task);
      const { id, session } = at()!;
      chat.childTrace(session!, "cat note.txt", long);
      chat.play(task);
      expect(jobs().find((j) => j.id === id)).toMatchObject({ state: "void" });
    });
  });
});
