import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { doubles, LETTER, letter, PROGRAM, type Script, Stage } from "./stage";

vi.setConfig({ testTimeout: 60_000 });

let stage: Stage;
const on = (request: string, script: Script) => (stage = new Stage(request, script));
afterEach(() => {
  // Whatever a test plays: told of a card where there is none, a main Agent makes one up.
  for (const { order, text } of stage.news)
    expect(order.includes("<Evolution"), text).toBe(text.includes("<Evolution"));
  stage.dispose();
});

const GAIN: Script = { first: 10, final: 18 };

describe("a program that gets better", () => {
  it("reaches the user with its score, and why the first version lost points", () => {
    on(PROGRAM, GAIN).evolve();
    const better = stage.said[1]!;
    expect(better).toContain("passes 18 of the 20 checks of a hidden exam, the first one 10");
    expect(better).toContain("what they do not ask, nobody has checked");
    expect(better).toContain("Asks for 11 in secret. Came out: a question mark. Now right: 22");
    expect(better).toContain("a similar task that tests the same weak points");
    expect(better).toContain("What it still gets wrong:\n- Asks for 19 in secret");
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
    const page = fs.readFileSync(path.join(skill, "SKILL.md"), "utf8");
    // What a script knows as private does not stay in the Agent.
    expect(page).not.toContain("jo@firm.com");
    // Whoever builds on the program has to know what it cannot do.
    expect(page.split("## Not solved")[1]).toContain("Asks for 19 in secret");
    expect(page.split("## Not solved")[1]).not.toContain("Asks for 18");
  });

  it("finds a try's program in whatever folder it was put", () => {
    on(PROGRAM, { ...GAIN, inFolder: [5, 7] }).evolve();
    expect(stage.version()).toBe(5);
    expect(stage.run().passes[0].proof.having).not.toContain(0);
  });

  it("does a try without a program once more instead of marking it wrong", () => {
    on(PROGRAM, { ...GAIN, forgets: [6] }).evolve();
    expect(stage.started.filter((s) => s === "try-6")).toHaveLength(2);
    expect(stage.run().jobs.find((j: { why?: string }) => j.why)?.why).toContain("not found");
    expect(stage.version()).toBe(5);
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
    const told = stage.said.filter((text) => text.includes("passes 18 of the 20"));
    expect(told).toHaveLength(1);
    expect(told[0]).toContain("not put into your Workspace");
    expect(stage.said.at(-1)).toContain("stays at version 4: the change to its Skills was not");
  });
});

describe("no clear gain", () => {
  it.each([
    ["a version that is no better", { first: 10, final: 10.5 }],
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
      const { labels } = stage.run().jobs.find((j: { step: string }) => j.step === step);
      const words = path.join(dir, "work", `${labels.final}.md`);
      fs.writeFileSync(words, "answered: 0.");
    };
    stage.evolve();
    expect(stage.said.at(-1)).toContain("it lost something you had asked for");
  });
});

describe("a first version that is good already", () => {
  it("of a program sends the Agent on to a harder task, and the chart says so", () => {
    on(PROGRAM, { first: 20, harder: 8, final: 18 }).evolve();
    expect(stage.said[1]).toContain("is good already: it passes 20 of 20 checks");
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
    // To meet it is a gain by itself.
    expect(stage.said[1]).toContain(
      "passes 20 of the 20 checks of a hidden exam, the first one 19",
    );
    expect(stage.said[1]).toContain("Asks for 1 in secret. Came out: Far too long. Now right: 2");
  });

  it("ends the run when the harder one is good as well", () => {
    on(PROGRAM, { first: 20, harder: 20, final: 20 }).evolve();
    expect(stage.said.at(-1)).toContain("did the harder task “Harder doubles” well, too");
    expect(stage.version()).toBe(4);
  });

  it("of anything else ends with that word and no upgrade", () => {
    on(LETTER, { first: 20, final: 20 }).evolve();
    expect(stage.said.at(-1)).toContain("is good already: it passes 20 of 20 checks");
    expect(stage.started).not.toContain("work");
    expect(stage.version()).toBe(4);
  });

  it("of a text is not good while a single check fails", () => {
    on(LETTER, { first: 19, final: 20 }).evolve();
    expect(stage.said.join("\n")).not.toContain("good already");
    expect(stage.said[1]).toContain(letter(20));
  });
});

