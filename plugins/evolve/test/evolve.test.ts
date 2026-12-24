/**
 * Self-Evolution Mode: what an Agent, its user and the files are left with after a run. A cast
 * plays the subagents (stage.ts), so each case says only how good the answers are.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Chat, criteria, factual, skillLesson, Stage, type Script, type Trial } from "./stage";

const TASK = "A customer sends three items back. What do we refund?";
const SKILL = "skills/refund-dates/SKILL.md";
/** The first result is worth 67 points, the first round makes it 83, and the lesson helps. */
const BETTER: Script = { first: 8, rounds: [12], with: 12 };
/** Nothing comes of any round. */
const STUCK: Script = { first: 8, rounds: [8] };

// A run is some fifty short processes, which a busy machine starts slowly.
vi.setConfig({ testTimeout: 90_000 });

let stage: Stage;
beforeEach(() => (stage = new Stage()));
afterEach(() => stage.dispose());

/** Another Agent on another machine, for a case that compares two runs. */
function elsewhere<T>(play: (chat: Chat) => T): T {
  const other = new Stage();
  try {
    return play(other.session());
  } finally {
    other.dispose();
  }
}

/** One attribute of the card, as the page that draws it reads it; the newest where there are two. */
const prop = (report: string, name: string) => {
  const found = [...report.matchAll(new RegExp(`^  ${name}=(.*)$`, "gm"))].at(-1)?.[1];
  if (found === undefined) return undefined;
  return JSON.parse(found.startsWith("{") ? found.slice(1, -1) : found);
};
/** The report's buttons by the label a reader of that language sees, with what each one sends. */
const buttonsOf = (report: string, lang: "en" | "zh"): Record<string, string> =>
  Object.fromEntries(
    [...report.matchAll(/^<Button label=\{(.*?)\} send="([^"]+)"/gm)].map(([, label, send]) => [
      JSON.parse(label!)[lang],
      send,
    ]),
  );
const buttons = (report: string) => Object.keys(buttonsOf(report, "en"));
const sends = (report: string, label: string, lang: "en" | "zh" = "en") =>
  buttonsOf(report, lang)[label]!;
const row = (report: string, name: string) =>
  prop(report, "scores").find((r: { name: string }) => r.name === name);
const total = (report: string): number[] => row(report, "Total").values;
/** What each row of the card's chart says its points come from. */
const marks = (report: string) =>
  Object.fromEntries(
    prop(report, "scores").map((r: Record<string, unknown>) => [
      r.name,
      ["measured", "judged"].filter((mark) => r[mark] === true).join(),
    ]),
  );

/** What the report says in front of its card, and what it folds away behind it. */
const above = (report: string): string =>
  report.slice(0, report.indexOf("<Evolution")).split("\n\n").slice(-2, -1).join().trim();
const details = (report: string): string =>
  /<Details title=[^\n]*>\n([^]*?)<\/Details>/.exec(report)?.[1] ?? "";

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
    expect(prop(report, "versions")).toEqual(["First", "Round 1", "Round 2", "Round 3"]);
    expect(prop(report, "rejected")).toEqual([
      { version: "Round 2", reason: "Scored 40, against 54.3 before it" },
    ]);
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
      .evolve(TASK, { ...BETTER, rounds: [12, 9, 14], confirms: [0, -10, 2, 2] });
    expect(prop(report, "versions")).toEqual(["First", "Round 1", "Round 2", "Round 3"]);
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
    expect(prop(report, "versions")).toEqual(["First", "Round 1", "Round 2"]);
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
    chat.loseThoseWhoWait();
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

  it.each([
    ["stops the run", /^You stopped the run;/],
    ["loses the trial of its lesson", /^You keep/],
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

  /** The user presses stop in the very turn that was to show it. */
  const stoppedBeforeShown = () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(
      () => chat.current().handover !== undefined,
      BETTER,
      () => (chat.cut = Boolean(chat.current().cases[0].gain)),
    );
    expect(chat.said.join()).not.toContain("quality 12");
    return chat;
  };

  it("comes with the next turn when the user stopped the one that was to show it", () => {
    const chat = stoppedBeforeShown();
    chat.sendPlain("What happened?");
    chat.endTurn("You stopped it.");
    expect(chat.report()).toMatch(LINES);
    expect(chat.report()).toContain("because you stopped the trial");
  });

  it("is named to the main Agent when the user goes on with another task instead", () => {
    const told = stoppedBeforeShown().send("Another task");
    const file = /Its result is in (\S+);/.exec(told)![1]!;
    expect(fs.readFileSync(file, "utf8")).toContain("quality 12 improved");
  });

  it("of a harder task is no news of its own, for the user has not asked for it", () => {
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, first: 16, without: [16, 8] });
    expect(chat.said.join()).not.toContain('phase="verify"');
  });
});

describe("a lesson", () => {
  it("that does worse on another task is not kept, and the user still gets the better result", () => {
    const before = stage.bytes();
    const report = stage.session().evolve(TASK, { ...BETTER, with: 4 });
    expect(report).toContain("quality 12 improved");
    expect(report).toContain("Your result went from 67 to 83 of 100 points");
    expect(report).toContain("You keep the better result above.");
    expect(prop(report, "check")).toMatchObject({
      name: "Another refund 1",
      from: 67,
      to: 50,
      kind: "sibling",
    });
    expect(report).not.toContain("saved");
    expect(stage.bytes()).toEqual(before);
  });

  it("is written and tried while the gain is being confirmed, and thrown away with a refused one", () => {
    const seen: string[] = [];
    const given: Record<string, string> = {};
    let judged = 0;
    const chat = stage.session();
    const { meta, text } = skillLesson();
    const report = chat.evolve(TASK, {
      ...BETTER,
      rounds: [12, 14],
      confirms: [0, -10, 0, 0],
      act: ({ kind, dir, lesson, task }) => {
        if (kind === "judge" && task === 0) judged += 1;
        if (kind === "lesson") {
          const nth = seen.push(fs.readFileSync(path.join(dir, "after", "answer.md"), "utf8"));
          fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify(meta));
          fs.writeFileSync(path.join(dir, "lesson.md"), `${text} Lesson number ${nth}.`);
          expect(stage.check(dir).text).toContain("OK");
          return true;
        }
        if (kind === "work" && lesson)
          seen.push((given[path.basename(dir)] = /Lesson number \d/.exec(lesson)![0]));
      },
    });
    expect(prop(report, "outcome")).toBe("improved");
    expect(judged).toBe(6);
    expect(seen.filter((x) => x.includes("quality"))).toEqual([
      expect.stringContaining("quality 12"),
      expect.stringContaining("quality 14"),
    ]);
    expect(stage.read(SKILL)).toContain("Lesson number 2.");
    const { check, jobs } = chat.current();
    expect(check.harmless).toBe(true);
    // The tries that count were made with the lesson that counts.
    const tries = jobs.filter(
      (j: { step: string }) => /with-\d$/.test(j.step) && j.step.includes("-with-"),
    );
    expect(tries).toHaveLength(2);
    for (const { id } of tries) expect(given[`task-${id}`]).toBe("Lesson number 2");
  });

  it("is tried on the task itself where there is no other of its kind", () => {
    const report = stage.session().evolve(TASK, { ...BETTER, alone: true });
    expect(prop(report, "check")).toMatchObject({ kind: "retest", from: 67, to: 83 });
    expect(stage.version()).toBe(5);
  });

  it.each(["Learned to check dates with a command.", "学会了用命令核对日期。"])(
    "that is summed up as news about the Agent and not as an instruction is sent back: %s",
    (summary) => {
      const { told, report } = handedIn({ meta: { summary } });
      expect(told).toContain("must be an instruction");
      expect(report).toContain(skillLesson().meta.summary);
      expect(report).not.toContain(summary);
    },
  );

  it("that repeats this case's figures is sent back to its author", () => {
    const { told } = handedIn({ more: " The result is 1234.5." }, `${TASK} It says 1,234.50.`);
    expect(told).toContain("repeats figures of this one case");
    expect(stage.read(SKILL)).not.toContain("1234.5");
  });

  it("that names more causes than the card has room for is sent back", () => {
    const causes = ["One.", "Two.", "Three.", "Four.", "Five."];
    const { told, report } = handedIn({ meta: { causes } });
    expect(told).toContain("needs 1 to 4");
    expect(prop(report, "causes")).toEqual(skillLesson().meta.causes);
  });

  /** A run whose author first hands in a lesson that is wrong somewhere. */
  function handedIn(wrong: { meta?: object; more?: string }, task = TASK) {
    let told = "";
    const report = stage.session().evolve(task, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "lesson" || told) return;
        const { meta, text } = skillLesson();
        const lesson = JSON.stringify({ ...meta, ...wrong.meta });
        fs.writeFileSync(path.join(dir, "lesson.json"), lesson);
        fs.writeFileSync(path.join(dir, "lesson.md"), `${text}${wrong.more ?? ""}`);
        told = stage.check(dir).text;
      },
    });
    return { told, report };
  }
});

