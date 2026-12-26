/**
 * Who is started when: one subagent for one job that can be done, as many at once as there are
 * places, whatever order they come home in. And what becomes of a run in which somebody does not
 * start, hangs or never comes home.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, SLOW, TASK, onStage, prop, stage } from "./play";
import { authors, program, RUNS, standard } from "./program";
import { type Chat, criteria, type Script } from "./stage";
import { type Order, Timed } from "./timed";

vi.setConfig(SLOW);
onStage();

/** A program whose first gain is refused and whose task has a second of its kind: the longest way. */
const aProgram = (): Script => {
  let rounds = 0;
  return {
    ...RUNS,
    alone: false,
    trials: [...authors(), ...authors(100)],
    confirms: [-6, 0, 0, 0],
    files: (kind) => {
      if (kind === "work") return program("yes");
      return program(kind === "optimize" && (rounds += 1) === 1 ? "n < 10 || n > 170" : "n < 10");
    },
  };
};

const play = (order: Order, script = aProgram(), setup: object = standard) => {
  const chat = new Timed(stage, "s1").in(order);
  fs.writeFileSync(chat.users, "his own");
  chat.evolve(TASK, script, setup);
  return chat;
};

/** Seconds by step of two paid runs. The first stood still behind these ends, the second gave up. */
const RECORDED = {
  first: {
    ...{ base: 433, "more-1": 558, "more-2": 692, "more-3": 478, "key-1": 7, "key-2": 7 },
    ...{ "inputs-1": 77, "inputs-2": 82, "inputs-3": 57, "trials-1": 126, "trials-2": 99 },
    ...{ "solve-1": 19, "solve-2": 22, "review-1": 101, "review-2": 99, "pick-1": 7 },
    ...{ "guard-trials-1": 117, "guard-trials-2": 78, "guard-trials-3": 98 },
    ...{ "guard-solve-1": 23, "guard-solve-2": 27, "decide-1": 70, "decide-2": 171 },
    ...{ "case-1": 26, "case-1-trials-1": 107, "case-1-trials-2": 78, "case-1-solve-2": 29 },
    ...{ "trials-5": 77 },
  },
  second: {
    ...{ base: 575, "more-1": 701, "more-2": 415, "more-3": 645, "key-1": 7, "key-2": 8 },
    ...{ "trials-1": 100, "trials-2": 91, "solve-1": 48, "solve-2": 28 },
    ...{ "review-1": 105, "review-2": 83 },
    ...{ "case-1": 81, "case-1-key-1": 5, "case-1-key-2": 6 },
  },
};

/** The standard of a task whose result judges score. */
const judged = { context: "", criteria };

// Whether a gain is found in its time depends on the speeds, so a report of either kind will do.
describe("a run comes to its end in any order its subagents come home", () => {
  it.each(Object.entries(RECORDED))("in that of the %s recorded run", (_, times) => {
    expect(play({ seed: 1, times }).event).toMatchObject({ status: "done" });
  });

  /** ORDERS=200 plays that many of each kind. */
  const seeds = Array.from({ length: Number(process.env.ORDERS) || 2 }, (_, i) => i + 1);

  it.each(seeds)("in one drawn at random, number %i", (seed) => {
    const chat = play({ seed });
    expect(chat.event).toMatchObject({ status: "done" });
    // Nobody was started for nothing.
    const { crew, jobs } = chat.current();
    expect(crew).toHaveLength(jobs.filter((j: { session?: string }) => j.session).length);
  });

  it.each(seeds)(
    "with starts refused, subagents that hang, a model out of reach and servers shut down, number %i",
    (seed) => {
      const order = { seed, refused: 0.1, hangs: 0.04, unreached: 0.05, shutDowns: 0.02 };
      const chat = seed % 2 === 1 ? play(order) : play(order, BETTER, judged);
      expect(chat.current().status).not.toBe("running");
      // He reads how it went, or that it ended early and what he has from it: his task at the least.
      const { delivered, told } = chat.current();
      if (delivered || told.includes("result") || told.includes("first"))
        expect(chat.said.at(-1)).toMatch(/<Evolution|no report follows/i);
      else expect(chat.heard).toContain("do his task yourself");
      expect(chat.current().reported).toBe(true);
    },
  );
});