describe("the main figure of a text", () => {
  const DISPUTE = "The main figure or conclusion is in dispute: is the first day counted.";
  /** He reads of the dispute, nothing is praised, and the Agent learns nothing from it. */
  const onlyDisputed = () => {
    const all = stage.said.join("\n");
    expect(all.split(DISPUTE)).toHaveLength(2);
    expect(all).not.toMatch(/good already|better version|Now right|<Evolution/);
    expect(stage.started).not.toContain("try-1");
    expect(stage.version()).toBe(4);
  };

  it("put right as everybody else has it is a gain, and is told first", () => {
    on(LETTER, { first: 17, final: 18, wrongFigure: true }).evolve();
    expect(stage.said[1]).toContain("The better version passes");
    expect(stage.said[1]).toMatch(/lost points:\n- The main figure or conclusion.*Friday.*Monday/);
    expect(stage.said.join("\n")).not.toContain("in dispute");
  });

  it("still contradicted by everybody is handed over with both figures", () => {
    on(LETTER, { first: 10, final: 18, wrongFigure: true, wrongUpTo: 19 }).evolve();
    onlyDisputed();
    expect(stage.said.at(-1)).toMatch(/The second version says Friday; of 4 .* 4 came.*: Monday/);
    expect(stage.said.at(-1)).toContain(letter(18));
  });

  it.each([
    ["a solver", "figures-2"],
    ["the reader who settles", "you"],
  ])("on which %s differs is told with the version that won", (_, who) => {
    on(LETTER, { first: 10, final: 18, says: { [who]: "Friday" } }).evolve();
    onlyDisputed();
    expect(stage.said.at(-1)).toContain("passes 18 of the 20 checks of a hidden exam");
    expect(stage.said.at(-1)).toContain("The score of the hidden exam does not decide this");
    expect(stage.said.at(-1)).toContain("nothing is learned from a result that is in dispute");
  });

  it("in dispute leaves the first version where it can be had back from", () => {
    const script = { first: 10, final: 18, asFile: true, says: { you: "Friday" } };
    on(LETTER, script).evolve();
    expect(stage.file("letter.md")).toBe(letter(18));
    const kept = /first version, which is kept in `([^`]+)`/.exec(stage.said.at(-1)!)![1]!;
    expect(fs.readFileSync(path.join(kept, "letter.md"), "utf8")).toBe(letter(10));
  });

  it("not in dispute says nothing of a kept first version", () => {
    on(LETTER, { first: 10, final: 18, asFile: true }).evolve();
    expect(stage.said.join("\n")).not.toContain("is kept in");
  });

  it("in dispute is told with the first version when no other wins", () => {
    on(LETTER, { first: 18, final: 18.5, says: { "figures-2": "Friday" } }).evolve();
    onlyDisputed();
    expect(stage.said.at(-1)).toMatch(/The first version says Monday; of 4 .*, 1 came.*: Friday/);
    expect(stage.said.at(-1)).toContain("The first version stays");
  });

  it("in dispute keeps a first version from being good, whatever it passes", () => {
    on(LETTER, { first: 20, final: 20, says: { "figures-2": "Friday" } }).evolve();
    onlyDisputed();
    expect(stage.started).toContain("work");
  });

  it("broken by the new version keeps it from being handed over", () => {
    on(LETTER, { first: 10, final: 18, breaksFigure: true }).evolve();
    expect(stage.said.at(-1)).toContain("agrees with the first version's main figure");
    expect(stage.said.at(-1)).toContain("The first version stays");
  });

  it("is asked of nobody where the task has none", () => {
    on(LETTER, { first: 10, final: 18, noFigure: true }).evolve();
    expect(stage.said[1]).toContain("passes 18 of the 20 checks");
    expect(stage.said.join("\n")).not.toContain("main figure");
  });
});

describe("an exam of which a reader throws out more than a few checks", () => {
  it("never makes the first version a good one", () => {
    on(LETTER, { first: 20, final: 20, throwsOut: { settle: 15 } }).evolve();
    expect(stage.said.join("\n")).not.toContain("good already");
    expect(stage.said.at(-1)).toContain("threw out 15 of the 20 checks");
  });

  it("decides nothing for the better one either", () => {
    on(PROGRAM, { ...GAIN, throwsOut: { grade: 4 } }).evolve();
    expect(stage.file("double.sh")).toBe(doubles(10));
    expect(stage.said.at(-1)).toContain("threw out 4 of the 20 checks");
    expect(stage.said.at(-1)).not.toContain("<Evolution");
  });

  it("still counts with a few less", () => {
    on(PROGRAM, { ...GAIN, throwsOut: { settle: 3, grade: 3 } }).evolve();
    expect(stage.version()).toBe(5);
  });
});

describe("faults that were found in a first version he keeps", () => {
  const HEAD = "Checks found these faults in the first version";
  const FINDS = [
    { tried: "How many guests came.", came: "five", right: "four" },
    { tried: "Where the letter goes.", came: "no address", right: "Mill Lane 3" },
    { tried: "Who signs below.", came: "nobody", right: "Ms Okafor" },
    { tried: "Which train leaves first.", came: "9:40", right: "8:15" },
    { tried: "What lunch costs.", came: "12 euros", right: "14 euros" },
  ];

  it.each([
    ["a second one was no better", 20.5],
    ["the worker changed nothing", 20],
  ])("are told, three and the number of the rest, when %s", (_, final) => {
    on(LETTER, { first: 20, final, finds: FINDS }).evolve();
    const last = stage.said.at(-1)!;
    expect(last).toContain(`${HEAD} (and 2 more); whoever marked them can be wrong himself:`);
    expect(last).toContain("- How many guests came. Came out: five. By the check: four");
    expect(last.match(/^- /gm)).toHaveLength(3);
    expect(last).not.toContain("found nothing to change");
  });

  it("stand there once when the hidden exam found them too, and first", () => {
    on(LETTER, { first: 19, final: 19.5, finds: FINDS.slice(0, 1) }).evolve();
    const list = stage.said.at(-1)!.split(HEAD)[1]!;
    expect(list.match(/Asks for 20/g)).toHaveLength(1);
    expect(list.indexOf("Asks for 20")).toBeLessThan(list.indexOf("How many guests"));
  });

  it("are not listed where a better one took its place", () => {
    on(LETTER, { first: 10, final: 18, finds: FINDS }).evolve();
    expect(stage.said.join("\n")).not.toContain(HEAD);
  });
});

describe("a message whose end the main Agent leaves out", () => {
  it("is followed by the card and the version he has not seen", () => {
    on(PROGRAM, { ...GAIN, dropsEnd: 1 }).evolve();
    expect(stage.said[1]).not.toContain("<Evolution");
    expect(stage.said[2]).toMatch(/^<Evolution[^]*"values":\[50,90\][^]*\/>$/);
    expect(stage.said[2]).toContain('versions={["First version","Better version"]}');
    expect(stage.said.filter((s) => s.includes("The better version passes"))).toHaveLength(1);
  });

  it("is not asked for without end", () => {
    on(PROGRAM, { first: 10, final: 6, dropsEnd: 9 }).evolve();
    expect(stage.said.filter((s) => s === "Done.")).toHaveLength(2);
    expect(stage.run().status).toBe("done");
  });
});

describe("what is written before the first version", () => {
  it("is begun when there is none, by people who are told nothing of it", () => {
    on(PROGRAM, GAIN);
    let begun: string[] = [];
    let known = "";
    stage.beforeFirst = () => {
      begun = [...stage.started];
      expect(stage.run().first_at).toBeUndefined();
      for (const { dir } of stage.atWork())
        known += fs.readFileSync(path.join(dir, "BRIEF.md"), "utf8");
    };
    stage.firstVersion();
    expect(begun).toEqual(["open", "sealed", "other-1", "other-2"]);
    expect(known).not.toContain(stage.workspace);
    expect(known).not.toContain("pass-1");
  });

  it("counts also when the first version takes so long that their reports have to wait", () => {
    on(PROGRAM, GAIN);
    stage.beforeFirst = () => stage.timePasses(12 * 60);
    stage.evolve();
    expect(stage.started.filter((s) => s === "open" || s === "sealed")).toHaveLength(2);
    expect(stage.version()).toBe(5);
  });

  it("comes afterwards when the main Agent did the task at once", () => {
    on(PROGRAM, GAIN);
    stage.send(PROGRAM);
    stage.tool("begin");
    stage.endTurn(stage.doTask());
    stage.play();
    expect(stage.said.filter((s) => s === "Here is double.sh.")).toHaveLength(1);
    expect(stage.version()).toBe(5);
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
    stage.endTurn("");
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

  describe("when the model stops answering", () => {
    const steps = ["open", "settle", "work", "sibling", "grade", "try-3", "judge"];
    const fails = (at: "before" | "after", from: string, script = GAIN) => {
      on(PROGRAM, script);
      stage[at] = (step: string) => {
        if (step === from) stage.down = true;
      };
      stage.evolve();
    };
    it.each(steps.flatMap((s) => [["before", s] as const, ["after", s] as const]))(
      "%s %s, ends and says what is true",
      (at, from) => {
        fails(at, from);
        const { status, passes } = stage.run();
        expect(status).toBe("failed");
        const graded = passes[0].verdict !== undefined;
        expect(graded).toBe(steps.indexOf(from) + (at === "after" ? 1 : 0) > 4);
        // Nobody could be told anything. The user writes again when the model is back.
        stage.down = false;
        const said = stage.said.length;
        stage.send("Hello", { mode: false });
        stage.endTurn("Hello!");
        const news = stage.said.slice(said + 1).join("\n");
        expect(stage.file("double.sh")).toBe(doubles(graded ? 18 : 10));
        expect(stage.said.join("\n").includes("passes 18 of the 20")).toBe(graded);
        expect(news).toMatch(/the model did not answer|now at version 5/);
        expect(news).not.toMatch(/not allowed|is now tried/);
        // What he has does not stay as it is where the better version has only now been put in place.
        if (news.includes("passes 18 of the 20")) expect(news).not.toContain("stays as it is");
        expect(stage.version()).toBe(news.includes("now at version 5") ? 5 : 4);
        expect(stage.atWork()).toEqual([]);
      },
    );

    it("for a moment, goes on where it was", () => {
      on(PROGRAM, GAIN);
      const once = new Set(["settle", "grade", "try-2"]);
      stage.after = () => {
        stage.down = false;
      };
      stage.before = (step) => {
        if (once.delete(step)) stage.down = true;
      };
      stage.evolve();
      expect(stage.version()).toBe(5);
    });
  });

  it("does the work of a lost subagent once more", () => {
    on(PROGRAM, { ...GAIN, empty: { sealed: 1, "try-6": 1 } }).evolve();
    expect(stage.started.filter((s) => s === "sealed")).toHaveLength(2);
    expect(stage.version()).toBe(5);
  });

  it.each([
    ["the state of the run", (own: string) => path.join(own, "../../../../EVOLVE.json")],
    ["the versions", (own: string) => path.join(own, "../../pass-1/first/answer.md")],
  ])("gives an exam to somebody else when its author opened %s", (_, opened) => {
    on(PROGRAM, GAIN);
    const seen: string[] = [];
    stage.before = (step, job) => {
      if (step !== "sealed") return;
      const { dir } = job;
      seen.push(dir);
      stage.opens(job, path.join(dir, "BRIEF.md"));
      if (seen.length === 1) stage.opens(job, opened(dir));
    };
    stage.evolve();
    expect(seen).toHaveLength(2);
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