describe("the scores told on the way", () => {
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
    expect(chat.said.join()).not.toContain("67");
  });

  it("brings its files along to look at, and the Workspace gets only the final ones", () => {
    const chat = stage.session();
    const files = (kind: string) => ({ "note.txt": kind === "optimize" ? "better" : "first" });
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.said.some((text) => text.includes("quality 8")), { ...BETTER, files });
    const at = /Its files are in (\S+) for now/.exec(chat.heard)![1]!;
    expect(fs.readFileSync(path.join(at, "note.txt"), "utf8")).toBe("first");
    expect(fs.existsSync(path.join(stage.workspace, "note.txt"))).toBe(false);
    chat.play({ ...BETTER, files });
    expect(fs.readFileSync(path.join(stage.workspace, "note.txt"), "utf8")).toBe("better");
  });
});

describe("an improved answer", () => {
  it("tells where its files are, and not the folder they were handed in with", () => {
    const chat = stage.session();
    const files = () => ({ "note.txt": "better" });
    const report = chat.evolve(TASK, {
      ...BETTER,
      files,
      adds: "See files/note.txt.",
      act: ({ kind, dir }) => {
        if (kind !== "work") return;
        fs.mkdirSync(path.join(dir, "files"), { recursive: true });
        fs.writeFileSync(path.join(dir, "files", "note.txt"), "first");
        chat.childSays(dir, `The answer, quality 8. It is in ${dir}/files/note.txt.`);
        return true;
      },
    });
    expect(chat.heard).toContain("The answer, quality 8. It is in note.txt.");
    expect(report).toContain("See note.txt.");
    expect(report).toContain("In your Workspace now: note.txt.");
  });

  const long = `Aside: ${"what would hold in another case. ".repeat(20)}`;
  it("that grew well beyond the first is refused until every new passage is accounted for", () => {
    const refused = stage.session().evolve(TASK, { ...BETTER, adds: long });
    expect(prop(refused, "outcome")).toBe("rolled_back");
    const accounts = [{ part: "Aside: what would hold", without: "He would pay too late." }];
    const report = elsewhere((chat) => chat.evolve(TASK, { ...BETTER, adds: long, accounts }));
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("is worth less with a passage the user can do without, and less still when that sows doubt", () => {
    const at = (adds: string) =>
      total(elsewhere((chat) => chat.evolve(TASK, { first: 8, rounds: [16], with: 16, adds })))[1]!;
    const [clean, padded, doubtful] = [at(""), at("Aside: more."), at("Doubt: perhaps not.")];
    expect(padded).toBeLessThan(clean);
    expect(doubtful).toBeLessThan(padded);
  });

  it("is gone over again with what is in the reader's way in front of the optimiser", () => {
    const faults: string[] = [];
    stage.session().evolve(TASK, {
      first: 4,
      rounds: [6, 12],
      adds: "Aside: more.",
      act: ({ kind, dir }) => {
        if (kind === "optimize")
          faults.push(fs.readFileSync(path.join(dir, "faults.json"), "utf8"));
      },
    });
    expect(faults[0]).not.toContain("Aside: more.");
    expect(faults[1]).toContain("Aside: more.");
  });
});

describe("a fact that comes in with an improved answer", () => {
  const evolve = (adds: string, sources: Script["sources"] = []) =>
    elsewhere((chat) => chat.evolve(TASK, { first: 8, rounds: [16], with: 16, adds, sources }));

  it("costs more than its absence when nobody finds a source for it, and more still when it is wrong", () => {
    const at = (adds: string) => total(evolve(adds))[1]!;
    const [without, spare, bare, wrong] = [
      at(""),
      at("Aside: more."),
      at("Claim: it is taxed as wages."),
      at("False: it is taxed as wages."),
    ];
    expect(spare).toBeLessThan(without);
    expect(bare).toBeLessThan(spare);
    expect(wrong).toBeLessThan(bare);
  });

  const TAX = { claim: "It is taxed as wages", source: "page", ref: "https://tax.example/7" };
  it.each<[string, string, Script["sources"], string]>([
    ["names no page", "It is taxed as wages.", [{ ...TAX, ref: "" }], "rolled_back"],
    ["comes from memory", "It is taxed as wages.", [{ ...TAX, source: "none" }], "rolled_back"],
    ["is not in the answer", "", [TAX], "rolled_back"],
    ["names its page", "It is taxed as wages.", [TAX], "improved"],
    [
      "is called open in the answer",
      "It is taxed as wages, which is not settled.",
      [{ claim: TAX.claim, source: "open" }],
      "improved",
    ],
  ])("is taken or sent back by its source: one that %s", (_, adds, sources, outcome) => {
    expect(prop(evolve(adds, sources), "outcome")).toBe(outcome);
  });

  const DAY = { claim: "Pay it", source: "task" };
  it.each<[string, string, string, Script["sources"], string]>([
    ["nobody gave", TASK, "Pay it on 3 March 2027.", [], "rolled_back"],
    ["nobody gave, in Chinese", "退多少钱？", "请在 3月5日 付款。", [], "rolled_back"],
    ["the task gives", `${TASK} Today is 2027-03-03.`, "Pay it on 3 March.", [], "improved"],
    ["is said to follow from the task", TASK, "Pay it on March 3rd.", [DAY], "improved"],
  ])("is refused without a word on where it is from when it is a day %s", (...row) => {
    const [, task, adds, sources, outcome] = row;
    const report = stage.session().evolve(task, { ...BETTER, adds, sources });
    expect(prop(report, "outcome")).toBe(outcome);
  });

  it("is on the judge's list with everything else the answers do not share", () => {
    const lists: any[] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      adds: "It is taxed as wages.\nMs Li signs for the shop.",
      sources: [TAX],
      act: ({ kind, dir }) => {
        if (kind !== "judge") return;
        const file = path.join(dir, "differences.json");
        lists.push(Object.values(JSON.parse(fs.readFileSync(file, "utf8"))));
      },
    });
    const mine = lists[0].find((l: any) => l.statements.includes("It is taxed as wages."));
    // A name nobody gave is no date a script could find, so the judge gets the whole statement.
    expect(mine.statements).toContain("Ms Li signs for the shop.");
    // Nobody in this run opened the page.
    expect(mine.never_opened).toEqual(["It is taxed as wages"]);
    expect(lists[0].filter((l: any) => l.never_opened)).toHaveLength(1);
  });
});

describe("the way to the main figure", () => {
  const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
  const setup = { context: "", criteria: factual };
  const script: Script = { ...BETTER, alone: true, key: [found, found], concludes: () => "60" };

  it("may not get lost in an improved answer, however many points it has", () => {
    const evolve = (more: Script) =>
      elsewhere((chat) => chat.evolve(TASK, { ...script, ...more }, setup));
    const lost = evolve({ adds: "(steps dropped)" });
    expect(prop(lost, "rejected")).toHaveLength(7);
    expect(total(lost)[1]).toBeGreaterThan(total(lost)[0]!);
    expect(prop(evolve({}), "rejected")).toBeUndefined();
  });
});

describe("a task on which no gain can be confirmed", () => {
  it("leaves the Agent as it was, says what was tried, and offers to go on", () => {
    const before = stage.bytes();
    const report = stage.session().evolve(TASK, STUCK);
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(report).toContain("No gain could be confirmed in this run");
    expect(report).toContain("None of 7 rounds scored higher than the first result");
    expect(total(report)).toEqual(Array(8).fill(67));
    expect(buttons(report)).toContain("Keep improving");
    expect(report).toContain("The first result I showed you above stands.");
    expect(stage.bytes()).toEqual(before);
  });

  it("is no gain when the optimiser hands the first result back as it was", () => {
    const report = stage.session().evolve(TASK, { first: 8, rounds: [null] });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(prop(report, "rejected")[0].reason).toBe("Handed back what was there already");
    expect(stage.version()).toBe(4);
  });

  it("is gone on with when the user presses the button, from the best result and with the old points", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, STUCK);
    const send = sends(report, "Keep improving");
    const context = chat.send(send);
    expect(context).toContain(" more`");
    chat.goOn();
    chat.play(BETTER);
    const next = chat.report();
    expect(prop(next, "outcome")).toBe("improved");
    expect(total(next)).toEqual([...Array(8).fill(67), 83]);
    expect(stage.version()).toBe(5);
  });

  /** Plays a run that began some minutes ago. */
  const begunAgo = (minutes: number, script: Script) => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const run = chat.current();
    run.started_at = new Date(Date.now() - minutes * 60_000).toISOString();
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), JSON.stringify(run));
    chat.play(script);
    return chat.report();
  };

  it("begins no round that leaves no time for the trial of a lesson, and says how long it looked", () => {
    const report = begunAgo(50, STUCK);
    expect(report).toMatch(/No gain could be confirmed within 5\d minutes/);
    expect(total(report)).toEqual([67, 67]);
  });

  it("finishes what a gain brings with it however late that is", () => {
    expect(prop(begunAgo(24 * 60, BETTER), "outcome")).toBe("improved");
  });

  it("says at which check in all a gain was confirmed when the user had it go on", () => {
    const chat = stage.session();
    const files = () => ({ "note.txt": String(Math.random()) });
    const refused: Script = { ...BETTER, rounds: [16], files, confirms: [0, -10] };
    expect(prop(chat.evolve(TASK, refused), "outcome")).toBe("rolled_back");
    chat.send("Keep looking for an improvement");
    chat.goOn();
    chat.play({ ...refused, confirms: [0, -10, 0, 0] });
    const report = chat.report();
    expect(prop(report, "outcome")).toBe("improved");
    expect(report).toContain("The gain was confirmed at the 5th check.");
  });
});

