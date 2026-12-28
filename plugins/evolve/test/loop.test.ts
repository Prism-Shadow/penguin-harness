import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { doubles, LETTER, letter, PROGRAM, type Script, Stage } from "./stage";

vi.setConfig({ testTimeout: 60_000 });

let stage: Stage;
const on = (request: string, script: Script) => (stage = new Stage(request, script));
afterEach(() => stage.dispose());

const GAIN: Script = { first: 10, final: 18 };

describe("a program that gets better", () => {
  it("reaches the user with its score, and why the first version lost points", () => {
    on(PROGRAM, GAIN).evolve();
    const better = stage.said[1]!;
    expect(better).toContain("from 50 to 90 of 100");
    expect(better).toContain("Asks for 11 in secret. Came out: a question mark. Now right: 22");
    expect(better).toContain('"values":[50,90]');
    expect(stage.file("double.sh")).toBe(doubles(18));
  });

  it("raises the version when the tries with the lesson are clearly better", () => {
    on(PROGRAM, GAIN).evolve();
    expect(stage.version()).toBe(5);
    expect(stage.said.at(-1)).toContain("The Agent is now at version 5");
    expect(stage.said.at(-1)).toContain("“Triple trouble”");
    expect(stage.event).toMatchObject({ outcome: "improved", from: 4, to: 5 });
    const skill = path.join(stage.state, "skills/small-doublers");
    expect(fs.readFileSync(path.join(skill, "example/double.sh"), "utf8")).toBe(doubles(18));
    // What a script knows as private does not stay in the Agent.
    expect(fs.readFileSync(path.join(skill, "SKILL.md"), "utf8")).not.toContain("jo@firm.com");
  });

  it("keeps the version when the lesson only looks better on average", () => {
    on(PROGRAM, { ...GAIN, without: [4, 15, 15, 15], having: [14, 15, 14, 15] }).evolve();
    expect(stage.version()).toBe(4);
    expect(stage.skills()).toEqual([]);
    expect(stage.said.at(-1)).toContain("stays at version 4");
    expect(stage.file("double.sh")).toBe(doubles(18));
  });

  it("can be taken back to the byte", () => {
    on(PROGRAM, GAIN);
    const before = stage.bytes();
    stage.evolve();
    const button = /send="([^"]+)"/.exec(stage.said.at(-1)!)![1]!;
    const context = stage.send(button, { mode: false });
    const [, run] = /undo ([\w-]+)`/.exec(context)!;
    expect(stage.tool("undo", run!)).toContain("back at version 4");
    expect(stage.bytes()).toEqual(before);
  });

  it("goes beside the user's file when he has worked on his own meanwhile", () => {
    on(PROGRAM, GAIN).firstVersion();
    fs.writeFileSync(path.join(stage.workspace, "double.sh"), "mine now\n");
    stage.play();
    expect(stage.file("double.sh")).toBe("mine now\n");
    expect(stage.file("better-version/double.sh")).toBe(doubles(18));
    expect(stage.said[1]).toContain("`better-version/`");
  });

  it("is not put in place when the user does not allow it", () => {
    on(PROGRAM, GAIN);
    stage.forbids = true;
    stage.evolve();
    expect(stage.file("double.sh")).toBe(doubles(10));
    expect(stage.version()).toBe(4);
    expect(stage.run().status).toBe("done");
    // He hears of it all the same, once, and nothing claims to have been changed.
    const told = stage.said.filter((text) => text.includes("from 50 to 90 of 100"));
    expect(told).toHaveLength(1);
    expect(told[0]).toContain("not put into your Workspace");
    expect(stage.said.at(-1)).toContain("stays at version 4: the change to its Skills was not");
  });
});

describe("no clear gain", () => {
  it.each([
    ["a lead of two checks", { first: 10, final: 12 }],
    ["a worse version", { first: 10, final: 6 }],
  ])("%s leaves the first version and the Agent as they are", (_, script) => {
    on(PROGRAM, script);
    const before = stage.bytes();
    stage.evolve();
    expect(stage.file("double.sh")).toBe(doubles(10));
    expect(stage.bytes()).toEqual(before);
    expect(stage.said).toHaveLength(2);
    expect(stage.said[1]).toContain("The first version stays");
    expect(stage.started.filter((s) => s.startsWith("try"))).toEqual([]);
  });

  it("a version that loses a wish of the user is refused, whatever else it wins", () => {
    on(LETTER, { first: 10, final: 18 });
    // Check 1 is his wish about the form.
    stage.before = (step, { dir }) => {
      if (step !== "grade") return;
      const { labels } = stage.run().jobs.find((j: { step: string }) => j.step === "grade");
      const words = path.join(dir, "work", `${labels.final}.md`);
      fs.writeFileSync(words, "answered: 0.");
    };
    stage.evolve();
    expect(stage.said.at(-1)).toContain("The first version stays");
  });
});

describe("a first version that is good already", () => {
  it("of a program sends the Agent on to a harder task, and the chart says so", () => {
    on(PROGRAM, { first: 20, harder: 8, final: 18 }).evolve();
    expect(stage.said[1]).toContain("already good");
    expect(stage.said[1]).toContain("harder task");
    expect(stage.said.at(-1)).toContain("On the harder task “Harder doubles”");
    expect(stage.said.at(-1)).toContain('task="Harder doubles"');
    expect(stage.version()).toBe(5);
    // The harder task's program is nothing the user has asked for.
    expect(stage.file("double.sh")).toBe(doubles(20));
  });

  it("does not count as good while it misses a wish the user has stated", () => {
    on(PROGRAM, { first: 20, final: 21, missesWish: true }).evolve();
    expect(stage.started).toContain("work");
    expect(stage.said.join("\n")).not.toContain("already good");
    // To meet it is a gain by itself, as long as nothing else is lost.
    expect(stage.said[1]).toContain("from 95 to 100 of 100");
    expect(stage.said[1]).toContain("Asks for 1 in secret. Came out: Far too long. Now right: 2");
  });

  it("ends the run when the harder one is good as well", () => {
    on(PROGRAM, { first: 20, harder: 20, final: 20 }).evolve();
    expect(stage.said.at(-1)).toContain("did the harder task “Harder doubles” well, too");
    expect(stage.version()).toBe(4);
  });

  it("of anything else ends with that word and no upgrade", () => {
    on(LETTER, { first: 20, final: 20 }).evolve();
    expect(stage.said.at(-1)).toContain("already good");
    expect(stage.started).not.toContain("work");
    expect(stage.version()).toBe(4);
  });

  it("has only its errors corrected, still without an upgrade", () => {
    on(LETTER, { first: 19, final: 20 }).evolve();
    expect(stage.said.join("\n")).toContain("Only that is being corrected now.");
    expect(stage.said.at(-1)).toContain(letter(20));
    expect(stage.version()).toBe(4);
    expect(stage.started.filter((s) => /try|sibling/.test(s))).toEqual([]);
  });
});

describe("the hidden checks", () => {
  it("lie nowhere in words while the worker is at work", () => {
    on(PROGRAM, GAIN);
    let found: string[] | null = null;
    stage.before = (step) => {
      if (step !== "work") return;
      found = fs
        .readdirSync(stage.scratchpad, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.join(e.parentPath, e.name))
        .filter((f) => fs.readFileSync(f, "utf8").includes("in secret"));
    };
    stage.evolve();
    expect(found).toEqual([]);
  });

  it("a check can start only a file of the result", () => {
    on(PROGRAM, GAIN);
    stage.before = (step, { dir }) => {
      if (step !== "work") return;
      const open = path.join(dir, "../../pass-1/open.json");
      const all = JSON.parse(fs.readFileSync(open, "utf8"));
      const canary = path.join(stage.root, "canary");
      all.checks[0].run = `sh -c touch\t${canary}`;
      all.checks[1].run = `touch ${canary}`;
      fs.writeFileSync(open, JSON.stringify(all));
      expect(stage.exam(dir)).toContain("the result has no file that");
      expect(fs.existsSync(canary)).toBe(false);
    };
    stage.evolve();
  });
});

describe("the run", () => {
  it("counts as under way from its beginning to its end", () => {
    on(PROGRAM, GAIN);
    stage.send(PROGRAM);
    stage.tool("begin");
    expect(stage.run().status).toBe("running");
    stage.endTurn("Here is double.sh.");
    expect(stage.run().status).toBe("running");
    stage.play();
    expect(stage.run().status).toBe("done");
  });

  it("does not begin for a message that is no task", () => {
    on(PROGRAM, GAIN);
    stage.send("Hello");
    stage.endTurn("Hello!");
    expect(stage.atWork()).toEqual([]);
    expect(fs.existsSync(path.join(stage.scratchpad, "EVOLVE.json"))).toBe(false);
  });

  it("stops when the user says so, with everybody who is at work", () => {
    on(PROGRAM, GAIN).firstVersion();
    const before = stage.bytes();
    const busy = stage.atWork().map((j) => j.step);
    expect(stage.send("Stop improving it", { mode: false })).toContain("stop");
    stage.tool("stop");
    stage.endTurn("Stopped.");
    expect(stage.aborted).toEqual(busy);
    expect(stage.run().status).toBe("stopped");
    expect(stage.bytes()).toEqual(before);
    expect(stage.said.at(-1)).toBe("Stopped.");
  });

  it("stops when he stops one of the subagents by hand", () => {
    on(PROGRAM, GAIN).firstVersion();
    stage.over(stage.atWork()[0]!.id, "stopped");
    expect(stage.run().status).toBe("stopped");
  });

  it("does the work of a lost subagent once more", () => {
    on(PROGRAM, { ...GAIN, empty: { sealed: 1, "try-6": 1 } }).evolve();
    expect(stage.started.filter((s) => s === "sealed")).toHaveLength(2);
    expect(stage.version()).toBe(5);
  });

  it("ends honestly when one is lost twice", () => {
    on(PROGRAM, { ...GAIN, empty: { sealed: 2 } }).evolve();
    expect(stage.run().status).toBe("failed");
    expect(stage.said.at(-1)).toContain("ended early");
    expect(stage.file("double.sh")).toBe(doubles(10));
  });

  it("takes what a worker has when his time is up", () => {
    on(PROGRAM, { ...GAIN, slowWorker: true }).firstVersion();
    while (!stage.atWork().every((j) => j.step === "work")) stage.step();
    const { dir } = stage.atWork()[0]!;
    fs.writeFileSync(path.join(dir, "work/result/double.sh"), doubles(17));
    stage.play();
    expect(stage.aborted).toContain("work");
    expect(stage.file("double.sh")).toBe(doubles(17));
  });

  it("records what it used of its limits", () => {
    on(PROGRAM, GAIN).evolve();
    expect(stage.event).toMatchObject({
      minutes: expect.any(Number),
      tokens: expect.any(Number),
      subagents: stage.started.length,
    });
    expect(stage.run().jobs.every((j: { done_at?: string }) => j.done_at)).toBe(true);
  });
});