describe("a start that is refused", () => {
  const ROOM =
    "[run_subagent error: too many background subagents; poll or finish existing ones first]";

  it("is tried again a little later, and the run goes on from there", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.refusal = ROOM;
    chat.start();
    expect(chat.working.size).toBe(0);
    chat.refusal = "";
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("ends the run after some minutes when nobody can be started, and the user reads why", () => {
    const chat = stage.session();
    chat.refusal = ROOM;
    chat.send(TASK);
    chat.start();
    const { asked } = chat;
    chat.pass(600);
    expect(chat.current()).toMatchObject({ status: "failed", why: "starts" });
    expect(chat.heard).toMatch(
      /because its subagents could not be started, before there was a result\.[^]*do his task yourself/,
    );
    // The waits get longer from one to the next.
    expect(chat.asked - asked).toBeLessThan(8);
    expect(stage.version()).toBe(4);
  });
});

describe("a run in which nothing happens any more", () => {
  /** Plays on until something is the case; then everybody at work falls silent for good. */
  const silent = (is: (run: Record<string, any>) => boolean, script = BETTER) => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => is(chat.current()), script);
    return chat;
  };

  it("has the work of whoever hangs done over by somebody else, and disturbs nobody beside him", () => {
    const chat = silent((run) => run.phase === "optimize");
    const [lost] = [...chat.working.keys()];
    const { session } = chat.working.get(lost!)!;
    // The others are at work the whole time and just do not get through.
    const others = [...chat.working.keys()].slice(1);
    for (let i = 0; i < 14; i += 1) {
      for (const id of others) chat.childTrace(chat.working.get(id)!.session, "ls");
      chat.pass(60);
    }
    const run = chat.current();
    const step = run.jobs.find((j: { session: string }) => j.session === session).step;
    const tries = run.jobs.filter((j: { step: string }) => j.step === step);
    expect(tries.map((j: { state: string }) => j.state)).toEqual(["void", "started"]);
    for (const id of others) expect(chat.working.has(id)).toBe(true);
    chat.working.delete(lost!);
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("is not over while somebody gets on, though the next task hangs time and again", () => {
    const times = { base: 100, "review-1": 60, "review-2": 60, "round-1": 1800 };
    const chat = play({ seed: 1, times, hangsAt: "case-1" }, BETTER, judged);
    expect(chat.event).toMatchObject({ status: "done" });
    expect(chat.said.join()).toContain("quality 12 improved");
  });

  it("has a try at a harder task made once more when it comes to nothing", () => {
    const chat = stage.session();
    let lost = 0;
    const report = chat.evolve(TASK, {
      ...BETTER,
      first: 16,
      without: [16, 8],
      act: ({ kind, dir }) => {
        const id = path.basename(dir).replace(/^task-/, "");
        const { step } = chat.current().jobs.find((j: { id: string }) => j.id === id);
        return kind === "work" && step === "case-2-without-1" && (lost += 1) === 1;
      },
    });
    expect(lost).toBe(2);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("takes no try from a step whose subagent went with the server", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    // It is down for hours, and everybody who was at work is gone.
    chat.loseAll();
    stage.ahead += 5 * 3600_000;
    chat.wake();
    chat.pass(700);
    // Whoever does the task then fails once as well.
    let failed = 0;
    chat.play({ ...BETTER, act: ({ kind }) => kind === "work" && (failed += 1) === 1 });
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("goes on without the task for a lesson when that comes to nothing, and hands over the better result", () => {
    const chat = stage.session();
    // Nobody who does that task ever hands anything in.
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        const id = path.basename(dir).replace(/^task-/, "");
        const { step } = chat.current().jobs.find((j: { id: string }) => j.id === id);
        return kind === "work" && /without/.test(step);
      },
    });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(chat.said.join()).toContain("quality 12 improved");
    expect(stage.version()).toBe(4);
  });

  it("ends by itself, and the user reads that the first result stands, where it is and how to go on", () => {
    const script: Script = { ...BETTER, files: () => ({ "note.txt": "first" }) };
    const chat = silent((run) => run.told.includes("first"), script);
    // Whoever is started from here on gives no sign of life.
    chat.pass(1500);
    expect(chat.current()).toMatchObject({ status: "failed", why: "silent" });
    const last = chat.said.at(-1)!;
    expect(last).toMatch(/^The run ended early, because [^]*the first result above stands\./);
    expect(last).toContain("Nothing better was confirmed, no report follows");
    expect(last).toContain("Its files are in your Workspace: note.txt.");
    expect(last).toContain("“Keep improving”");
    expect(chat.working.size).toBe(0);
    expect(stage.version()).toBe(4);
    // And it does go on.
    chat.send("Keep looking for an improvement");
    chat.goOn();
    chat.play(script);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("keeps a gain that was confirmed by then", () => {
    const chat = silent((run) => run.handover?.shown);
    chat.pass(3600);
    const report = chat.report();
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(report).toContain("quality 12 improved");
    expect(report).toContain("could not be tried to the end, so the Agent stays at version 4");
    expect(stage.version()).toBe(4);
  });

  /** What is done, by step and by who did it. */
  const done = (chat: Chat) =>
    chat
      .current()
      .jobs.filter((j: { state: string }) => j.state === "done")
      .map((j: { step: string; session: string }) => `${j.step} ${j.session}`);

  it("goes on where it stood when the model is out of reach for less than a quarter of an hour", () => {
    const chat = silent((run) => run.phase === "optimize");
    const before = done(chat);
    chat.offline = true;
    chat.cutOff();
    chat.hear();
    chat.pass(840);
    expect(chat.current().status).toBe("running");
    chat.offline = false;
    chat.pass(300);
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
    expect(done(chat)).toEqual(expect.arrayContaining(before));
  });

  it("ends after a quarter of an hour without the model, and the user reads what he has", () => {
    const chat = silent((run) => run.told.includes("first"));
    chat.offline = true;
    chat.cutOff();
    chat.hear();
    chat.pass(1200);
    expect(chat.current()).toMatchObject({ status: "failed", why: "model" });
    chat.offline = false;
    chat.pass(600);
    expect(chat.said.at(-1)).toMatch(
      /because the model could not be reached[^]*the first result above stands\.[^]*“Keep improving”/,
    );
  });

  it("ends as well when only its subagents do not reach the model, however often they are started", () => {
    const chat = silent((run) => run.told.includes("first"));
    for (let minute = 0; minute < 40 && chat.current().status === "running"; minute += 1) {
      chat.cutOff();
      chat.hear();
      chat.pass(60);
    }
    expect(chat.current()).toMatchObject({ status: "failed", why: "model" });
    expect(chat.said.at(-1)).toContain("no report follows");
  });

  it.each([
    ["the model is lost", "outage"],
    ["the server is shut down", "shutdown"],
    ["the model refuses a request", "refusal"],
  ] as const)("takes no half answer for the result when %s in the middle of the task", (_, how) => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [{ dir, session }] = [...chat.working.values()];
    chat.childSays(dir, "Let me look at the shop's rules first.");
    chat.childEnds(session, how);
    chat.settled.push(...chat.working.keys());
    chat.hear();
    chat.pass(60);
    chat.play(BETTER);
    expect(chat.said.join()).not.toContain("Let me look at");
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("goes on after the server was shut down while the main Agent was in a turn of the run", () => {
    const chat = silent((run) => run.phase === "optimize");
    const before = done(chat);
    chat.shutDown();
    chat.endTurn("", "shutdown");
    expect(chat.current().status).toBe("running");
    chat.pass(60);
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
    expect(done(chat)).toEqual(expect.arrayContaining(before));
  });

  it.each([
    ["shut down", false],
    ["crashes", true],
  ])(
    "loses nothing when the server %s in the turn that starts subagents or tells the user something",
    (_, crash) => {
      const chat = stage.session();
      chat.send(TASK);
      chat.start();
      // Every turn the hook opens is broken off once, before anything came of it.
      const cut = new Set<string>();
      chat.serverIn = ({ input = "" }) => {
        const first = input.replace(/task-\w+|jobs\/\w+/g, "").slice(0, 400);
        if (cut.has(first)) return null;
        cut.add(first);
        return { crash, said: "" };
      };
      for (let i = 0; i < 400 && !chat.event; i += 1)
        if (chat.working.size > 0) chat.step(BETTER);
        else chat.pass(300);
      expect(cut.size).toBeGreaterThan(5);
      expect(chat.event).toMatchObject({ outcome: "improved" });
      // The first result, the better one and the report, each of them once.
      for (const said of new Set(chat.said))
        expect(chat.said.filter((x) => x === said)).toHaveLength(1);
      expect(chat.said.at(-1)).toMatch(/<Evolution/);
      const { report_check, jobs } = chat.current();
      expect(report_check).toBe("right");
      expect(jobs.flatMap((j: { refusals?: object[] }) => j.refusals ?? [])).toEqual([]);
    },
  );

  it.each([
    [
      "his first result",
      (_: Chat, input: string) => input.includes("The answer, quality"),
      /The answer, quality/,
    ],
    ["the report", (chat: Chat) => chat.current().status === "done", /<Evolution[^]*\/>/],
  ])("gives the user %s in full when the server goes down in the middle of it", (_, now, whole) => {
    const chat = stage.session();
    let cut = false;
    chat.serverIn = ({ input }) => {
      if (cut || !now(chat, input!)) return null;
      cut = true;
      return { crash: true, said: "Half a sen" };
    };
    chat.evolve(TASK, BETTER);
    chat.pass(900);
    chat.play(BETTER);
    expect(cut).toBe(true);
    const after = chat.said.slice(chat.said.indexOf("Half a sen") + 1);
    expect(after[0]).toMatch(whole);
    expect(chat.current().report_check).toBe("right");
    expect(chat.said.at(-1)).toMatch(/<Evolution/);
  });

  it.each([
    ["with subagents that hang", 2],
    ["with nobody left", 0],
  ])("has its last word once when the server crashes in the middle of it, %s", (_, hanging) => {
    const chat = silent((run) => run.told.includes("first"));
    for (const id of [...chat.working.keys()].slice(hanging)) chat.cutOff(id);
    chat.offline = true;
    let crashes = 1;
    chat.serverIn = ({ input }) =>
      /ended early/.test(input!) && crashes-- > 0 ? { crash: true, said: "" } : null;
    chat.hear();
    chat.pass(2400);
    chat.offline = false;
    chat.pass(2400);
    expect(crashes).toBeLessThan(1);
    expect(chat.said.filter((x) => x.includes("no report follows"))).toHaveLength(1);
  });

  it.each(["outage", "refusal", "shutdown"] as const)(
    "takes no draft that had passed its check from somebody cut off by a %s",
    (how) => {
      const chat = silent((run) => run.phase === "review");
      const [id, { dir, session }] = [...chat.working].find(([, w]) =>
        fs.existsSync(path.join(w.dir, "BRIEF.md")),
      )!;
      stage.perform(dir, BETTER);
      expect(fs.existsSync(path.join(dir, "passed.json"))).toBe(true);
      chat.childEnds(session, how);
      chat.settled.push(id);
      chat.hear();
      const job = chat
        .current()
        .jobs.find((j: { dir: string }) => path.basename(j.dir) === path.basename(dir));
      expect(job.state).toBe("void");
    },
  );

  it("counts an outage from when the model last answered", () => {
    const chat = silent((run) => run.told.includes("first"));
    chat.offline = true;
    chat.cutOff();
    chat.hear();
    chat.pass(800);
    chat.offline = false;
    chat.pass(400);
    expect(chat.working.size).toBeGreaterThan(0);
    // The model is lost again, more than a quarter of an hour after the first time.
    chat.cutOff();
    chat.hear();
    expect(chat.current().status).toBe("running");
    chat.pass(120);
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("does not wait a quarter of an hour for a model that refuses the request", () => {
    const chat = silent((run) => run.told.includes("first"));
    chat.refuses = true;
    chat.cutOff();
    chat.hear();
    chat.pass(600);
    expect(chat.current().status).toBe("failed");
  });

  it("has its last word also when the model stays out of reach for an hour after its end", () => {
    const chat = silent((run) => run.told.includes("first"));
    chat.offline = true;
    chat.pass(3600);
    expect(chat.current().status).toBe("failed");
    chat.offline = false;
    chat.pass(600);
    expect(chat.said.at(-1)).toContain("no report follows");
  });

  it("counts anew after the machine was asleep, when everybody looks silent", () => {
    const chat = silent((run) => run.phase === "optimize");
    const busy = chat.working.size;
    // The timer comes hours late.
    stage.ahead += 5 * 3600_000;
    chat.wake();
    expect(chat.working.size).toBe(busy);
    expect(chat.current().status).toBe("running");
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });
});

describe("the Workspace subagents work in", () => {
  const inUsers = (rel: string) => path.join(stage.workspace, rel);
  const workspaces = (chat: ReturnType<typeof stage.session>) =>
    new Set(Object.values(chat.workspaces));

  it("is a copy of the user's as it was, so nobody comes across a result of the run", () => {
    fs.mkdirSync(inUsers("data"), { recursive: true });
    fs.writeFileSync(inUsers("data/a.txt"), "his own");
    const chat = stage.session();
    let looked = 0;
    const script: Script = {
      ...BETTER,
      files: () => ({ "note.txt": "of the run" }),
      opens: () => {
        const [dir] = [...workspaces(chat)];
        expect(fs.readdirSync(dir!)).toEqual(["data"]);
        expect(fs.readFileSync(path.join(dir!, "data/a.txt"), "utf8")).toBe("his own");
        if (fs.existsSync(inUsers("note.txt"))) looked += 1;
      },
    };
    chat.evolve(TASK, script);
    expect(chat.event).toMatchObject({ outcome: "improved" });
    // Many of them worked while the first result lay in his Workspace already.
    expect(looked).toBeGreaterThan(5);
    expect(workspaces(chat).size).toBe(1);
    expect(workspaces(chat)).not.toContain(stage.workspace);
    // It is gone with the run.
    expect(fs.existsSync([...workspaces(chat)][0]!)).toBe(false);
  });

  it("leads nowhere the user's does not, through links", () => {
    const outside = path.join(stage.root, "outside.txt");
    fs.writeFileSync(outside, "far away");
    fs.writeFileSync(inUsers("a.txt"), "his own");
    fs.symlinkSync(inUsers("a.txt"), inUsers("within"));
    fs.symlinkSync(outside, inUsers("beyond"));
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [dir] = [...workspaces(chat)];
    expect(fs.realpathSync(path.join(dir!, "within"))).toBe(
      fs.realpathSync(path.join(dir!, "a.txt")),
    );
    // Not copied, only named.
    expect(fs.lstatSync(path.join(dir!, "beyond")).isSymbolicLink()).toBe(true);
  });

  it("loses what somebody leaves in it, and work that was based on that does not count", () => {
    const chat = stage.session();
    const lines = Array.from({ length: 8 }, (_, i) => `Line ${i} that nobody else would write so.`);
    let read = "";
    chat.evolve(TASK, {
      ...BETTER,
      opens: (dir, kind) => {
        const { workspace, session } = [...chat.working.values()].find((w) => w.dir === dir)!;
        const left = path.join(workspace, "draft.txt");
        const { step } = chat
          .current()
          .jobs.find((j: { session: string }) => j.session === session);
        if (step === "base") fs.writeFileSync(left, lines.join("\n"));
        else if (kind === "work" && !read) {
          // Another one that does a task has seen it by then.
          read = step;
          const call = { name: "exec_command", args: { cmd: "cat draft.txt" } };
          chat.childCalls(session, call, lines.join("\n"));
        } else if (kind === "review") expect(fs.existsSync(left)).toBe(false);
      },
    });
    const tries = chat.current().jobs.filter((j: { step: string }) => j.step === read);
    expect(tries.map((j: { state: string }) => j.state)).toEqual(["void", "done"]);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("gives its path away in no result: what names it names the user's own", () => {
    const chat = stage.session();
    let nth = 0;
    const script: Script = {
      ...BETTER,
      files: () => ({
        "links.txt": `See ${[...workspaces(chat)][0]}/data.txt, ${(nth += 1)}`,
      }),
    };
    chat.evolve(TASK, script);
    expect(fs.readFileSync(inUsers("links.txt"), "utf8")).toContain(
      `See ${inUsers("data.txt").replaceAll("\\", "/")},`,
    );
  });

  it("is the user's own when that is too large to copy; then no file of the run comes there before its end", () => {
    // Holes take no room on the disk.
    fs.closeSync(fs.openSync(inUsers("large.bin"), "w"));
    fs.truncateSync(inUsers("large.bin"), 300 * 1024 * 1024);
    const chat = stage.session();
    const script: Script = {
      ...BETTER,
      files: () => ({ "note.txt": "of the run" }),
      opens: () => expect(fs.existsSync(inUsers("note.txt"))).toBe(false),
    };
    chat.evolve(TASK, script);
    expect(workspaces(chat)).toEqual(new Set([stage.workspace]));
    expect(chat.said.join()).toContain("Its files come to your Workspace");
    expect(chat.said.at(-1)).toContain("In your Workspace now: note.txt.");
    expect(fs.readFileSync(inUsers("note.txt"), "utf8")).toBe("of the run");
  });
});