describe("a first result that has nothing left to win", () => {
  it("has the Agent tried on harder tasks, and the chart begins where it loses points", () => {
    const report = stage.session().evolve(TASK, { ...BETTER, first: 16, without: [16, 8] });
    expect(report).toContain("The first result I showed you above stands.");
    expect(report).toContain("Your own result was already good (100 of 100 points)");
    expect(report).toContain("on a harder task of the same kind the Agent went from 67 to 83");
    expect(total(report)).toEqual([67, 83]);
    expect(prop(report, "task")).toBe("Another refund 2");
    expect(stage.version()).toBe(5);
  });

  it("is kept as it is when the Agent has nothing to lose on any of them", () => {
    const report = stage.session().evolve(TASK, { first: 16, without: [16, 16, 16] });
    expect(prop(report, "outcome")).toBe("kept");
    expect(report).toContain("so were the Agent's on 3 harder tasks of the same kind");
    expect(stage.version()).toBe(4);
  });

  it("is not had by an answer in which a reviewer still finds something that matters", () => {
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, first: 16, secondReview: 11 });
    const [own] = chat.current().cases;
    expect(own.first.score.total).toBeLessThan(100);
    expect(own.rounds.length).toBeGreaterThan(0);
  });

  it("is had by an answer one reviewer faults on a fact when a third finds it right", () => {
    const asked: string[] = [];
    let reviews = 0;
    stage.session().evolve(TASK, {
      first: 16,
      alone: true,
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        const nth = reviews++;
        if (nth === 2) asked.push(...Object.keys(sheet.checks));
        for (const [id, check] of Object.entries<any>(sheet.checks))
          Object.assign(check, { pass: nth !== 1 || id !== "2a", why: "seen" });
        if (nth === 1) sheet.causes = ["The date is off."];
        if (sheet.improve)
          Object.assign(sheet.improve, { criterion: 3, what: "x", evidence: "y", matters: false });
        sheet.spare = [];
        sheet.unsupported = [];
        fs.writeFileSync(file, JSON.stringify(sheet));
        stage.check(dir);
        return true;
      },
    });
    // The third is asked about the point in dispute and nothing else.
    expect(asked).toEqual(["2a"]);
    expect(stage.records()[0]!.outcome).toBe("kept");
  });
});

describe("who gets to see what", () => {
  it("the first result is asked for in the user's words, without a hint at scores or the mode", () => {
    let brief = "";
    stage.session().evolve(TASK, {
      ...BETTER,
      act: (job) => {
        if (job.kind === "work" && job.task === 0) brief ||= job.brief;
      },
    });
    expect(brief).toContain(TASK);
    expect(brief).not.toMatch(/the amount is right|points|score|evolution|judge/i);
  });

  it("a judge can tell neither the version, the round, the lesson's name nor the order", () => {
    const seen: string[] = [];
    const orders: string[] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir, brief }) => {
        if (kind !== "judge") return;
        const texts = ["A", "B"].map((l) =>
          fs.readFileSync(path.join(dir, l, "answer.md"), "utf8"),
        );
        orders.push(texts.join());
        seen.push(brief);
      },
    });
    expect(seen.join()).not.toMatch(/refund-dates|round-\d|base-|version 4|with(out)?-\d/);
    // The two who confirm the gain read the results in opposite orders.
    expect(orders[1]).not.toBe(orders[2]);
  });

  it("a subagent that does two jobs in a row has seen nothing in the first that could sway the second", () => {
    const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
    const chat = stage.session();
    chat.evolve(
      TASK,
      {
        ...{ ...BETTER, rounds: [12, 14], confirms: [0, -10, 0, 0] },
        ...{ key: [found, found], checkKey: [found, found], concludes: () => "60" },
      },
      { context: "", criteria: factual },
    );
    const did: Record<string, string[]> = {};
    for (const { worker, step } of chat.current().jobs) (did[worker] ??= []).push(step);
    const several = Object.values(did).filter((steps) => steps.length > 1);
    expect(several.length).toBeGreaterThan(0);
    // Nobody who made something does anything else, and nobody judges the same results twice.
    expect(several.flat().filter((s) => /base|round|lesson|with/.test(s))).toEqual([]);
    for (const steps of several)
      expect(steps.filter((s) => /^(review|settle|score|confirm)/.test(s))).toHaveLength(1);
  });

  it("a reviewer gets the answer only after writing down what is correct", () => {
    const seen: [string, string[]][] = [];
    const opens: Script["opens"] = (dir, kind) => {
      if (kind === "review") seen.push([stage.check(dir).text, fs.readdirSync(dir)]);
    };
    stage.session().evolve(TASK, { ...BETTER, opens }, { context: "", criteria: factual });
    expect(seen.length).toBeGreaterThan(0);
    for (const [refused, files] of seen) {
      expect(refused).toContain("expected is empty");
      expect(files).not.toContain("work");
    }
  });
});

describe("a result that can be run", () => {
  const standard = {
    context: "",
    criteria: [{ ...factual[0]!, run: true }, ...criteria.slice(1)],
  };
  const right = (n: number) => String(n * (n < 10 ? 3 : 4));
  const trial = (n: number, value = right(n)): Trial => ({
    criterion: 1,
    command: "node calc.mjs",
    stdin: [String(n)],
    expect: [{ what: "the result", value }],
    hard: "limit",
    because: "from ten on four times it",
  });
  /**
   * What two authors of open trials and four of sealed ones write between them: small numbers and
   * ones from ten on, some in every hand.
   */
  const authors = (from = 0) => {
    const small = Array.from({ length: 38 }, (_, i) => (i + 1) / 4 + from / 1024);
    const large = Array.from({ length: 74 }, (_, i) => i + 10 + from);
    return [0, 1, 2, 3, 4, 5].map((a) =>
      [...small, ...large]
        .filter((_, i) => i % 6 === a)
        .map((n, i) => ({ ...trial(n), hard: ["several", "later", "limit"][i % 3] })),
    );
  };
  const program = (small: string) => ({
    "calc.mjs": `import fs from "node:fs";
const n = Number(fs.readFileSync(0, "utf8"));
console.log("It is " + n * (${small} ? 3 : 4) + ".");
`,
  });
  const RUNS: Script = {
    first: 16,
    rounds: [16],
    with: 16,
    alone: true,
    trials: authors(),
    guard: authors(300),
    solve: ([line]) => right(Number(line)),
    // The first result knows nothing of the limit: every number from ten on comes out wrong.
    files: (kind) => program(kind === "work" ? "true" : "n < 10"),
  };
  const evolve = (script: Partial<Script> = {}) => {
    const chat = stage.session();
    return { chat, report: chat.evolve(TASK, { ...RUNS, ...script }, standard) };
  };
  const json = (dir: string, name: string) =>
    JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));

  it("becomes better, and the report counts what it gained and lost on tests nobody had seen", () => {
    const { chat, report } = evolve();
    expect(prop(report, "outcome")).toBe("improved");
    expect(total(report)).toHaveLength(2);
    expect(above(report)).toMatch(
      /on 74 new test inputs it gets \d\d right that the first got wrong, and 0 wrong/,
    );
    // The start, the first result, its score, the better result, what became of the version.
    expect(chat.said).toHaveLength(5);
    // No other task has the kind, so the lesson was tried on this one.
    expect(prop(report, "check")).toMatchObject({ kind: "retest" });
  });

  it("begins to get better from the best of several first ones, and the user hears how many there were", () => {
    const seen: string[] = [];
    const { chat, report } = evolve({
      // The third of them is right up to thirty.
      files: (kind, nth) =>
        program(kind === "work" ? (nth === 2 ? "n < 10 || n > 30" : "true") : "n < 10"),
      act: ({ kind, dir }) => {
        if (kind !== "optimize") return;
        for (const name of ["best", "first"])
          seen.push(fs.readFileSync(path.join(dir, name, "files", "calc.mjs"), "utf8"));
      },
    });
    expect(seen[0]).toContain("n > 30");
    expect(seen[1]).not.toContain("n > 30");
    expect(chat.heard).toContain("quality 16");
    const [first, ...others] = chat.current().cases[0].chosen.passed;
    expect(Math.max(...others)).toBeGreaterThan(first);
    expect(details(report)).toMatch(/done 4 times at once[^\n]*began with the best of them/);
  });

  it("is improved by somebody who has the open tests in full, while the ones that decide are seen by nobody", () => {
    const seen: string[] = [];
    let open: string[] = [];
    const { chat } = evolve({
      act: ({ kind, dir }) => {
        if (kind === "optimize")
          open = json(dir, "trials.json").map((t: { stdin: string[] }) => t.stdin[0]);
        if (!["work", "lesson", "optimize", "case"].includes(kind)) return;
        for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true }))
          if (entry.isFile() && (kind !== "optimize" || entry.name === "BRIEF.md"))
            seen.push(fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
      },
    });
    const sets = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
    const sealed = json(sets, "held-2.json").trials.map((t: Trial) => t.stdin[0]);
    expect(open).toHaveLength(38);
    expect(sealed).toHaveLength(74);
    expect(open.filter((n) => sealed.includes(n))).toEqual([]);
    expect(seen.length).toBeGreaterThan(10);
    expect(seen.join("\n")).not.toMatch(/from ten on four times it|"stdin"/);
  });

  /** The same task with the number in a sentence. */
  const inWords: Partial<Script> = {
    files: (kind) => ({
      "calc.mjs": program(kind === "work" ? "true" : "n < 10")["calc.mjs"].replace(
        'fs.readFileSync(0, "utf8")',
        'fs.readFileSync(0, "utf8").match(/[\\d.]+/)[0]',
      ),
    }),
    solve: ([line]) => right(Number(line!.match(/[\d.]+/)![0])),
  };
  const said = (line: string): Trial => ({
    ...trial(Number(line.match(/\d+/)![0])),
    stdin: [line],
  });

  it("is not confirmed on a test that nearly repeats one it was improved on", () => {
    const sets = authors();
    sets[0]!.push(said("We bought 12 chairs for the big room last week"));
    sets[2]!.push(said("We bought 15 chairs for the big room last week"));
    sets[3]!.push(said("How much would it be if my sister came along with 16"));
    const { chat } = evolve({ ...inWords, trials: sets });
    const run = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
    const sealed = json(run, "held-2.json").trials.map((t: Trial) => t.stdin[0]);
    expect(sealed).toContain("How much would it be if my sister came along with 16");
    expect(sealed.join("\n")).not.toContain("big room");
  });

  it("is not tried on a set whose inputs are nearly one sentence: its author is asked once more, then another", () => {
    const told: string[] = [];
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "trials" || told.length > 0) return;
        const trials = authors()[0]!.map(({ hard }, i) => ({
          ...said(`We need ${i + 10} chairs for the big room`),
          hard,
        }));
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told.push(cast.check(dir).text, cast.check(dir).text);
        return true;
      },
    });
    expect(told[0]).toContain("too much alike");
    expect(told[1]).toMatch(/^OK/);
    const steps = chat.current().jobs.map((j: { step: string }) => j.step);
    expect(steps).toContain("trials-3");
    expect(steps).not.toContain("trials-4");
    const run = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
    expect(JSON.stringify(json(run, "trials.json"))).not.toContain("big room");
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("goes back to its author when it gets something wrong that the first got right, and says what", () => {
    let told = "";
    let failing: Record<string, unknown>[] = [];
    const { report } = evolve({
      act: ({ kind, dir }) => {
        if (kind !== "optimize") return;
        fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.mjs.");
        fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [] }));
        // From ten on it is right now, but every small number comes out wrong.
        fs.writeFileSync(path.join(dir, "files", "calc.mjs"), program("false")["calc.mjs"]);
        told = stage.check(dir).text;
        failing = json(dir, "failing.json");
      },
    });
    expect(told).toContain("the first result gets these right and yours does not");
    expect(failing.length).toBeGreaterThan(5);
    for (const { the_first_result_gets_it_right, input } of failing) {
      expect(the_first_result_gets_it_right).toBe(true);
      expect(Number(input)).toBeLessThan(10);
    }
    expect(prop(report, "outcome")).toBe("improved");
  });

  /** What an optimiser hands in, with the empty log of somebody who found nothing. */
  const improve = (dir: string, small: string | null, log: object = {}) => {
    fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.mjs.");
    fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [], ...log }));
    if (small) fs.writeFileSync(path.join(dir, "files", "calc.mjs"), program(small)["calc.mjs"]);
  };
  const own = (chat: Chat) => chat.current().cases[0];

  it("goes back to its author when nothing was changed, and nobody is asked to confirm it", () => {
    const told: string[] = [];
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize" || told.length === 2) return;
        improve(dir, null);
        told.push(cast.check(dir).text);
        return true;
      },
    });
    for (const text of told)
      expect(text).toContain("the files are those of the result you started");
    const [first, second] = own(chat).rounds;
    expect(first).toMatchObject({ lost: true });
    expect(own(chat).confirmations).toHaveLength(1);
    expect(own(chat).confirmations[0].step).toBe(second.step);
    // The round after it is held against the tests that were sealed for the one that came to nothing.
    const sets = fs.readdirSync(path.join(chat.scratchpad, "evolve", chat.current().run, "trials"));
    expect(sets.filter((name) => name.startsWith("held"))).toHaveLength(1);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("goes back to its author as long as an open test fails, whatever his log says", () => {
    let told = "";
    let objected = "";
    evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const faults = [{ fault: "large numbers", change: "all tests pass now" }];
        improve(dir, "n < 10 || n > 60", { faults });
        told = cast.check(dir).text;
        const wrong_trials = json(dir, "failing.json").map(({ id }: { id: string }) => ({ id }));
        improve(dir, null, { faults, wrong_trials });
        objected = cast.check(dir).text;
      },
    });
    expect(told).toMatch(/NOT DONE YET[^]*t\d+[^]* still fail/);
    expect(objected).toMatch(/NOT DONE YET[^]*`why` is empty/);
  });

  it("goes back when fewer of the inputs nobody shows its author come out right, whatever the open tests say", () => {
    const told: string[] = [];
    const shown: string[] = [];
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        // Everything he sees comes out right, and of the rest nothing any more.
        improve(dir, "(n < 10 && (n * 4) % 1 === 0) || n > 299");
        told.push(cast.check(dir).text);
        for (const t of [...json(dir, "trials.json"), ...json(dir, "failing.json")])
          shown.push(...(t.stdin ?? t.input));
        improve(dir, "n < 10");
        told.push(cast.check(dir).text);
      },
    });
    expect(told[0]).toMatch(
      /NOT DONE YET[^]*of \d\d more inputs that nobody shows you, yours gets \d+/,
    );
    expect(told[1]).toContain("OK");
    const hidden = json(
      path.join(chat.scratchpad, "evolve", chat.current().run),
      "trials/guard.json",
    );
    for (const { stdin } of hidden.trials) expect(shown).not.toContain(stdin[0]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(own(chat).guard.kept).toBeGreaterThan(40);
  });

  it("is tried on the sealed tests when its author stops with more open ones right than before", () => {
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        improve(dir, "n < 10 || n > 70");
        return !cast.check(dir).ok;
      },
    });
    const [round] = own(chat).confirmations;
    expect(round.tally.won).toBeGreaterThan(30);
    expect(round.tally).toMatchObject({ lost: 0 });
    expect(prop(report, "outcome")).toBe("improved");
    const { passed, total: all } = prop(report, "trials");
    expect(passed.at(-1)).toBeLessThan(all);
  });

  it.each([
    ["is put right when somebody else finds so, too", "56"],
    ["stays when he does not, and nobody can object to it again", "99"],
  ])("holds an open test against its author, and one he objects to %s", (_, value) => {
    // Two people have arrived at the same wrong value for 14.
    const [mine, ...others] = authors();
    const wrong = mine!.map((t) =>
      t.stdin[0] === "14" ? { ...trial(14, "99"), hard: t.hard } : t,
    );
    const expected: string[] = [];
    let again = "";
    const chat = stage.session();
    chat.send(TASK);
    chat.start(standard);
    const script: Script = {
      ...RUNS,
      trials: [wrong, ...others, ...authors(100)],
      confirms: [-6],
      solve: ([line], proposed) =>
        line === "14" ? (proposed ? value : "99") : right(Number(line)),
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const open = json(dir, "trials.json");
        const at = open.find((t: { stdin: string[] }) => t.stdin[0] === "14");
        const small = expected.push(at.expected[0].value) === 1 ? "n < 10 || n > 70" : "n < 10";
        const words = "What do we refund";
        improve(dir, small, { wrong_trials: [{ id: at.id, right: ["56"], words, why: "so" }] });
        again = cast.check(dir).text;
        return true;
      },
    };
    chat.until(() => expected.length === 2, script);
    expect(expected).toEqual(["99", value]);
    if (value === "99") expect(again).toMatch(/NOT DONE YET[^]*already, and it stands/);
    else expect(again).toMatch(/^OK/);
  });

  it("is scored without waiting for a first version that is still being made, which it may yet begin with", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start(standard);
    // The third of them comes to nothing the first time, and is the best one the second time.
    let tries = 0;
    const versions = () =>
      chat.current().jobs.filter((j: { step: string }) => /^more-/.test(j.step));
    const script: Script = {
      ...RUNS,
      files: (kind, nth) =>
        program(kind === "work" ? (nth === 3 ? "n < 10 || n > 30" : "true") : "n < 10"),
      act: ({ kind }, cast) => {
        if (kind !== "work" || (tries += 1) !== 4) return;
        cast.answer = "";
        return true;
      },
    };
    chat.until(() => Boolean(own(chat).first), script);
    expect(versions().at(-1)).toMatchObject({ state: "started" });
    chat.until(() => chat.current().told.includes("first"), script);
    expect(own(chat).chosen).toBeUndefined();
    chat.until(() => Boolean(own(chat).rounds?.length), script);
    expect(own(chat).chosen.passed).toHaveLength(4);
    expect(own(chat).rounds[0].from).toBe(versions().at(-1).step);
  });

  it("is made where nothing shows that anybody will look at it", () => {
    const beside: string[] = [];
    const dirs: string[] = [];
    const { chat } = evolve({
      act: ({ kind, dir }) => {
        if (kind !== "work") return;
        dirs.push(dir);
        beside.push(...fs.readdirSync(dir));
      },
    });
    expect(new Set(beside)).toEqual(new Set(["files", "message.md", "skill"]));
    for (const dir of dirs) {
      expect(path.dirname(dir)).toBe(path.dirname(chat.scratchpad));
      expect(fs.existsSync(dir)).toBe(false);
    }
    expect(chat.briefed.join()).not.toMatch(/evolve\/jobs\/\w+\/files/);
  });

  describe("when it passes nearly all open tests", () => {
    /** Only from ten to twelve does the first result go wrong. */
    const good: Partial<Script> = {
      first: 12,
      files: (kind) => program(kind === "work" ? "n < 13" : "n < 10"),
      breaks: [
        [trial(10.5), trial(11.25, "40")],
        [trial(10.75), trial(11.75), trial(10.5)],
      ],
    };
    const play = (script: Partial<Script> = {}) => {
      const chat = stage.session();
      chat.send(TASK);
      chat.start(standard);
      chat.until(() => own(chat).rounds?.[0]?.scored, { ...RUNS, ...good, ...script });
      return chat;
    };

    it("is improved on what others find when they try to break it, with the values somebody else worked out", () => {
      let open: { stdin: string[]; expected: { value: string }[] }[] = [];
      const chat = play({
        act: ({ kind, dir }) => {
          if (kind === "optimize") open = json(dir, "trials.json");
        },
      });
      const values = Object.fromEntries(open.map((t) => [t.stdin[0], t.expected[0]!.value]));
      // One of them had come to 40, and a third person settled it.
      expect(values).toMatchObject({ "10.5": "42", "10.75": "43", "11.25": "45", "11.75": "47" });
      expect(own(chat).found).toEqual({ handed: 4, disputed: 1, kept: 4 });
    });

    it("keeps the program and those findings from whoever writes the tests that decide", () => {
      const seen: string[] = [];
      const chat = play({
        act: ({ kind, dir }) => {
          if (kind !== "trials") return;
          for (const name of fs.readdirSync(dir))
            seen.push(name, fs.readFileSync(path.join(dir, name), "utf8"));
        },
      });
      expect(seen.join("\n")).not.toMatch(/calc\.mjs|10\.5|11\.25/);
      const run = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
      const sealed = json(run, "held-2.json").trials.map((t: Trial) => t.stdin[0]);
      expect(sealed).toHaveLength(74);
      for (const n of ["10.5", "10.75", "11.25", "11.75"]) expect(sealed).not.toContain(n);
    });

    it("does not count an input that comes out right as one that breaks it", () => {
      let told = "";
      const chat = play({
        act: ({ kind, dir }, cast) => {
          if (kind !== "break" || told) return;
          const trials = [trial(10.5), trial(50)];
          fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials, tried: "60" }));
          told = cast.check(dir).text;
          return true;
        },
      });
      expect(told).toMatch(/trials\[1\]: the program prints what you expect here/);
      // The other one, and what the second of them found.
      expect(own(chat).found.kept).toBe(2);
    });

    it("gets better without them when nobody can break it", () => {
      const chat = play({ breaks: [[], []] });
      expect(own(chat).found).toMatchObject({ kept: 0 });
      expect(own(chat).confirmations).toHaveLength(1);
    });
  });

  it("is no gain when it only knows the open tests; the next round gets the used ones and is held against new ones", () => {
    const open: string[][] = [];
    const { chat, report } = evolve({
      trials: [...authors(), ...authors(100)],
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const known = json(dir, "trials.json").map((t: { stdin: string[] }) => t.stdin[0]);
        if (open.push(known) > 1) return;
        expect(chat0().jobs.some((j: { step: string }) => /with/.test(j.step))).toBe(false);
        // What its author was shown or told the number of comes out right, and everything else wrong.
        const code = `([${known}].includes(n) || n > 299 ? n < 10 : n >= 10)`;
        fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.mjs.");
        fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [] }));
        fs.writeFileSync(path.join(dir, "files", "calc.mjs"), program(code)["calc.mjs"]);
        expect(cast.check(dir).text).toContain("OK");
        return true;
      },
    });
    const { confirmations } = chat.current().cases[0];
    expect(confirmations.map((c: { passed: boolean }) => c.passed)).toEqual([false, true]);
    expect(confirmations[0].tally).toMatchObject({ won: 0, of: 74 });
    expect(open[1]).toHaveLength(112);
    expect(chat.heard).toMatch(/On 74 new test inputs the improved result got 0 right/);
    expect(prop(report, "rejected")[0].reason).toContain("too few for a gain");
    expect(prop(report, "outcome")).toBe("improved");
  });
  const chat0 = () => {
    const [id] = fs.readdirSync(path.join(stage.agentDir, "scratchpad"));
    return json(path.join(stage.agentDir, "scratchpad", id!), "EVOLVE.json");
  };

  it("is no gain where too few tests are agreed on to tell it from chance", () => {
    const doubtful = (n: number) => n % 1 === 0 && n % 5 !== 0;
    const { chat, report } = evolve({
      solve: ([line]) => (doubtful(Number(line)) ? null : right(Number(line))),
    });
    expect(chat.current().cases[0].confirmations).toBeUndefined();
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(details(report)).toContain("Too few tests could be agreed on");
    expect(stage.version()).toBe(4);
  });

  it("that gets more right is the better one even if both read alike and a judge ranks by chance", () => {
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "judge" || !fs.existsSync(path.join(dir, "measured.json"))) return;
        const counts = json(dir, "measured.json");
        cast.ranks = Object.keys(counts).sort((a, b) => counts[b].failed - counts[a].failed);
      },
    });
    expect(chat.current().cases[0].confirmations).toHaveLength(1);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("is not handed over when a judge finds it worse in what no test shows", () => {
    const { chat, report } = evolve({ confirms: [0, -6] });
    const [asked] = chat.current().cases[0].confirmations;
    expect(asked).toMatchObject({ passed: false, tally: { lost: 0 } });
    expect(prop(report, "rejected")[0].reason).toContain("Two fresh judges did not both");
    expect(report).not.toContain("quality 16 improved");
  });

  it("is worth the share of tests it passes, whatever the judges think, and that is most of its points", () => {
    const { report } = evolve();
    const { passed, total: all } = prop(report, "trials");
    expect(all).toBe(74);
    expect(row(report, "Amount")).toMatchObject({ max: 42, measured: true });
    expect(row(report, "Amount").values[0]).toBeCloseTo((42 * passed[0]) / all, 1);
    expect(marks(report)).toEqual({
      Total: "",
      Amount: "measured",
      Dates: "judged",
      Proof: "judged",
      "Next step": "judged",
      Risk: "judged",
    });
    expect(details(report)).toMatch(/run on test inputs[^]*: Amount\./);
  });

  it("is handed over with what it passes when the user stops before the gain is confirmed", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start(standard);
    chat.until(() => chat.current().cases[0].asking, RUNS);
    chat.sendPlain("Enough now");
    chat.stopAll();
    chat.endTurn("Stopped.");
    expect(chat.said.at(-1)).toMatch(
      /improved[^]*it passes 38 of 38 tests, the first one \d+; the gain is not confirmed/,
    );
  });

  it.each([
    ["is a fact running it does not show", factual[1]!, 2],
    ["is only a matter of taste", criteria[1]!, 0],
  ])("needs a key conclusion beside its trials where the rest %s", (_, dates, wanted) => {
    let keys = 0;
    stage
      .session()
      .evolve(
        TASK,
        { ...RUNS, act: ({ kind }) => void (keys += kind === "key" ? 1 : 0) },
        { context: "", criteria: [standard.criteria[0]!, dates, ...criteria.slice(2)] },
      );
    expect(keys).toBe(wanted);
  });

  it("does not count a trial that nobody else can confirm", () => {
    const [mine, ...others] = authors();
    const { chat } = evolve({
      trials: [[trial(0.25, "77"), ...mine!.slice(1)], ...others],
      solve: ([line], proposed) => (proposed ? null : right(Number(line))),
    });
    const { written, kept } = chat.current().cases[0].trials;
    expect(written - kept).toBe(1);
  });

  it("counts a disputed trial with the value a third person arrives at", () => {
    const [mine, ...others] = authors();
    const { chat } = evolve({
      trials: [[trial(0.25, "77"), ...mine!.slice(1)], ...others],
    });
    const { written, kept } = chat.current().cases[0].trials;
    expect(written - kept).toBe(0);
  });

  it("is judged by readers when the authors agree on too little, and nothing is called measured", () => {
    const { report } = evolve({
      solve: () => null,
      // Then every reader thinks up trials of its own, as for any program.
      act: ({ kind, dir }) => {
        if (kind !== "review" && kind !== "judge") return;
        const tests = Array.from({ length: 10 }, () => ({ input: "1", expected: "3" }));
        fs.writeFileSync(path.join(dir, "tests.json"), JSON.stringify({ tests }));
        stage.check(dir);
        const file = path.join(dir, kind === "review" ? "review.json" : "scores.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const t of sheet.tests) for (const l of "ABCDEFGH") if (l in t) t[l] = true;
        for (const t of sheet.tests) if ("pass" in t) t.pass = true;
        fs.writeFileSync(file, JSON.stringify(sheet));
      },
    });
    expect(report).not.toMatch(/trials=|"measured"|test inputs/);
    expect(row(report, "Amount")).toMatchObject({ judged: true });
  });

  it("shows a reviewer what a trial without a fixed value printed, its errors and exit status included", () => {
    const [mine, ...others] = authors();
    const says = mine!.slice(0, 2).map(({ expect: _, ...rest }) => ({
      ...rest,
      statement: "It says that this is no number and fails.",
    }));
    let shown = "";
    evolve({
      trials: [[...says, ...mine!.slice(2)], ...others],
      files: () => ({ "calc.mjs": `console.error("no number"); process.exit(3);` }),
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const { checks } = json(dir, "review.json");
        shown ||= Object.values<any>(checks)
          .map((c) => c.output ?? "")
          .join("");
      },
    });
    expect(shown).toMatch(/no number[^]*exit status 3/);
  });

  it("gets no cause that gives a trial away", () => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "review" || told) return;
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const check of Object.values<any>(sheet.checks))
          Object.assign(check, { pass: true, why: "ok" });
        sheet.causes = Array.from({ length: 50 }, (_, i) => i + 10).map(
          (n) => `For the input ${n} it should print ${n * 4}.`,
        );
        Object.assign(sheet.improve, { criterion: 3, what: "x", evidence: "y", matters: false });
        sheet.spare = [];
        sheet.unsupported = [];
        fs.writeFileSync(file, JSON.stringify(sheet));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("repeats the input or a figure of a trial");
  });

  it.each([
    ["a value that already stands in the input", "9", "already stands in the input"],
    ["a description of the output", "(empty)", "cannot be a description"],
  ])("has no trial that expects %s", (_, value, refusal) => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "trials" || told) return;
        const trials = [trial(9, value), ...authors()[0]!.slice(1)];
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain(refusal);
  });

  it("is not tried on easy input alone", () => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "trials" || told) return;
        const trials = authors()[0]!.map(({ hard: _, ...easy }) => easy);
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("Replace easy trials by such ones");
  });
});

describe("an answer that is a program", () => {
  const files = () => ({ "bot.py": "print('hi')" });
  const trials = (n: number) =>
    JSON.stringify({
      tests: Array.from({ length: n }, (_, i) => ({ input: `${i}`, expected: "x" })),
    });

  it("is handed over only when the reviewer has thought up trials for it", () => {
    const chat = stage.session();
    let told = "";
    chat.evolve(TASK, {
      first: 16,
      alone: true,
      files,
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        told = stage.check(dir).text;
        expect(fs.readdirSync(dir)).not.toContain("work");
        return true;
      },
    });
    expect(told).toContain("write 10 trials or more");
  });

  it("cannot have full marks when it failed one of them", () => {
    let told = "";
    stage.session().evolve(TASK, {
      first: 16,
      alone: true,
      files,
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        fs.writeFileSync(path.join(dir, "tests.json"), trials(10));
        stage.check(dir);
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        sheet.tests.forEach((t: Record<string, unknown>, i: number) => (t.pass = i > 0));
        for (const row of Object.values<any>(sheet.checks))
          Object.assign(row, { pass: true, why: "ok" });
        Object.assign(sheet.improve, { criterion: 3, what: "x", evidence: "y", matters: false });
        sheet.spare = [];
        sheet.unsupported = [];
        fs.writeFileSync(file, JSON.stringify(sheet));
        told = stage.check(dir).text;
        return true;
      },
    });
    expect(told).toContain("failed a trial, but every check is true");
  });
});

describe("the key conclusion of a result that cannot be run", () => {
  const found = (value: string, more = {}) => [
    { words: "What do we refund", what: "the refund", value, ...more },
  ];
  const AGREED = [found("60"), found("60")];
  const setup = { context: "", criteria: factual };
  /** Everything about the first result is fine except what it concludes. */
  const WRONG_AT_FIRST: Script = {
    first: 12,
    rounds: [12],
    alone: true,
    key: AGREED,
    concludes: (kind) => (kind === "work" ? "40" : "60"),
  };
  const evolve = (script: Script) => stage.session().evolve(TASK, script, setup);

  it("costs an answer that misses it the whole criterion, however good the rest is", () => {
    const report = evolve({
      ...WRONG_AT_FIRST,
      concludes: (kind) => (kind === "work" ? "40" : "60"),
    });
    expect(row(report, "Amount").values).toEqual([0, 30]);
    expect(total(report)).toEqual([53, 83]);
    expect(above(report)).toContain("They get 60 back.");
    expect(details(report)).toContain("came to the same");
    expect(report).not.toContain("Do not rely on");
  });

  it("has to be right in the improved result, and the user is warned while it is not", () => {
    const report = evolve({ ...WRONG_AT_FIRST, first: 8, rounds: [12], concludes: () => "40" });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(above(report)).toContain(
      "Do not rely on the result above:** worked out separately, it comes to this: They get 60 back.",
    );
    expect(stage.version()).toBe(4);
  });

  it("is settled by a third where the two differ", () => {
    const report = evolve({
      ...WRONG_AT_FIRST,
      key: [found("40"), found("60")],
      settlesKey: "60",
    });
    expect(above(report)).toContain("They get 60 back.");
    expect(details(report)).toContain("where they differed, a third decided");
    expect(row(report, "Amount").values).toEqual([0, 30]);
  });

  it.each<[string, Script]>([
    ["the third cannot decide either", { key: [found("40"), found("60")], settlesKey: null }],
    [
      "nobody opened the page it is said to stand on",
      { key: Array(2).fill(found("60", { source: "page", ref: "https://law.example/12" })) },
    ],
  ])("earns nothing and is called open when %s", (_, script) => {
    const report = evolve({ ...script, first: 16, rounds: [16], concludes: () => "60" });
    expect(above(report)).toContain("could not be settled from your message alone");
    expect(details(report)).toContain("so it earned no points: the refund.");
    expect(row(report, "Amount")).toMatchObject({ unverified: true });
    expect(row(report, "Amount").values[0]).toBeLessThan(30);
  });

  it("is worked out without the standard, a result or each other, and frozen before a result is opened", () => {
    const order: string[] = [];
    evolve({
      ...WRONG_AT_FIRST,
      act: ({ kind, dir, brief, task }) => {
        if (task > 0) return;
        order.push(kind);
        if (kind !== "key" && kind !== "agree") return;
        expect(brief).not.toMatch(/the fee is right|names the rule|quality/);
        const files = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
        expect(files.join()).not.toMatch(/the fee is right|names the rule|quality/);
      },
    });
    expect(order.indexOf("review")).toBeGreaterThan(order.indexOf("agree"));
  });

  it("corrects a standard that asks for something else, and the report says so", () => {
    const seen: string[] = [];
    const report = evolve({
      ...WRONG_AT_FIRST,
      corrects: {
        "1a": { verdict: "rewrite", text: "the whole refund is right" },
        "2b": { verdict: "drop" },
      },
      act: ({ kind, brief }) => void (kind === "judge" && seen.push(brief)),
    });
    for (const brief of seen) {
      expect(brief).toContain("the whole refund is right");
      expect(brief).not.toMatch(/the amount is right|the limit is right/);
    }
    expect(details(report)).toMatch(/wording of the scoring was corrected[^]*: Amount, Dates\./);
  });

  it("reaches the user as the sentence of whoever settled it, and that one is sent back when it says something else", () => {
    // The script asks once; after that the values it settled speak for themselves.
    const report = evolve({ ...WRONG_AT_FIRST, says: "They get 75 back." });
    expect(above(report)).toContain("the refund: 60.");
    expect(report).not.toContain("75 back");
  });

  it("stands above the card with the gain and nothing else; how it was checked is folded away", () => {
    const report = evolve(WRONG_AT_FIRST);
    expect(above(report)).toMatch(/^\*\*Your result went from [^.]*\.\*\* They get 60 back\.$/);
    expect(above(report)).not.toMatch(/subagent|judge|standard|criteri|Skill/);
    expect(details(report)).toMatch(/subagents[^]*judges/);
  });

  it("is not told to the optimiser, and the lesson may not name it", () => {
    let told = "";
    evolve({
      ...WRONG_AT_FIRST,
      key: [found("61,234"), found("61,234")],
      concludes: (kind) => (kind === "work" ? "40" : "61,234"),
      act: ({ kind, dir, brief }) => {
        if (kind === "optimize") {
          const files = ["job.json", "faults.json", "answer.md"];
          const all = files.map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join();
          expect(`${brief}${all}`).not.toContain("61,234");
          expect(all).toContain("conclusion is right: the refund");
        }
        if (kind !== "lesson" || told) return;
        const { meta, text } = skillLesson("refund-dates", `${skillLesson().text} It is 61234.`);
        fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify(meta));
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("repeats figures of this one case");
  });

  it("ends the run when it was edited on disk", () => {
    const chat = stage.session();
    chat.evolve(
      TASK,
      {
        ...WRONG_AT_FIRST,
        act: ({ kind }) => {
          if (kind !== "review") return;
          const dir = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
          const file = path.join(dir, "key.json");
          fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("60", "40"));
        },
      },
      setup,
    );
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(stage.version()).toBe(4);
  });

  it("may not be the opinion of one: words nobody wrote and a value neither found are sent back", () => {
    const told: Record<string, string> = {};
    evolve({
      ...WRONG_AT_FIRST,
      act: ({ kind, dir }) => {
        if (told[kind] || (kind !== "key" && kind !== "agree")) return;
        const mine = { ...AGREED[0]![0]!, how: "so", source: "task", ref: "" };
        const value =
          kind === "key"
            ? { conclusions: [{ ...mine, words: "the amount still open" }] }
            : { conclusions: [{ ...mine, value: "50", from: { A: 1, B: 1 } }], left_out: [] };
        fs.writeFileSync(path.join(dir, "key.json"), JSON.stringify(value));
        told[kind] = stage.check(dir).text;
      },
    });
    expect(told.key).toContain("copied from the request");
    expect(told.agree).toContain("not what both found");
  });
});

describe("a judge who sets a verdict against his own reason", () => {
  it("reads both side by side once, and what he corrects counts", () => {
    const told: string[] = [];
    const report = stage.session().evolve(TASK, { ...BETTER, slips: { check: "3a", told } });
    expect(told[0]).toMatch(/do NOT hold:[^]*[AB], 3a: compared[^]*these hold:/);
    expect(prop(report, "outcome")).toBe("improved");
    expect(total(report)).toEqual([67, 83]);
  });
});

describe("a fact nobody could check", () => {
  const PAGE = "https://law.example/rule-12";
  /** A first result that is fine, whose reviewers say where they have their facts from. */
  const evolve = (source: string, ref: string, opened?: [string, string]) => {
    const chat = stage.session();
    if (opened) chat.onStart = (session) => chat.childTrace(session, ...opened);
    const script = { first: 16, rounds: [null], alone: true, source: { source, ref } };
    return chat.evolve(TASK, script, { context: "", criteria: factual });
  };

  it("earns no points, and the card says of which row", () => {
    const report = evolve("none", "");
    expect(prop(report, "outcome")).not.toBe("kept");
    expect(row(report, "Amount")).toMatchObject({ unverified: true });
    expect(row(report, "Total")).not.toHaveProperty("unverified");
  });

  it("is one whose page the reviewer names but never opened", () => {
    expect(row(evolve("page", PAGE), "Amount")).toMatchObject({ unverified: true });
  });

  it("is not one whose page the reviewer read through the site's own interface", () => {
    const id = "ff8080816fbc57c10170";
    const read: [string, string] = [`curl https://law.example/api/text?id=${id}`, "x".repeat(200)];
    const report = evolve("page", `https://law.example/detail?id=${id}（第二十四条）`, read);
    expect(prop(report, "outcome")).toBe("kept");
  });

  it("is not one whose page the reviewer did open", () => {
    const report = evolve("page", PAGE, [`curl ${PAGE}`, "x".repeat(200)]);
    expect(prop(report, "outcome")).toBe("kept");
  });
});

describe("the frozen standard", () => {
  const planned = [{ ...factual[0]!, run: true }, ...criteria.slice(1)];

  it.each([
    [
      TASK,
      "| Criterion | Points | Planned basis |",
      "| Amount | 42 | tests |",
      "| Dates | 28 | judges |",
    ],
    [
      "顾客退三件商品，一共退多少钱？",
      "| 标准 | 分值 | 计划依据 |",
      "| Amount | 42 | 测试 |",
      "| Dates | 28 | 评委 |",
    ],
  ])(
    "is given to the main Agent to show, with what each part will be scored by: %s",
    (task, ...rows) => {
      const chat = stage.session();
      chat.send(task);
      const printed = chat.begin({ context: "", criteria: planned });
      for (const line of rows) expect(printed).toContain(line);
    },
  );

  it("is worth half for what must be right and half for the rest, whatever points it came with", () => {
    const chat = stage.session();
    chat.send(TASK);
    const easy = criteria.map((c) => ({ ...c, points: c.levels ? 5 : 45 }));
    chat.begin({ context: "", criteria: easy });
    const points = chat.current().rubric.criteria.map((c: { points: number }) => c.points);
    expect(points).toEqual([25, 25, 17, 16, 17]);
  });

  it("is refused without parts in levels, and can then be corrected", () => {
    const chat = stage.session();
    chat.send(TASK);
    const plain = criteria.map(({ levels, ...c }) => ({ ...c, checks: c.checks ?? levels }));
    expect(chat.begin({ context: "", criteria: plain })).toContain(
      "needs 3 criteria with `levels`",
    );
    expect(chat.begin()).toContain("Show the user");
  });

  it("is the user's own where he gave scoring rules", () => {
    const chat = stage.session();
    chat.send(`${TASK} Score it: 70 for the amount, 20 for the date, 10 for the tone.`);
    const own = [70, 20, 10].map((points, i) => ({
      name: `Rule ${i}`,
      points,
      checks: ["as the user said"],
      given: true,
    }));
    const short = own.map((c) => ({ ...c, points: 10 }));
    expect(chat.begin({ context: "", criteria: short })).toContain("must add up to 100");
    expect(chat.begin({ context: "", criteria: own })).toContain("| Rule 0 | 70 |");
  });

  it("is refused when it names a result nobody has worked out yet", () => {
    const chat = stage.session();
    chat.send("Three payments of 0.8万 are planned. What do we owe, in 90 days?");
    const guess = (check: string) => ({
      context: "",
      criteria: [{ ...criteria[0]!, checks: [check] }, ...criteria.slice(1)],
    });
    expect(chat.begin(guess("the total is 24,000"))).toContain("name 24000");
    // What the user said may be named, however it is written.
    expect(chat.begin(guess("8000 a payment, due in 90 days, is used"))).toContain("Show the user");
  });

  it("takes nothing from the main Agent as context of a first message", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.begin({ context: "The answer is surely 40.", criteria });
    expect(chat.current().context).toBe("");
  });

  it("cannot be replaced once the run has begun", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.begin();
    const before = chat.current().rubric;
    const easier = criteria.map((c) => ({ ...c, points: 25 }));
    expect(chat.begin({ context: "", criteria: easier })).toContain("Not accepted");
    expect(chat.current().rubric).toEqual(before);
  });

  it("ends the run without an upgrade when it was edited on disk", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const run = chat.current();
    run.rubric.criteria[0].points = 100;
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), JSON.stringify(run));
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(stage.version()).toBe(4);
  });
});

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
  /** The start, the first result, its score, the rounds, the better result, what became of the version. */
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
    expect(chat.said).toHaveLength(5 + rounds);
    expect(chat.asked).toBe(4 + rounds);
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

  it("begins with telling the user that he can go on talking", () => {
    const chat = stage.session();
    chat.send(TASK);
    expect(chat.begin()).toContain("he can keep talking to you");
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
        const json = JSON.stringify(meta, null, 2)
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

describe("stopping", () => {
  /** A run up to the point where the first round is under way. */
  const midway = () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.current().phase === "optimize", BETTER);
    return chat;
  };

  it("the turn that works on the run ends the run, and the Agent is as before", () => {
    const before = stage.bytes();
    const chat = midway();
    chat.onStart = () => void (chat.cut ||= chat.started.at(-1) === "Confirm the gain");
    chat.until(() => chat.current().status !== "running", BETTER);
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
  const STAGES: [string, (run: Run) => boolean, RegExp][] = [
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
      "while the gain is being confirmed",
      (r) => r.cases[0].asking,
      /quality 12 improved[^]*best result so far \(83 points, the first one had 67; the gain is not confirmed\)/,
    ],
    ["while the lesson is being tried", (r) => r.handover?.shown, /^You stopped the run; you keep/],
  ];
  it.each(
    STAGES.flatMap(([when, is, says]) => [
      [when, "one", is, says] as const,
      [when, "all", is, says] as const,
    ]),
  )(
    "%s, %s of its subagents by hand hands over the best result so far, and the user can go on",
    (_, many, is, says) => {
      const before = stage.bytes();
      const chat = stage.session();
      chat.send(TASK);
      chat.start();
      chat.until(() => is(chat.current()), BETTER);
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
    chat.until(() => chat.current().cases[0].asking, BETTER);
    const started = chat.started.length;
    chat.sendPlain("That is enough, no more of this");
    chat.stopAll();
    chat.endTurn("Stopped.");
    expect(chat.said.at(-1)).toMatch(/quality 12 improved[^]*best result so far/);
    expect(chat.started).toHaveLength(started);
    expect(chat.event).toMatchObject({ status: "stopped" });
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

describe("subagents that do not do their part", () => {
  it("one that ends without a result is started again, once", () => {
    let lost = 1;
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "review" && lost-- > 0 });
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("a step that fails twice ends the run in words, with no result card and no change", () => {
    const before = stage.bytes();
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "review" });
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.event).not.toHaveProperty("outcome");
    expect(chat.said.join()).not.toContain("outcome=");
    expect(stage.bytes()).toEqual(before);
  });

  it("a model whose subagents never wait for their part does not start them for ever", () => {
    const chat = stage.session();
    chat.impatient = true;
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.started.length).toBeLessThan(30);
    expect(stage.version()).toBe(4);
  });

  it("fewer of them than asked for still get the run to its end", () => {
    const chat = stage.session();
    chat.room = 4;
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("one that may not be started ends the run in words, and it is tried only once", () => {
    const chat = stage.session();
    chat.refusal = "[denied by the user]";
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.current().reason).toContain("denied by the user");
    expect(stage.version()).toBe(4);
  });

  it("the work of one that looked into another's folder does not count", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childTrace(job.session, `cat ${path.dirname(job.dir)}/*/files/bot.py`);
    chat.step(BETTER);
    const works = chat.current().jobs.filter((j: { step: string }) => j.step === "base");
    expect(works.map((j: { state: string }) => j.state)).toEqual(["void", "started"]);
  });

  it("nor does the work of one that looked into a folder of an earlier run", () => {
    const chat = stage.session();
    chat.evolve(TASK, BETTER);
    const old = chat.current().jobs[0].dir;
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working].find(([id]) => chat.kindOf(id) === "work")!;
    chat.childTrace(job.session, `cat ${old}/answer.md`);
    chat.step(BETTER);
    const states = chat
      .current()
      .jobs.filter((j: { session: string }) => j.session === job.session)
      .map((j: { state: string }) => j.state);
    expect(states).toEqual(["void"]);
  });

  it("nor does a try at another task by one that read the finished result in the Workspace", () => {
    const rules = Array.from(
      { length: 8 },
      (_, i) => `Rule ${i} of its own, which nobody else would write like that.`,
    );
    const chat = stage.session();
    let read = false;
    chat.evolve(TASK, {
      ...BETTER,
      files: () => ({ "rules.txt": rules.join("\n") }),
      opens: (dir, kind) => {
        if (read || kind !== "work" || !chat.current().delivered) return;
        read = true;
        const { session } = [...chat.working.values()].find((w) => w.dir === dir)!;
        chat.childTrace(session, "cat rules.txt", rules.join("\n"));
      },
    });
    const voided = chat.current().jobs.filter((j: { state: string }) => j.state === "void");
    expect(voided.map((j: { why: string }) => j.why)).toEqual(["opened what was closed to it"]);
    expect(chat.event).toMatchObject({ status: "done" });
  });

  it("the work of one that mistyped its own folder's name counts", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childTrace(job.session, `rm -rf ${job.dir.slice(0, -2)}`);
    chat.step(BETTER);
    const works = chat.current().jobs.filter((j: { step: string }) => j.step === "base");
    expect(works.map((j: { state: string }) => j.state)).toEqual(["done"]);
  });
});

describe("after an upgrade", () => {
  const undoOf = (report: string) => sends(report, "Undo this upgrade");
  const named = (name: string): Script => ({ ...BETTER, lesson: skillLesson(name) });

  it.each([true, false])("undo takes the lesson and the version back, mode on: %s", (mode) => {
    const before = stage.bytes();
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(chat.press(undoOf(report), { mode })).toContain("back at version 4");
    expect(stage.bytes()).toEqual(before);
  });

  it("undo works where the Agent never heard of the mode", () => {
    const report = stage.session("s1").evolve(TASK, BETTER);
    expect(stage.session("s2").press(undoOf(report))).toContain("back at version 4");
    expect(stage.version()).toBe(4);
  });

  it("undo from an older report leaves the later version alone and says why", () => {
    const [first, second] = ["first", "second"].map((name) =>
      stage.session(name).evolve(`${TASK} Case ${name}.`, named(name)),
    );
    const before = stage.bytes();
    const chat = stage.session("s3");
    expect(chat.press(undoOf(first!))).toContain("moved on from version 5 to version 6");
    expect(stage.bytes()).toEqual(before);
    // One by one, the latest first, both can be taken back.
    expect(chat.press(undoOf(second!))).toContain("back at version 5");
    expect(chat.press(undoOf(first!))).toContain("back at version 4");
  });

  it("undo of an upgrade already taken back leaves the new version of that number alone", () => {
    const chat = stage.session();
    const first = chat.evolve(TASK, named("first"));
    chat.press(undoOf(first));
    chat.evolve(`${TASK} Again.`, named("second"));
    expect(stage.version()).toBe(5);
    const before = stage.bytes();
    expect(chat.press(undoOf(first))).toContain("already taken back");
    expect(stage.bytes()).toEqual(before);
  });

  // The report's card tells from what the command printed whether its button did its work, and
  // knows its own button by the run in it (`tookBack` in packages/ui).
  it("undo prints what the report's card goes by", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(undoOf(report)).toContain(stage.records()[0]!.run);
    expect(chat.press(undoOf(report))).toMatch(/^Undone: /);
    expect(chat.press(undoOf(report))).toMatch(
      /^Nothing was undone: .*\balready taken back on \d{4}-\d{2}-\d{2}/,
    );
  });

  it("undo that does not say which upgrade is meant changes nothing and asks", () => {
    const chat = stage.session();
    chat.evolve(TASK, BETTER);
    expect(chat.press("Undo this upgrade")).toContain("Ask the user");
    expect(stage.version()).toBe(5);
  });

  it("nothing is added to other messages while the mode is off", () => {
    expect(stage.session().sendPlain("Undo this upgrade of my database, please")).toBe("");
  });

  it("undo leaves a Skill the user edited since, and says so", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    stage.write("skills/refund-dates/SKILL.md", "my own text");
    expect(chat.press(undoOf(report))).toContain("skills/refund-dates/SKILL.md");
    expect(stage.read("skills/refund-dates/SKILL.md")).toBe("my own text");
    expect(stage.version()).toBe(4);
  });

  it("a run that rewrites the same Skill has to pass the exam the Skill was accepted with", () => {
    const lesson = (text: string) => ({
      ...BETTER,
      lesson: skillLesson("refund-dates", text),
    });
    const method = skillLesson().text;
    stage.session("s1").evolve(TASK, lesson(method));
    // The first task of the other run is what the Skill was tried on, whatever comes up now.
    const report = stage.session("s2").evolve("Same kind, other goods. What do we refund?", {
      ...lesson(`${method} Then do it once more.`),
      without: [3],
    });
    expect(prop(report, "check")).toMatchObject({ name: "Another refund 1", from: 40 });
    expect(stage.records().at(-1)!.exam.title).toBe("Another refund 1");
    expect(stage.version()).toBe(6);
  });

  it("the next report says how many files were changed without a test", () => {
    stage.session("s1").evolve(TASK, BETTER);
    stage.write("AGENTS.md", "# Notes\nedited by hand\n");
    const report = stage.session("s2").evolve(TASK, STUCK);
    expect(prop(report, "untested")).toBe(1);
  });

  it("what the user says the standard missed becomes a rule of the next run on the same task", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    const send = sends(report, "Add to the standard");
    const context = chat.send(`${send}say when the money arrives`);
    expect(context).toContain('"mandatory": true');
    expect(context).toContain("the amount is right");
    chat.begin();
    expect(chat.current().request).toContain(TASK);
    expect(chat.current().request).toContain("say when the money arrives");
  });
});

it("speaks Chinese to a Chinese request", () => {
  const chat = stage.session();
  const report = chat.evolve("顾客退三件商品，一共退多少钱？", BETTER);
  expect(report).toContain("**你的结果从 67 分提高到 83 分（满分 100）**。");
  expect(report).toContain("新对话现在就使用新版本，这个对话在下一次压缩上下文之后使用。");
  const undo = sends(report, "撤销这次升级", "zh");
  expect(chat.press(undo)).toContain("back at version 4");
});
